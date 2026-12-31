"use client"

import { useEffect, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"
import Link from "next/link"
import { useAuth } from "@/lib/auth"
import { api, ApiError } from "@/lib/api"
import { BUY_CREDITS_HREF, CREDIT_ACTION_KEYS, useCreditQuote, useCreditRates } from "@/lib/credits"
import { ENGINE_NAMES, ENGINE_UNITS, MEASURED, PAGE_CHOICES, TEAM_CLAUDE_QUESTIONS, TEAM_DEFAULT, TEAM_ENGINES, type AuditStatus, type MeasuredEngine } from "@/lib/aeo"
import { Icon } from "@/components/dashboard/icons"
import { CONFIRM_THRESHOLD, CreditCost, CreditCostConfirm } from "@/components/dashboard/credit-cost"
import { Checkbox } from "@/components/ui/checkbox"
import { ReportHistory } from "@/components/dashboard/report-history"
import { AuditQueuePanel } from "@/components/dashboard/audit-queue"
import { aeoAuditDemoRow } from "@/lib/demo/aeo-audit"

// The ReportHistory panel knows four states; an audit has more phases than that.
const HISTORY_STATUS: Record<AuditStatus, "PENDING" | "PROCESSING" | "COMPLETED" | "FAILED"> = {
  QUEUED: "PENDING",
  CRAWLING: "PROCESSING",
  CHECKING: "PROCESSING",
  ANALYZING: "PROCESSING",
  SCORING: "PROCESSING",
  COMPLETED: "COMPLETED",
  FAILED: "FAILED",
}

export default function AeoAuditPage() {
  const router = useRouter()
  const { user, loading: authLoading } = useAuth()
  const tc = useTranslations("credits")

  const [url, setUrl] = useState("")
  const [pages, setPages] = useState<(typeof PAGE_CHOICES)[number]>(10)
  // The in-house team's audits cost us less: no AI Overviews, Claude (asked fewer questions) and Perplexity opt-in, and a slower queue.
  const team = !!user?.inhouse
  const offered: readonly MeasuredEngine[] = team ? TEAM_ENGINES : MEASURED
  const [picked, setPicked] = useState<MeasuredEngine[] | null>(null) // null until changed: the user loads after the first render
  const engines: readonly MeasuredEngine[] = picked ?? (team ? TEAM_DEFAULT : MEASURED)
  const claudeFew = team && engines.includes("claude") ? ` Claude gets the first ${TEAM_CLAUDE_QUESTIONS}.` : ""
  const units = engines.reduce((n, e) => n + ENGINE_UNITS[e], 0)
  const quote = useCreditQuote(CREDIT_ACTION_KEYS.aeoAudit, units)
  // What each engine adds and the base, for the labels: off for worker-plan users, who don't pay in credits.
  const rate = useCreditRates().rates?.actions.find((r) => r.action === CREDIT_ACTION_KEYS.aeoAudit && r.variant == null)
  const price = quote.applies && rate ? { base: rate.baseCredits ?? 0, of: (e: MeasuredEngine) => ENGINE_UNITS[e] * rate.credits } : undefined
  const [confirmRun, setConfirmRun] = useState(false)
  const [starting, setStarting] = useState(false)
  // Synchronous double-submit guard: `disabled` only updates on the next render.
  const submittingRef = useRef(false)
  const [error, setError] = useState("")
  const [shortOfCredits, setShortOfCredits] = useState(false)
  // The team's queue: audits added from here, and how many of its audits have finished.
  const [queued, setQueued] = useState(0)
  const [finished, setFinished] = useState(0)

  useEffect(() => {
    if (!authLoading && !user) router.push("/login")
  }, [user, authLoading, router])

  const formOk = () => {
    setError("")
    setShortOfCredits(false)
    if (!url.trim()) setError("Enter a website, e.g. example.com.")
    else if (!engines.length) setError("Pick at least one AI engine.")
    else return true
    return false
  }

  // Run audit: checks the form, then confirms the price when it's worth confirming (all five engines are 130 credits).
  const askToStart = () => {
    if (!formOk()) return
    if (quote.applies && (quote.cost ?? 0) >= CONFIRM_THRESHOLD) setConfirmRun(true)
    else void start()
  }

  const start = async () => {
    if (submittingRef.current) return
    submittingRef.current = true
    setStarting(true)
    try {
      const { audit } = await api.post<{ audit: { id: string } }>("/api/aeo-audit", { url: url.trim(), pages, engines })
      // Left true while navigating away, so a stray click can't start a second audit.
      router.push(`/dashboard/aeo-audit/${audit.id}`)
    } catch (err) {
      setShortOfCredits(err instanceof ApiError && err.code === "insufficient_credits")
      setError(err instanceof Error && err.message ? err.message : "Couldn't start the audit. Please try again.")
      setStarting(false)
      submittingRef.current = false
    }
  }

  // Keeps the engines and pages picked, ready for the next site.
  const addToQueue = async () => {
    if (!formOk() || submittingRef.current) return
    submittingRef.current = true
    setStarting(true)
    try {
      await api.post("/api/audit-queue", { tool: "aeo", url: url.trim(), pages, engines })
      setUrl("")
      setQueued((n) => n + 1)
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : "Couldn't add it to the queue. Please try again.")
    }
    setStarting(false)
    submittingRef.current = false
  }

  if (authLoading) {
    return (
      <div className="page" style={{ color: "var(--text-mute)", fontSize: 13, padding: 60, textAlign: "center" }}>
        Loading…
      </div>
    )
  }
  if (!user) return null

  return (
    <div className="page">
      <div className="page-h" style={{ alignItems: "flex-start" }}>
        <div style={{ minWidth: 0 }}>
          <h1>AEO &amp; GEO Audit</h1>
          <div className="sub">
            See how ready a website is for AI answer engines: an AEO and a GEO score, readiness for ChatGPT, Claude, Perplexity,
            Gemini, AI Overviews and Copilot, how often they actually cite the site, and a fix list ranked by impact.
          </div>
        </div>
        <div className="row" style={{ flexWrap: "wrap", justifyContent: "flex-end" }}>
          {team && (
            <button type="button" onClick={() => void addToQueue()} disabled={starting} className="btn" title="Runs after the ones already in line, charged when it starts. You can close the page.">
              Add to queue
            </button>
          )}
          <button type="button" onClick={askToStart} disabled={starting} className="btn primary">
            {starting ? (
              "Starting…"
            ) : (
              <>
                <Icon.zap />
                Run audit
              </>
            )}
          </button>
          <CreditCost action={CREDIT_ACTION_KEYS.aeoAudit} units={units} className="mt-2" />
        </div>
      </div>
      <CreditCostConfirm
        action={CREDIT_ACTION_KEYS.aeoAudit}
        units={units}
        title="Run the audit"
        description={`Asks ${new Intl.ListFormat("en-GB").format(engines.map((e) => ENGINE_NAMES[e]!))} 10 questions each.${claudeFew}`}
        open={confirmRun}
        onOpenChange={setConfirmRun}
        onConfirm={() => void start()}
      />

      <div className="card" style={{ padding: 18, display: "grid", gap: 16 }}>
        <label className="col" style={{ gap: 6 }}>
          <span className="tiny muted" style={{ textTransform: "uppercase", letterSpacing: "0.04em", fontWeight: 600 }}>
            Website
          </span>
          {/* type="text", not "url": people type "example.com", which a url input rejects */}
          <input
            className="input"
            placeholder="example.com"
            inputMode="url"
            autoComplete="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && askToStart()}
          />
        </label>
        <div className="col" style={{ gap: 6 }}>
          <span className="tiny muted" style={{ textTransform: "uppercase", letterSpacing: "0.04em", fontWeight: 600 }}>
            AI engines to ask
          </span>
          <div className="row" style={{ gap: 16, flexWrap: "wrap", alignItems: "center" }}>
            {offered.map((engine) => (
              <label key={engine} className="row" style={{ gap: 6, cursor: "pointer", fontSize: 13 }}>
                <Checkbox
                  checked={engines.includes(engine)}
                  onCheckedChange={(on) => setPicked(offered.filter((e) => (e === engine ? on === true : engines.includes(e))))}
                />
                {ENGINE_NAMES[engine]}
                {price && <span className="muted tnum">· {price.of(engine)} credits</span>}
              </label>
            ))}
          </div>
          <span className="tiny muted">
            Each engine answers 10 customer questions.{claudeFew}
            {price && ` The crawl and checks are ${price.base} credits; each engine you tick adds its price.`}
          </span>
        </div>
        <div className="col" style={{ gap: 6 }}>
          <span className="tiny muted" style={{ textTransform: "uppercase", letterSpacing: "0.04em", fontWeight: 600 }}>
            Pages to read besides the homepage
          </span>
          <div className="row" style={{ gap: 12, flexWrap: "wrap", alignItems: "center" }}>
            <div className="pill-toggle" role="radiogroup" aria-label="Pages to read">
              {PAGE_CHOICES.map((n) => (
                <button key={n} type="button" role="radio" aria-checked={pages === n} className={pages === n ? "active" : ""} onClick={() => setPages(n)}>
                  {n}
                </button>
              ))}
            </div>
            <span className="tiny muted">
              {team
                ? "More pages take longer. The AI engines' answers can take up to an hour. You can leave the page: the audit keeps running."
                : "More pages take longer. An audit usually finishes in 2–5 minutes."}
            </span>
          </div>
        </div>
      </div>

      {error && (
        <div
          className="card tight"
          role="alert"
          style={{ marginTop: 14, borderColor: "var(--neg)", background: "var(--neg-soft)", color: "var(--neg)", fontSize: 12 }}
        >
          {error}
          {shortOfCredits && (
            <>
              {" "}
              <Link href={BUY_CREDITS_HREF} style={{ color: "inherit", textDecoration: "underline" }}>
                {tc("buyCredits")}
              </Link>
            </>
          )}
        </div>
      )}

      {team && <AuditQueuePanel tool="aeo" version={queued} onFinish={setFinished} />}

      <ReportHistory<AuditListItem>
        key={finished}
        path="/api/aeo-audit"
        demo={aeoAuditDemoRow()}
        emptyText="No AEO audits yet. Run your first one above."
        toRow={(a) => {
          const host = new URL(a.origin).hostname.replace(/^www\./, "")
          return {
            id: a.id,
            title: host,
            subtitle: a.aeoScore !== null && a.geoScore !== null ? `AEO ${a.aeoScore} · GEO ${a.geoScore}` : undefined,
            domain: host,
            status: HISTORY_STATUS[a.status],
            createdAt: a.createdAt,
            href: `/dashboard/aeo-audit/${a.id}`,
          }
        }}
      />
    </div>
  )
}

// GET /api/aeo-audit list shape.
type AuditListItem = {
  id: string
  origin: string
  status: AuditStatus
  aeoScore: number | null
  geoScore: number | null
  createdAt: string
}
