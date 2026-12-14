"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { useParams, useRouter } from "next/navigation"
import { useLocale } from "next-intl"
import Link from "next/link"
import { ArrowLeft, Check, ChevronDown, Copy, ExternalLink, FileJson, ListTree, Pencil, Printer, RefreshCw, RotateCcw, Share2, XCircle } from "lucide-react"
import { useAuth } from "@/lib/auth"
import { api, ApiError } from "@/lib/api"
import { downloadJSON } from "@/lib/csv"
import { CREDIT_ACTION_KEYS, notifyCreditsChanged, quoteCredits, useCreditRates } from "@/lib/credits"
import { CACHE_DAYS, isRunning, type Facts, type GbpAuditResponse } from "@/lib/gbp-audit"
import { EditButton, Editable, explain, FigureProvider, InlineEditProvider, setIn, without, type Path } from "@/components/gbp-audit/inline-edit"
import { ConfirmDialog } from "@/components/dashboard/confirm-dialog"
import { auditCopyJson } from "@/lib/gbp-audit-json"
import type { CompetitorLeaderboard, Scan } from "@/components/maps-tracker/types"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import {
  Alarm,
  heroButton,
  heroButtonPrimary,
  Notice,
  OtherAudits,
  Progress,
  ReportHero,
  ReportSections,
  Tabs,
  tabCounts,
  TABS,
  usePrintAll,
  type TabKey,
} from "@/components/gbp-audit/report"
import { ShareAuditDialog } from "@/components/gbp-audit/share-dialog"
import { DemoBanner, useDemoGuard } from "@/components/dashboard/demo-banner"
import { DEMO_BRAND, DEMO_ID } from "@/lib/demo/shared"
import { MAPS_AUDIT_CREATE_HREF } from "@/lib/demo/maps-audit"

// Consecutive failed polls (5xx / network) tolerated before giving up.
const MAX_POLL_FAILURES = 5
const POLL_MS = 3000
// focus:text-foreground too: the base item pairs the brand-blue accent with white text, unreadable on bg-muted.
const menuItem = "text-[13px] focus:bg-muted focus:text-foreground"

/**
 * Everything behind the report, as one JSON file: the AI Optimization Plan first (null on the demo, or when
 * the AI couldn't write one), then the audit, every fact read from Google (profile, reviews, posts,
 * competitors' profiles, website, citations, searches), the scored report, and the rank grid's Maps Tracker
 * scan with the competitors' rankings at each point, which the report reads separately.
 */
async function auditJson(data: GbpAuditResponse) {
  const grid = data.facts?.grid
  let scan: Scan | null = null
  let competitors: CompetitorLeaderboard | null = null
  if (grid?.scanId) {
    // Best effort, like the report: the file is still worth having without them.
    scan = (await api.get<{ scan: Scan }>(`/api/maps-tracker/scans/${grid.scanId}`).catch(() => null))?.scan ?? null
    const keyword = scan?.keywords.find((k) => k.normalizedKeyword === grid.keyword) ?? scan?.keywords[0]
    if (keyword) competitors = await api.get<CompetitorLeaderboard>(`/api/maps-tracker/scans/${grid.scanId}/keywords/${keyword.id}/competitors`).catch(() => null)
  }
  const { aiPlan = null, ...rest } = data
  return { exportedAt: new Date().toISOString(), reportUrl: window.location.href.split("#")[0], aiPlan, ...rest, rankGrid: { scan, competitors } }
}

const jsonFileName = (data: GbpAuditResponse) => {
  const name = (data.facts?.business.name ?? data.audit.name ?? "business").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")
  return `google-maps-audit-${name || "business"}-${data.audit.createdAt.slice(0, 10)}.json`
}

export default function GoogleMapsAuditReportPage() {
  const router = useRouter()
  const { id } = useParams<{ id: string }>()
  const isDemo = id === DEMO_ID
  // The demo audit is read-only: re-running, re-checking and sharing show the demo prompt.
  const guard = useDemoGuard(isDemo, MAPS_AUDIT_CREATE_HREF)
  const { user, loading: authLoading } = useAuth()

  const [data, setData] = useState<GbpAuditResponse | null>(null)
  const [error, setError] = useState("")
  const [starting, setStarting] = useState<"rerun" | "keyword" | null>(null)
  const [tab, setTab] = useState<TabKey>("overview")
  const [shareOpen, setShareOpen] = useState(false)
  // Copy / Export JSON: the one running. On an audit with no AI plan it writes one first (charged, planWait),
  // and goes on once the plan lands or fails.
  const [jsonAction, setJsonAction] = useState<"copy" | "export" | null>(null)
  const [planWait, setPlanWait] = useState(false)
  const [copyNote, setCopyNote] = useState("")
  const { rates } = useCreditRates()
  const aiCredits = quoteCredits(rates, CREDIT_ACTION_KEYS.gbpAiPlan)
  const locale = useLocale()
  const [aiStarting, setAiStarting] = useState(false)
  const [aiError, setAiError] = useState("")
  // While waiting on an AI plan: the generatedAt of the plan there was before (null = none). Undefined = not waiting.
  const aiWaitRef = useRef<string | null | undefined>(undefined)
  // Print / PDF lays out the whole report, not just the open tab.
  const { printAll, print } = usePrintAll()
  // One poll chain at a time: leaving the page or switching audit bumps the generation, so an in-flight poll drops its
  // result instead of rescheduling.
  const pollGenRef = useRef(0)
  const pollTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const failuresRef = useRef(0)
  // Inline editing (in-house team only): on while `editing`. Saves run one at a time, each from what the
  // last one returned, so two quick edits to one section can't undo each other. A path starting "edits"
  // is an override of the worked-out report, "aiPlan" the AI plan; anything else is a section of the facts.
  const [editing, setEditing] = useState(false)
  const [confirmReset, setConfirmReset] = useState(false)
  const [resetting, setResetting] = useState(false)
  const dataRef = useRef<GbpAuditResponse | null>(null)
  const saveQueue = useRef<Promise<unknown>>(Promise.resolve())
  const show = (res: GbpAuditResponse) => {
    dataRef.current = res
    setData(res)
  }
  const saveFact = useCallback(
    (path: Path, value: unknown) => {
      const run = saveQueue.current.then(async () => {
        const d = dataRef.current
        if (!d?.facts) throw new Error("This audit has no data to edit.")
        const [section, ...rest] = path as [keyof Facts | "edits" | "aiPlan", ...Path]
        const base = `/api/gbp-audit/${id}`
        try {
          const res =
            section === "edits"
              ? await api.patch<GbpAuditResponse>(`${base}/report-edits`, setIn(d.edits ?? {}, rest, value))
              : section === "aiPlan"
                ? await api.patch<GbpAuditResponse>(`${base}/ai-plan`, setIn(d.aiPlan, rest, value))
                : await api.patch<GbpAuditResponse>(`${base}/facts`, { [section]: setIn(d.facts[section], rest, value) })
          show(res)
        } catch (err) {
          throw new Error(explain(err))
        }
      })
      saveQueue.current = run.catch(() => undefined)
      return run
    },
    [id],
  )
  const resetFacts = async () => {
    setResetting(true)
    try {
      show(await api.delete<GbpAuditResponse>(`/api/gbp-audit/${id}/facts`))
      setConfirmReset(false)
    } catch (err) {
      setError(explain(err))
    } finally {
      setResetting(false)
    }
  }

  // The tab lives in the hash, so a link or a reload lands on the same one.
  useEffect(() => {
    const fromHash = window.location.hash.slice(1) as TabKey
    if (TABS.some((t) => t.key === fromHash)) setTab(fromHash)
  }, [])
  const openTab = (t: TabKey) => {
    setTab(t)
    window.history.replaceState(null, "", `#${t}`)
  }

  useEffect(() => {
    if (!authLoading && !user) {
      router.push("/login")
      return
    }
    if (!authLoading && user && id) load(++pollGenRef.current)
    return () => {
      pollGenRef.current++
      clearTimeout(pollTimerRef.current)
    }
    // user?.id, not user: AuthProvider swaps in a fresh user object after /api/auth/me, which would start a second loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, authLoading, id])

  const load = async (gen: number) => {
    try {
      const res = await api.get<GbpAuditResponse>(`/api/gbp-audit/${id}`)
      if (gen !== pollGenRef.current) return
      failuresRef.current = 0
      setError("")
      show(res)
      if (aiWaitRef.current !== undefined && !res.aiPlanPending) {
        // Done: a plan that didn't change means it failed, and its credits came back.
        if ((res.aiPlan?.generatedAt ?? null) === aiWaitRef.current) setAiError("The AI couldn't write a plan this time, and you weren't charged. Please try again.")
        aiWaitRef.current = undefined
        notifyCreditsChanged()
      }
      if (isRunning(res.audit.status) || res.aiPlanPending) pollTimerRef.current = setTimeout(() => load(gen), POLL_MS)
    } catch (err) {
      if (gen !== pollGenRef.current) return
      // A 4xx (not found, no access) won't change by asking again; a 5xx or network blip might.
      const status = err instanceof ApiError ? err.status : 0
      failuresRef.current += 1
      if ((status >= 400 && status < 500) || failuresRef.current > MAX_POLL_FAILURES) {
        setError(status === 404 ? "That audit doesn't exist, or belongs to another account." : err instanceof Error && err.message ? err.message : "Couldn't load this audit.")
        return
      }
      pollTimerRef.current = setTimeout(() => load(gen), POLL_MS + 1000)
    }
  }

  /**
   * A new audit of the same listing. Inside the cache window "Run again" is
   * served from the cache (free) — the business isn't fetched from Google again
   * for CACHE_DAYS, whoever asks. A new keyword reuses the cached listing and
   * reviews and only runs that keyword's grid.
   */
  const start = async (kind: "rerun" | "keyword", keyword?: string) => {
    if (!data || starting) return
    setStarting(kind)
    try {
      // The listing's own Maps link when we have it: it names the business exactly, whatever was pasted the first time.
      const url = data.facts?.business.mapsUrl ?? data.audit.input
      const body = { url, keyword: kind === "rerun" ? data.audit.keyword : keyword }
      const { audit } = await api.post<{ audit: { id: string } }>("/api/gbp-audit", body)
      router.push(`/dashboard/google-maps-audit/${audit.id}${kind === "keyword" ? "#rankings" : ""}`)
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : "Couldn't start the audit. Please try again.")
      setStarting(null)
    }
  }

  /** Starts the AI plan (charged), then polls the report until it lands. */
  const generatePlan = async () => {
    if (!data || aiStarting || data.aiPlanPending) return
    setAiStarting(true)
    setAiError("")
    try {
      await api.post(`/api/gbp-audit/${id}/ai-plan`, { locale })
      notifyCreditsChanged()
      aiWaitRef.current = data.aiPlan?.generatedAt ?? null
      setData((d) => (d ? { ...d, aiPlanPending: true } : d))
      clearTimeout(pollTimerRef.current)
      pollTimerRef.current = setTimeout(() => load(++pollGenRef.current), POLL_MS)
    } catch (err) {
      setAiError(err instanceof Error && err.message ? err.message : "Couldn't start the AI plan. Please try again.")
    } finally {
      setAiStarting(false)
    }
  }

  const runJson = async (action: "copy" | "export", d: GbpAuditResponse) => {
    try {
      // Export is the full raw dump; Copy is the tidy format (lib/gbp-audit-json.ts), ready to paste.
      if (action === "export") return downloadJSON(jsonFileName(d), await auditJson(d))
      const json = auditCopyJson(d, { exportedAt: new Date().toISOString(), reportUrl: window.location.href.split("#")[0]! })
      await navigator.clipboard.writeText(JSON.stringify(json, null, 2))
      setCopyNote("Copied")
      setTimeout(() => setCopyNote(""), 2000)
    } catch {
      // Browsers let a click copy only for a few seconds: a plan that took a minute to write outlives it.
      if (action === "copy") setCopyNote("Click again to copy")
    } finally {
      setJsonAction(null)
    }
  }
  const startJson = (action: "copy" | "export") => {
    if (!data || jsonAction) return
    setJsonAction(action)
    setCopyNote("")
    if (data.aiPlan || isDemo) return void runJson(action, data)
    setPlanWait(true)
    generatePlan()
  }
  useEffect(() => {
    if (!planWait || !jsonAction || !data || aiStarting || data.aiPlanPending) return
    setPlanWait(false)
    // Still no plan: the AI couldn't write one, at no charge, and the AI plan tab says why.
    if (!data.aiPlan) openTab("ai-plan")
    runJson(jsonAction, data)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [planWait, data, aiStarting])

  if (authLoading || !user) return null

  const planNote =
    data?.aiPlan || isDemo ? "" : `. The AI plan is written first${aiCredits != null ? ` (${aiCredits} credits)` : ""}, so it's included.`

  const back = (
    <div className="mb-3 print:hidden">
      <Button asChild variant="ghost" size="sm" className="-ml-2 gap-1.5 text-[13px]">
        <Link href="/dashboard/google-maps-audit">
          <ArrowLeft className="h-4 w-4" /> All Google Maps audits
        </Link>
      </Button>
    </div>
  )

  if (!data) {
    return (
      <div className="page">
        {back}
        {error ? (
          <div className="grid min-h-[50vh] place-items-center px-6">
            <div className="max-w-sm text-center">
              <XCircle className="mx-auto h-8 w-8 text-destructive" />
              <h2 className="mt-3 text-lg font-semibold">Report unavailable</h2>
              <p className="mt-1.5 text-[13px] leading-relaxed text-muted-foreground">{error}</p>
            </div>
          </div>
        ) : (
          <div className="grid min-h-[50vh] place-items-center">
            <div className="text-center">
              <RefreshCw className="mx-auto h-7 w-7 animate-spin text-primary" />
              <p className="mt-3 text-[13px] text-muted-foreground">Loading report…</p>
            </div>
          </div>
        )}
      </div>
    )
  }

  const { audit, facts, report } = data
  const running = isRunning(audit.status)
  const mapsUrl = facts?.business.mapsUrl

  return (
    <div className="page">
      {isDemo && <DemoBanner createHref={MAPS_AUDIT_CREATE_HREF} subject={DEMO_BRAND.store.name} />}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Button asChild variant="ghost" size="sm" className="-ml-2 gap-1.5 text-[13px]">
          <Link href="/dashboard/google-maps-audit">
            <ArrowLeft className="h-4 w-4" /> All Google Maps audits
          </Link>
        </Button>
        {!running && (
          <div className="flex flex-wrap gap-2">
            {user.inhouse && !isDemo && audit.status === "COMPLETED" && facts && (
              <button type="button" className={editing ? heroButtonPrimary : heroButton} onClick={() => setEditing((v) => !v)} aria-pressed={editing}>
                <Pencil className="h-3.5 w-3.5" /> {editing ? "Done editing" : "Edit data"}
              </button>
            )}
            {mapsUrl && (
              <a href={mapsUrl} target="_blank" rel="noopener noreferrer" className={heroButton}>
                <ExternalLink className="h-3.5 w-3.5" /> Open on Google Maps
              </a>
            )}
            {report && (
              <button
                type="button"
                className={heroButton}
                disabled={jsonAction !== null}
                title={`Copy this audit as tidy JSON: business, scores, checks, keywords, reviews, competitors, rank grid and AI plan${planNote}`}
                onClick={() => startJson("copy")}
              >
                {copyNote === "Copied" ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {jsonAction === "copy" ? (planWait ? "Writing AI plan…" : "Copying…") : copyNote || "Copy JSON"}
              </button>
            )}
            {report && (
              // modal={false}: a modal menu that opens the share dialog leaves the page unclickable.
              <DropdownMenu modal={false}>
                <DropdownMenuTrigger className={heroButton} disabled={printAll || jsonAction === "export"}>
                  <Share2 className="h-3.5 w-3.5" />
                  {jsonAction === "export" ? (planWait ? "Writing AI plan…" : "Preparing…") : printAll ? "Preparing…" : audit.shareToken ? "Shared" : "Share"}
                  <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-56 p-1.5">
                  {audit.status === "COMPLETED" && (
                    <DropdownMenuItem className={menuItem} onSelect={guard(() => setShareOpen(true))}>
                      <Share2 /> {audit.shareToken ? "Shared link" : "Share link"}
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem className={menuItem} onSelect={print}>
                    <Printer /> Print / PDF
                  </DropdownMenuItem>
                  <DropdownMenuItem className={menuItem} onSelect={() => startJson("export")} title={`Download every piece of data behind this report as a JSON file${planNote}`}>
                    <FileJson /> Export JSON
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            <button
              type="button"
              className={heroButtonPrimary}
              onClick={guard(() => start("rerun"))}
              disabled={starting !== null}
              title={`Google data is kept for ${CACHE_DAYS} days: running again inside that window reuses it for free`}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${starting === "rerun" ? "animate-spin" : ""}`} />
              {starting === "rerun" ? "Starting…" : "Run again"}
            </button>
          </div>
        )}
      </div>
      {editing && (
        <div className="sticky top-2 z-20 mb-3 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-[10px] border border-brand/40 bg-brand-soft/95 px-4 py-2.5 text-[13px] shadow-sm backdrop-blur print:hidden">
          <span className="min-w-0 flex-1">
            <b className="font-medium">Editing.</b> Click any outlined value to change it, or double-click a pin on a map for its rank: Enter or clicking away saves, Esc cancels. Scores, checks and
            the plan follow the data after each save, unless you type them yourself; clear a typed figure to get the worked-out one back.
          </span>
          <Link href={`/dashboard/google-maps-audit/${audit.id}/edit`} className="inline-flex items-center gap-1 font-medium text-brand hover:underline">
            <ListTree className="h-3.5 w-3.5" /> All fields
          </Link>
          {audit.editedAt && (
            <button type="button" className="inline-flex items-center gap-1 font-medium text-muted-foreground hover:text-foreground" onClick={() => setConfirmReset(true)}>
              <RotateCcw className="h-3.5 w-3.5" /> Reset to Google&apos;s data
            </button>
          )}
          <button type="button" className={heroButtonPrimary} onClick={() => setEditing(false)}>
            Done
          </button>
        </div>
      )}
      <InlineEditProvider value={editing && facts ? saveFact : null}>
      <FigureProvider value={data.edits?.text}>
      <ReportHero data={data} onOpenPlan={() => openTab("plan")} />

      <div className="mt-5 space-y-5">
        {error && <Alarm>{error}</Alarm>}
        {running && <Progress step={audit.progress?.step ?? null} />}
        {audit.status === "FAILED" && audit.error && <Alarm>{audit.error}</Alarm>}
        {facts?.notes.map((n, i) => (
          <Notice key={i}>
            <Editable path={["notes", i]} value={n} kind="long" required>
              {n}
            </Editable>{" "}
            <EditButton remove path={["notes"]} next={() => without(facts.notes, i)} label="Remove this note" />
          </Notice>
        ))}
        {facts && <EditButton path={["notes"]} next={() => [...facts.notes, "A note for the client."]} label="Add a note" />}

        {facts && report && (
          <>
            <Tabs active={tab} onChange={openTab} counts={tabCounts(data)} />
            <ReportSections
              data={data}
              tab={tab}
              printAll={printAll}
              onOpen={openTab}
              onCheckKeyword={guard((k: string) => start("keyword", k))}
              checking={starting === "keyword"}
              aiPlan={{ generate: guard(generatePlan), pending: aiStarting || !!data.aiPlanPending, error: aiError }}
            />
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              Data from Google via DataForSEO, fetched{" "}
              <Editable path={["fetchedAt"]} value={facts.fetchedAt} kind="date" required>
                {new Date(facts.fetchedAt).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}
              </Editable>
              {audit.fromCache ? `; the profile and reviews were reused from the ${CACHE_DAYS}-day cache and not charged` : ""}. The rank grid is a Google Maps
              Tracker scan. The profile score is FreeSERP&apos;s weighted checklist, not a score Google publishes.
            </p>
            <div className="print:hidden">
              <OtherAudits audits={data.others} />
            </div>
          </>
        )}
      </div>
      </FigureProvider>
      </InlineEditProvider>
      <ConfirmDialog
        open={confirmReset}
        title="Reset to Google's data?"
        body="Every edit to this audit's data and report is undone (the AI plan keeps its edits until it is generated again). The report, its shared link and the client report builder go back to what the audit fetched."
        confirmLabel="Reset"
        danger
        busy={resetting}
        onConfirm={resetFacts}
        onClose={() => setConfirmReset(false)}
      />
      <ShareAuditDialog
        auditId={audit.id}
        shareToken={audit.shareToken ?? null}
        open={shareOpen}
        onOpenChange={setShareOpen}
        onChange={(token) => setData((d) => (d ? { ...d, audit: { ...d.audit, shareToken: token } } : d))}
      />
    </div>
  )
}
