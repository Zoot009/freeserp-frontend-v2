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
import { normalizeDomain, projectNameFor, type PendingKeyword } from "@/lib/pendingDomain"
import { useRouter } from "@/i18n/navigation"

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
  const [keyword, setKeyword] = useState(initialKeyword?.keyword ?? "")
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
  const [error, setError] = useState("")
  const router = useRouter()
  const inputRef = useRef<HTMLInputElement>(null)
  const { rates } = useCreditRates()
  // "Find them for me" is the keyword run AND the first check of every keyword
  // it tracks. Quoting only the run said 8 credits for something that can
  // spend 18, so the label is the ceiling of both together.
  const findRun = quoteCredits(rates, CREDIT_ACTION_KEYS.keywordSuggestions)
  const findChecks = quoteCredits(rates, CREDIT_ACTION_KEYS.rankCheck, AUTO_TRACK_MAX)
  const findCost = findRun != null && findChecks != null ? findRun + findChecks : null

  useEffect(() => {
    inputRef.current?.focus()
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
    if (!domain) {
      // The button used to just be `disabled` here, so clicking it with an
      // empty/invalid field did nothing at all — no message, no shake,
      // nothing to explain why "Create project" wasn't working. Surface the
      // same error box the API-failure path already uses instead.
      setError(t("domainRequiredError"))
      inputRef.current?.focus()
      return
    }
    if (firstCheck && !keyword.trim()) {
      setError(t("keywordRequiredError"))
      return
    }
    setError("")
    setLoading(true)
    try {
      // The first check on a project they already have: track the keyword there.
      if (existingProjectId) {
        await api.post(`/api/projects/${existingProjectId}/keywords`, { keywords: [keyword.trim()] })
        router.push(`/dashboard/project/${existingProjectId}/keywords`)
        onClose()
        return
      }
      // New projects start with NO auto-check schedule — the owner sets a
      // cadence afterward on the project page (paid-only).
      const created = await api.post<T>("/api/projects", { name, domain, autoKeywords: wantsAi })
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
      // The checker's keyword, tracked in its own country and device. Its first
      // check is the spend "Track this keyword free" asked for. A failure here
      // still leaves the project, so the user adds the keyword by hand.
      const kw = keyword.trim()
      const trackedKeyword =
        !!id && (!!initialKeyword || firstCheck) && !!kw &&
        (await api
          .post(`/api/projects/${id}/keywords`, {
            keywords: [initialKeyword ? { keyword: kw, location: initialKeyword.location, device: initialKeyword.device } : kw],
          })
          .then(() => true, () => false))
      onCreated(created, { trackedKeyword })
      // Either choice lands inside the new project's Google Rank Tracker — the
      // manual path used to leave the user on whatever page opened the modal
      // (the Overview), with no sign of where the project went.
      if (id) router.push(`/dashboard/project/${id}/keywords`)
    } catch (err: unknown) {
      if (onPlanLimit && err instanceof ApiError && PLAN_LIMIT_CODES.has(err.code)) {
        onPlanLimit(err.code)
        return
      }
      setError(err instanceof Error ? err.message : t("createError"))
    } finally {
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
              <div className="field">
                <label htmlFor="cp-domain">{t("domainLabel")}</label>
                <input
                  id="cp-domain"
                  ref={inputRef}
                  className="input lg"
                  type="text"
                  autoComplete="url"
                  placeholder={t("domainPlaceholder")}
                  value={raw}
                  readOnly={!!existingProjectId}
                  onChange={(e) => setRaw(e.target.value)}
                />
                {/* The derived name, shown rather than asked for: it confirms
                    what was understood from a pasted URL before anything is
                    created. Falls back to the format hint while the input is
                    not yet a usable domain. */}
                {name ? (
                  <span className="tiny muted">
                    {t("projectNameLabel")}:{" "}
                    <span style={{ color: "var(--text)" }}>{name}</span>
                  </span>
                ) : (
                  <span className="tiny muted">{t("domainHint")}</span>
                )}
              </div>
              {(initialKeyword || firstCheck) && (
                <div className="field">
                  <label htmlFor="cp-keyword">{t("firstKeywordLabel")}</label>
                  <input
                    id="cp-keyword"
                    className="input lg"
                    type="text"
                    placeholder={t("firstCheckKeywordPlaceholder")}
                    value={keyword}
                    onChange={(e) => setKeyword(e.target.value)}
                  />
                  {initialKeyword && (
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
              <button type="submit" className="btn primary" disabled={loading}>
                {loading ? t("creating") : firstCheck ? t("startRankingCheck") : t("createProject")}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  )
}
