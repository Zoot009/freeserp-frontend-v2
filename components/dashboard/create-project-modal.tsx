"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { declineKeywordAi } from "@/lib/keywordAiChoice"
import { CreditCost } from "@/components/dashboard/credit-cost"
import { CREDIT_ACTION_KEYS, quoteCredits, useCreditRates } from "@/lib/credits"

/**
 * The most keywords "Find them for me" tracks. Mirrors AUTO_TRACK_MAX in the
 * backend's keyword-suggestions/ks.service.ts; each one gets a standard rank
 * check once it is added.
 * ponytail: a copy of a server constant — move it onto the rate card or
 * /api/billing/config if it ever changes.
 */
const AUTO_TRACK_MAX = 10
import { useTranslations } from "next-intl"
import { useAuth } from "@/lib/auth"
import { usePaidAccess } from "@/hooks/use-paid-access"
import { api, ApiError } from "@/lib/api"
import { Icon } from "./icons"
import { keywordItems, normalizeDomain, projectNameFor, type PendingKeyword } from "@/lib/pendingDomain"
import { useRouter } from "@/i18n/navigation"
import { Loader2 } from "lucide-react"
import { track } from "@/lib/analytics"
import { trackMilestone } from "@/lib/track"

const REQUIRED_MARK = <span aria-hidden style={{ color: "var(--neg)" }}> *</span>

// 402s that mean "this plan won't allow another project" — as opposed to a bad
// domain or a duplicate, which the form can still fix in place.
const PLAN_LIMIT_CODES = new Set(["project_limit_reached", "project_create_limit_reached"])

/**
 * Create a project, from wherever you happen to be.
 *
 * This used to live inside the Rank Tracker page, which meant every other
 * "Create SEO Project" button in the product was really a LINK to that page —
 * you asked to make a project and got navigated somewhere else, then had to find
 * the button again. Now the modal opens in place and the caller decides what to
 * do with the result.
 *
 * Domain only. The name field asked people to invent a label for a thing that
 * already has one, and in almost every project the two ended up as the same
 * string — the switcher stopped showing the name for exactly that reason. It is
 * derived here and editable later on the project's own page.
 *
 * Generic in the created project so each caller keeps its own row type; the API
 * response is passed through untouched.
 */
export function CreateProjectModal<T>({
  onClose,
  onCreated,
  onPlanLimit,
  initialDomain,
  initialKeyword,
  firstCheck = false,
  existingProjectId,
}: {
  onClose: () => void
  /** `trackedKeyword`: the form also started tracking `initialKeyword`. */
  onCreated: (project: T, info?: { trackedKeyword: boolean }) => void
  /** Pre-filled domain: the one a visitor checked on the marketing site. */
  initialDomain?: string
  /**
   * The keyword they checked with it. Only then does the form show a keyword
   * field (pre-filled, editable); on create it starts tracking that keyword.
   */
  initialKeyword?: PendingKeyword | null
  /**
   * The account's plan cap was hit. Callers check this before opening the form
   * (see hooks/use-project-limit), so reaching it here means the client let the
   * click through and the server refused — usage hadn't resolved yet, or another
   * tab created a project first. Given the chance to, hand the caller the
   * upgrade path instead of rendering the 402 as a red box under a form the user
   * can no longer submit.
   */
  onPlanLimit?: (code: string) => void
  /**
   * The account has no completed ranking check yet: the form is just the
   * website, one keyword and "Start ranking check" — no keyword-finding choice.
   */
  firstCheck?: boolean
  /** First check on a project that already exists: add the keyword there, create nothing. */
  existingProjectId?: string
}) {
  // Reuses the strings the Rank Tracker's modal already had in all four
  // locales — no new keys, so this ships translated rather than English-only.
  const t = useTranslations("dashProjects")
  const [raw, setRaw] = useState(initialDomain ?? "")
  // One keyword per line. Several only ever arrive from a marketing link; a
  // single one keeps the plain one-line field.
  const [keyword, setKeyword] = useState(initialKeyword?.keywords.join("\n") ?? "")
  const multiKeyword = (initialKeyword?.keywords.length ?? 0) > 1
  const keywordList = [...new Set(keyword.split("\n").map((k) => k.trim()).filter(Boolean))]
  /**
   * Whether to read the site and suggest starter keywords.
   *
   * This used to happen unconditionally, which spends credits on someone's
   * behalf and picks a keyword set for a user who may have arrived with their
   * own list already written. Defaulted ON because it is the right answer for
   * most people and it is what the product did before — but it is now a
   * question with a visible answer rather than something that just happens.
   */
  const [autoKeywords, setAutoKeywords] = useState(true)
  // The keyword analysis is a paid feature: a free account sees it locked and
  // always starts with its own keywords.
  const { user } = useAuth()
  const aiLocked = usePaidAccess(user?.id).paid === false
  const wantsAi = autoKeywords && !aiLocked && !firstCheck
  const [loading, setLoading] = useState(false)
  // Synchronous twin of `loading`: two clicks inside one render would both see
  // loading === false and create the project twice.
  const submittingRef = useRef(false)
  /** API / network failures — shown in the box above the buttons. */
  const [error, setError] = useState("")
  /** What is wrong with each field — shown under that field. */
  const [fieldErrors, setFieldErrors] = useState<{ domain?: string; keyword?: string }>({})
  const router = useRouter()
  const inputRef = useRef<HTMLInputElement>(null)
  const keywordRef = useRef<HTMLInputElement & HTMLTextAreaElement>(null)
  const { rates } = useCreditRates()
  // "Find them for me" is the keyword run AND the first check of every keyword
  // it tracks. Quoting only the run said 8 credits for something that can
  // spend 18, so the label is the ceiling of both together.
  const findRun = quoteCredits(rates, CREDIT_ACTION_KEYS.keywordSuggestions)
  const findChecks = quoteCredits(rates, CREDIT_ACTION_KEYS.rankCheck, AUTO_TRACK_MAX)
  const findCost = findRun != null && findChecks != null ? findRun + findChecks : null

  useEffect(() => {
    inputRef.current?.focus()
    // Funnel: the form was opened (prefilled = carried in from the marketing site).
    track("project_creation_started", { prefilled: !!initialDomain, firstCheck })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose()
    }
    document.addEventListener("keydown", onKey)
    return () => document.removeEventListener("keydown", onKey)
  }, [onClose])

  // The same normalizer the landing page and the backend use, so "https://www.
  // Example.com/pricing" and "example.com" create one project, not two.
  const domain = useMemo(() => normalizeDomain(raw), [raw])
  const name = domain ? projectNameFor(domain) : ""

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (submittingRef.current) return
    // Said next to the field that needs fixing, never by a silently dead
    // button. What they typed stays in place either way.
    const errs = {
      domain: !raw.trim() ? t("domainRequiredError") : !domain ? t("domainInvalidError") : undefined,
      keyword: firstCheck && !keywordList.length ? t("keywordRequiredError") : undefined,
    }
    setFieldErrors(errs)
    if (errs.domain || errs.keyword) {
      track("project_creation_failed", {
        reason: !raw.trim() ? "missing_domain" : !domain ? "invalid_domain" : "missing_keyword",
      })
      ;(errs.domain ? inputRef.current : keywordRef.current)?.focus()
      return
    }
    setError("")
    submittingRef.current = true
    setLoading(true)
    try {
      // The first check on a project they already have: track the keyword there.
      if (existingProjectId) {
        await api.post(`/api/projects/${existingProjectId}/keywords`, {
          keywords: initialKeyword ? keywordItems(initialKeyword, keywordList) : keywordList,
        })
        router.push(`/dashboard/project/${existingProjectId}/keywords`)
        onClose()
        return
      }
      // New projects start with NO auto-check schedule — the owner sets a
      // cadence afterward on the project page (paid-only).
      const created = await api.post<T>("/api/projects", { name, domain, autoKeywords: wantsAi })
      // First-ever project → milestone + GTM conversion, deduped server-side.
      // Here rather than in each page's onCreated: the dashboard page never
      // recorded it, so most new accounts had a project but no milestone.
      void trackMilestone("first-project-created")
      // Remember "I'll add my own". The server skips the run, but the dashboard
      // and the keywords page each ask again on their own unless they can see
      // that the question was already answered — which is how choosing manual
      // still ended in a prompt on the very next screen.
      if (!wantsAi) {
        const id = (created as { id?: string } | null)?.id
        if (id) declineKeywordAi(id)
      }
      /**
       * Hold the modal until the keywords exist, then open the tracker on them.
       *
       * The server tracks the shortlist itself once the analysis finishes, so
       * the keywords arrive with or without this. What it buys is the landing:
       * redirect the moment the project is created and the tracker is empty,
       * because the run has not finished — and the page loads its list once, so
       * it stays empty until a manual refresh. Waiting means the first thing
       * seen is the ten keywords, which is the point of choosing "find them for
       * me".
       *
       * "I'll add my own" skips all of it: there is nothing to wait for, and the
       * empty tracker is exactly what was asked for.
       */
      /**
       * Straight to the tracker. No waiting.
       *
       * This used to hold the modal on "Finding your keywords…" until the run
       * finished. On a fresh account that is a homepage crawl plus a model call
       * — long enough that the dialog read as frozen, and it was: there was
       * nothing to look at and no way out of it.
       *
       * The server tracks the shortlist itself, so nothing is lost by leaving
       * early. The tracker knows a run is in flight and fills itself in when it
       * lands, which is a page that is doing something rather than a dialog
       * that is not.
       */
      const id = (created as { id?: string } | null)?.id
      // The checker's keywords, tracked in their own country and device. Their
      // first check is the spend "Track this keyword free" asked for. A failure
      // here still leaves the project, so the user adds the keywords by hand.
      const trackedKeyword =
        !!id && (!!initialKeyword || firstCheck) && keywordList.length > 0 &&
        (await api
          .post(`/api/projects/${id}/keywords`, {
            keywords: initialKeyword ? keywordItems(initialKeyword, keywordList) : keywordList,
          })
          .then(() => true, () => false))
      onCreated(created, { trackedKeyword })
      // Either choice lands inside the new project's Google Rank Tracker — the
      // manual path used to leave the user on whatever page opened the modal
      // (the Overview), with no sign of where the project went.
      if (id) router.push(`/dashboard/project/${id}/keywords`)
    } catch (err: unknown) {
      track("project_creation_failed", { reason: err instanceof ApiError ? err.code : "unknown" })
      if (onPlanLimit && err instanceof ApiError && PLAN_LIMIT_CODES.has(err.code)) {
        onPlanLimit(err.code)
        return
      }
      // The server re-validates the domain; if it disagrees with the check
      // above, say so on the field rather than as "Validation failed".
      const fieldErrs = err instanceof ApiError && err.code === "validation_error"
        ? (err.details as { fieldErrors?: Record<string, unknown> } | undefined)?.fieldErrors
        : undefined
      if (fieldErrs?.domain) {
        setFieldErrors({ domain: t("domainInvalidError") })
        inputRef.current?.focus()
      } else {
        // ApiError messages are written for people (duplicate project, daily
        // cap…); anything else is a network failure with a technical message.
        setError(err instanceof ApiError ? err.message : t("createError"))
      }
    } finally {
      submittingRef.current = false
      setLoading(false)
    }
  }

  return (
    // .fs-app because this renders from pages that are Tailwind-only (the
    // Overview), where the dashboard's scoped tokens would not otherwise reach.
    <div className="fs-app">
      <div className="modal-bg" onClick={() => { if (!raw.trim()) onClose() }}>
        <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 460 }}>
          <div className="modal-h">
            <div>
              <div className="eyebrow" style={{ margin: 0, fontSize: 11 }}>
                <span className="spark">
                  <Icon.spark />
                </span>{" "}
                {t("addModalEyebrow")}
              </div>
              <div className="b" style={{ fontSize: 18, marginTop: 4 }}>
                {firstCheck ? t("firstCheckTitle") : t("addModalTitle")}
              </div>
              {/* States what a "project" actually is before asking for a domain —
                  the label alone didn't say this tracks Google rankings over time. */}
              <div className="tiny muted" style={{ marginTop: 4, maxWidth: 360 }}>
                {firstCheck ? t("firstCheckSubtitle") : t("addModalSubtitle")}
              </div>
            </div>
            <button type="button" onClick={onClose} className="icon-btn" aria-label={t("close")}>
              <Icon.close />
            </button>
          </div>
          <form onSubmit={handleSubmit}>
            <div className="modal-b" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              <div className="tiny muted" style={{ marginBottom: -6 }}>{t("requiredNote")}</div>
              <div className="field">
                <label htmlFor="cp-domain">{t("domainLabel")}{REQUIRED_MARK}</label>
                <input
                  id="cp-domain"
                  ref={inputRef}
                  className="input lg"
                  type="text"
                  autoComplete="url"
                  inputMode="url"
                  placeholder={t("domainPlaceholder")}
                  value={raw}
                  readOnly={!!existingProjectId || loading}
                  aria-required
                  aria-invalid={!!fieldErrors.domain}
                  aria-describedby="cp-domain-msg"
                  onChange={(e) => {
                    setRaw(e.target.value)
                    // Clear the error the moment it is fixed, not on next submit.
                    if (fieldErrors.domain && normalizeDomain(e.target.value)) setFieldErrors((f) => ({ ...f, domain: undefined }))
                  }}
                  // A typo is flagged on leaving the field, before they hunt for
                  // why the button "does nothing".
                  onBlur={() => { if (raw.trim() && !domain) setFieldErrors((f) => ({ ...f, domain: t("domainInvalidError") })) }}
                />
                {/* Error, else the normalised host that will actually be
                    tracked (confirms what was understood from a pasted URL),
                    else the format examples. */}
                {fieldErrors.domain ? (
                  <span id="cp-domain-msg" className="err" role="alert">{fieldErrors.domain}</span>
                ) : domain ? (
                  <span id="cp-domain-msg" className="tiny muted">
                    {t("domainTrackedAs")}{" "}
                    <span style={{ color: "var(--text)" }}>{domain}</span> · {t("projectNameLabel")}:{" "}
                    <span style={{ color: "var(--text)" }}>{name}</span>
                  </span>
                ) : (
                  <span id="cp-domain-msg" className="tiny muted">{t("domainHint")}</span>
                )}
              </div>
              {(initialKeyword || firstCheck) && (
                <div className="field">
                  <label htmlFor="cp-keyword">
                    {multiKeyword ? t("keywordsToTrackLabel") : t("firstKeywordLabel")}
                    {firstCheck && REQUIRED_MARK}
                  </label>
                  {(() => {
                    const props = {
                      id: "cp-keyword",
                      ref: keywordRef,
                      className: "input lg",
                      value: keyword,
                      readOnly: loading,
                      "aria-required": firstCheck,
                      "aria-invalid": !!fieldErrors.keyword,
                      onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
                        setKeyword(e.target.value)
                        if (e.target.value.trim()) setFieldErrors((f) => ({ ...f, keyword: undefined }))
                      },
                    }
                    return multiKeyword
                      ? <textarea {...props} rows={Math.min(initialKeyword!.keywords.length, 6)} style={{ height: "auto", resize: "vertical" }} />
                      : <input {...props} type="text" placeholder={t("firstCheckKeywordPlaceholder")} />
                  })()}
                  {fieldErrors.keyword && <span className="err" role="alert">{fieldErrors.keyword}</span>}
                  {initialKeyword && !fieldErrors.keyword && (
                    <span className="tiny muted">
                      {t("firstKeywordHint", {
                        country: initialKeyword.location.toUpperCase(),
                        device: initialKeyword.device,
                      })}
                    </span>
                  )}
                </div>
              )}
              {/* Two plain options rather than a checkbox: "find them for me"
                  and "I'll add my own" are different starting points, and a
                  ticked box hides the second one behind the absence of the
                  first. */}
              {!firstCheck && (
              <div className="field">
                <label>{t("startLabel")}</label>
                <div style={{ display: "grid", gap: 8 }}>
                  {[
                    { on: true, title: t("autoTitle"), desc: t("autoDesc") },
                    { on: false, title: t("manualTitle"), desc: t("manualDesc") },
                  ].map((opt) => {
                    const selected = wantsAi === opt.on
                    const locked = opt.on && aiLocked
                    return (
                      <button
                        key={String(opt.on)}
                        type="button"
                        disabled={locked}
                        onClick={() => setAutoKeywords(opt.on)}
                        style={{
                          display: "flex",
                          gap: 10,
                          alignItems: "flex-start",
                          textAlign: "left",
                          padding: "11px 13px",
                          borderRadius: "var(--r-md)",
                          border: "1px solid " + (selected ? "var(--brand)" : "var(--border)"),
                          background: selected ? "var(--brand-soft)" : "transparent",
                          cursor: locked ? "not-allowed" : "pointer",
                          opacity: locked ? 0.6 : 1,
                          font: "inherit",
                        }}
                      >
                        <span
                          aria-hidden
                          style={{
                            marginTop: 2,
                            width: 14,
                            height: 14,
                            borderRadius: "50%",
                            flexShrink: 0,
                            border: "2px solid " + (selected ? "var(--brand)" : "var(--border)"),
                            background: selected
                              ? "radial-gradient(circle, var(--brand) 0 3px, transparent 4px)"
                              : "transparent",
                          }}
                        />
                        <span style={{ minWidth: 0 }}>
                          <span className="b" style={{ fontSize: 13, display: "block" }}>
                            {opt.title}
                            {locked && <span className="tiny muted" style={{ marginLeft: 6, fontWeight: 500 }}>· {t("paidPlansTag")}</span>}
                          </span>
                          <span className="tiny muted" style={{ display: "block", marginTop: 2 }}>{opt.desc}</span>
                          {opt.on && !locked && (
                            <CreditCost
                              action={CREDIT_ACTION_KEYS.keywordSuggestions}
                              cost={findCost}
                              upTo
                              showBalance={false}
                              className="mt-1"
                            />
                          )}
                        </span>
                      </button>
                    )
                  })}
                </div>
              </div>
              )}
              {error && (
                <div
                  className="card tight"
                  style={{ borderColor: "var(--neg)", background: "var(--neg-soft)", color: "var(--neg)", fontSize: 12 }}
                >
                  {error}
                </div>
              )}
            </div>
            <div className="modal-f">
              {/* Nothing to cancel once the project exists — the run is server
                  side and the keywords are coming either way. Closing here would
                  only strand the user on a dashboard mid-redraw. */}
              <button type="button" className="btn" onClick={onClose}>
                {t("cancel")}
              </button>
              <button type="submit" className="btn primary" disabled={loading} aria-busy={loading}>
                {loading && <Loader2 aria-hidden className="size-3.5 animate-spin" />}
                {loading ? t("creating") : firstCheck ? t("startRankingCheck") : t("createProject")}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  )
}
