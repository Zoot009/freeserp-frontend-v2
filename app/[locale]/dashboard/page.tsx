"use client"

/**
 * SEO Dashboard — one project at a time.
 *
 * Layout follows the reference: five headline figures across the top, the setup
 * strip, then two wide/narrow rows — Position Tracking beside Site Audit, and
 * Traffic Analytics beside Keyword Movement.
 *
 * Everything here comes from real endpoints:
 *   • /api/projects              — the project list behind the switcher
 *   • /api/projects/:id          — keywords with their latest check (position,
 *                                  deltas, volume, modelled traffic) plus the
 *                                  domain's authority + backlinks
 *   • /api/overview              — coverage stats and the average-position trend
 *   • /api/projects/:id/overview — estimated traffic + ranking pages over time
 *   • /api/gsc/connection        — whether Search Console is actually linked
 *   • /api/projects/:id/site-crawl — inside the Site Audit card
 *
 * Each card is still a widget: the ✕ on its header removes it, and "Customise
 * dashboard" in the footer opens the panel that puts it back.
 */

import { useCallback, useEffect, useMemo, useState } from "react"
import { useTranslations } from "next-intl"
import { Link, useRouter } from "@/i18n/navigation"
import { hasPendingHandoff } from "@/lib/pendingDomain"
import { Plus } from "lucide-react"
import { api } from "@/lib/api"
import { Button } from "@/components/ui/button"
import {
  HiddenWidgets,
  WidgetProvider,
  useWidgetHidden,
  useWidgets,
  type WidgetDef,
} from "@/components/dashboard/widget"
import { cn } from "@/lib/utils"
import { DashboardGridSkeleton } from "@/components/dashboard/shell-skeleton"
import { ProjectSwitcher } from "@/components/dashboard/project-switcher"
import { SiteCrawlCard } from "@/components/dashboard/site-crawl-card"
import { KeywordSetupCard } from "@/components/dashboard/cards/keyword-setup-card"
import { StatStrip } from "@/components/dashboard/cards/stat-strip"
import { type GscState } from "@/components/dashboard/gsc"
import { ToolCard } from "@/components/dashboard/cards/tool-card"
import { MapsTrackerCard } from "@/components/dashboard/cards/maps-tracker-card"
import type { ScanHistoryItem } from "@/components/maps-tracker/types"
import { PositionTrackingCard, type Band, type TopKeyword } from "@/components/dashboard/cards/position-tracking-card"
import { TrafficCard, type TrafficPoint } from "@/components/dashboard/cards/traffic-card"
import { KeywordMovementCard } from "@/components/dashboard/cards/keyword-movement-card"
import { CreateProjectModal } from "@/components/dashboard/create-project-modal"
import { ProjectLimitModal } from "@/components/dashboard/project-limit-modal"
import { useProjectLimit } from "@/hooks/use-project-limit"
import { usePaidAccess } from "@/hooks/use-paid-access"
import { useAuth } from "@/lib/auth"

// ── Types ────────────────────────────────────────────────────────────────────

type ProjectSummary = { id: string; name: string; domain: string }

type Keyword = {
  id: string
  keyword: string
  /** Market + device this keyword is checked in — set per keyword, not per project. */
  location: string | null
  /** Set on sub-country keywords; `location` is a bare DataForSEO code then. */
  locationLabel?: string | null
  device: string | null
  position: number | null
  firstPosition?: number | null
  d1: number | null
  d7: number | null
  url: string | null
  monthlyTraffic: number | null
  searchVolume: number | null
  serpFeatures: Record<string, unknown> | null
  searchVolumeTrend: { year: number; month: number; searchVolume: number }[] | null
  /** When a rank check last completed. Distinguishes "checked, ranks past 100"
   *  from "never checked" — the two look identical on `position: null`. */
  checkedAt?: string | null
  /** How deep the latest check really read; a miss is "not in top N". */
  depthSearched?: number | null
  /** Most recent COMPLETED competitor analysis. Present → the Rank action opens
   *  that report instead of starting a fresh (paid) run. */
  latestAnalysisId?: string | null
}

type ProjectDetail = {
  id: string
  name: string
  domain: string
  domainAuthority: number | null
  domainBacklinks: number | null
  backlinksCheckedAt?: string | null
  lastScheduledCheck?: string | null
  keywords: Keyword[]
}

type Range = "24h" | "7d" | "30d" | "90d"

type OverviewResponse = {
  range: Range
  stats: {
    totalKeywords: number
    ranked: number
    avgPosition: number | null
    inTop3: number
    inTop10: number
    inTop30: number
    outside30: number
  }
  history: { t: string; avgPos: number }[]
}

/** `/api/projects/:id/overview` — the per-project time series and movement. */
type ProjectOverviewResponse = {
  history: TrafficPoint[]
  /**
   * Measured first-check vs last-check movement inside the range. Optional
   * because a backend that predates it simply omits the field; the card then
   * shows its "no comparable checks" state rather than four confident zeroes.
   */
  movement?: { improved: number; declined: number; added: number; lost: number; comparable: number }
}

// ── Helpers ──────────────────────────────────────────────────────────────────

/** Position → click-through rate, so visibility weights a #1 far above a #9. */
function ctr(pos: number | null): number {
  if (pos == null) return 0
  const curve = [0.317, 0.247, 0.187, 0.133, 0.095, 0.068, 0.049, 0.037, 0.029, 0.024]
  if (pos <= 10) return curve[Math.ceil(pos) - 1] ?? 0.024
  if (pos <= 20) return 0.012
  if (pos <= 50) return 0.005
  if (pos <= 100) return 0.002
  return 0
}

const round1 = (n: number) => Math.round(n * 10) / 10
/** Message KEYS, not text: a module constant cannot call the hook that resolves them. */
const RANGE_LABEL_KEY: Record<Range, string> = { "24h": "range24h", "7d": "range7d", "30d": "range30d", "90d": "range90d" }
// Width of each range in days — the domain the charts plot their time axis
// against, so a sample sits at the date it was taken. 24h is a fraction, which
// is fine: it's only ever multiplied by a day in milliseconds.
const RANGE_DAYS: Record<Range, number> = { "24h": 1, "7d": 7, "30d": 30, "90d": 90 }

/** Exclusive ranking bands, so the counts sum to the keywords tracked.
 *  `label` is a message key — only "Unranked" actually differs by language,
 *  but keeping all five in the catalogue beats four literals and one lookup. */
const BAND_DEFS = [
  { label: "bandTop3", lo: 1, hi: 3 },
  { label: "band4to10", lo: 4, hi: 10 },
  { label: "band11to20", lo: 11, hi: 20 },
  { label: "band21to100", lo: 21, hi: 100 },
]

/**
 * The catalogue the Hidden Widgets panel restores from — every widget id used
 * below has to appear here, or a hidden card would have no way back.
 *
 * Built from the messages rather than declared as a const, because the labels
 * are what the user reads in that panel: a French account hiding "Suivi de
 * position" should find it under that name, not under "Position Tracking".
 * The IDS are stable and never translated — they key localStorage.
 */
function useWidgetDefs(): WidgetDef[] {
  const t = useTranslations("dashOverview.page")
  const tt = useTranslations("dashOverview.tools")
  return useMemo(
    () => [
      { id: "position-tracking", label: t("widgetPositionTracking") },
      { id: "site-crawl", label: t("widgetSiteAudit") },
      { id: "traffic", label: t("widgetTraffic") },
      { id: "keyword-movement", label: t("widgetKeywordMovement") },
      { id: "tool-maps-tracker", label: tt("mapsTitle") },
      { id: "tool-keyword-magic", label: tt("magicTitle") },
      { id: "tool-competitor-spy", label: tt("spyTitle") },
      { id: "tool-youtube-tracker", label: tt("ytTitle") },
      { id: "tool-quick-serp", label: tt("serpTitle") },
    ],
    [t, tt],
  )
}

/**
 * The bottom of the dashboard: the Hidden Widgets panel, then the last-refresh
 * line.
 *
 * The panel is always rendered. It used to sit behind a "Customise dashboard"
 * toggle, which meant a card you'd removed with its ✕ had no visible way back
 * until you noticed the link — the panel is the answer to "where did it go?",
 * so it shouldn't need finding.
 */
function DashboardFooter({ refreshed }: { refreshed: string | null }) {
  const t = useTranslations("dashOverview.page")
  const { hidden, ready, showAll } = useWidgets()
  const count = ready ? hidden.length : 0

  return (
    <>
      <HiddenWidgets />
      {(refreshed || count > 0) && (
        <div className="flex flex-wrap items-center gap-2 pt-1 text-xs text-muted-foreground">
          {refreshed && <span>{t("lastRefresh", { when: refreshed })}</span>}
          {count > 0 && (
            <>
              {refreshed && <span aria-hidden>·</span>}
              {/* Duplicates the panel's own "Show all", on purpose: the panel
                  can be a scroll away once the dashboard is full, and this line
                  is where the eye lands last. */}
              <button
                type="button"
                onClick={showAll}
                className="font-semibold text-primary transition-opacity hover:opacity-80"
              >
                {t("showAllHidden", { count })}
              </button>
            </>
          )}
        </div>
      )}
    </>
  )
}

// ── Page ─────────────────────────────────────────────────────────────────────

/**
 * The two main columns, with the second one only there when it holds cards.
 *
 * Both narrow-column widgets are dismissable, and with both gone the grid kept
 * a 1fr track of nothing beside the wide one -- a third of the page reserved
 * for cards the reader had explicitly removed.
 *
 * Its own component because useWidgetHidden reads the WidgetProvider's context
 * and the page itself RENDERS that provider: a hook called up there would be
 * asking a context it is standing outside of.
 */
function MainColumns({ wide, narrow }: { wide: React.ReactNode; narrow: React.ReactNode }) {
  const narrowEmpty = useWidgetHidden("site-crawl") && useWidgetHidden("keyword-movement")
  return (
    <div
      className={cn(
        "grid items-start gap-4",
        narrowEmpty ? "lg:grid-cols-1" : "lg:grid-cols-[minmax(0,1.9fr)_minmax(0,1fr)]",
      )}
    >
      <div className="flex min-w-0 flex-col gap-4">{wide}</div>
      {/* Dropped entirely rather than left empty: a flex column with no
          children still contributes the grid's gap. */}
      {!narrowEmpty && <div className="flex min-w-0 flex-col gap-4">{narrow}</div>}
    </div>
  )
}

export default function SeoDashboardPage() {
  const t = useTranslations("dashOverview.page")
  const tTool = useTranslations("dashOverview.tools")
  const widgetDefs = useWidgetDefs()
  // Site crawl is paid; the free plan is the Google rank tracker only.
  const { user } = useAuth()
  const { paid } = usePaidAccess(user?.id)
  const router = useRouter()
  // Sign-up ends here, but the domain (and keyword) a visitor brought from the
  // marketing site is turned into their project by the projects page.
  useEffect(() => {
    if (hasPendingHandoff()) router.replace("/dashboard/projects")
  }, [router])
  const [projects, setProjects] = useState<ProjectSummary[]>([])
  const [projectId, setProjectId] = useState<string | null>(null)
  const [detail, setDetail] = useState<ProjectDetail | null>(null)
  const [overview, setOverview] = useState<OverviewResponse | null>(null)
  const [history, setHistory] = useState<TrafficPoint[]>([])
  // Measured movement from the backend. Null = the endpoint didn't report any,
  // which the card shows as "nothing comparable yet" rather than as four zeroes.
  const [movement, setMovement] = useState<ProjectOverviewResponse["movement"] | null>(null)
  const [range, setRange] = useState<Range>("30d")
  const [loadedProjects, setLoadedProjects] = useState(false)
  // null until the request settles — the setup card distinguishes "not
  // connected" from "we don't know yet" and shouldn't claim either early.
  const [gscConnected, setGscConnected] = useState<boolean | null>(null)
  // Bumped to re-run both GSC reads after the Traffic card connects an account.
  const [gscKey, setGscKey] = useState(0)
  const refreshGsc = useCallback(() => setGscKey((k) => k + 1), [])
  // The Search Console GRANT is account-wide, but the property is linked per
  // project — so "connected" alone said nothing about whether THIS project has
  // data behind it, and every project claimed to be set up off one connection.
  const [gscSite, setGscSite] = useState<{ siteUrl: string | null; projectDomain: string } | null>(null)
  // A failed list request must not read as "you have no projects" — the two
  // states look identical otherwise, and the API does fail (quota, network).
  const [projectsError, setProjectsError] = useState<string | null>(null)
  // Maps scans belong to the ACCOUNT, not to a project -- a business is a place,
  // not a website -- so this is fetched once rather than per selected project.
  //
  // The list row is enough: it carries each point's rank plus its row and
  // column, which is everything the band bar and the direction line need. The
  // coordinates only mattered while the card drew a map.
  const [mapScan, setMapScan] = useState<ScanHistoryItem | null>(null)
  const [rowsLoading, setRowsLoading] = useState(true)
  const [statsLoading, setStatsLoading] = useState(true)
  // Creating a project no longer means leaving this page for the Rank Tracker.
  // The modal opens here, and the new project becomes the one on screen.
  const [showCreate, setShowCreate] = useState(false)
  // …unless the plan is already full. The Rank Tracker has always checked this
  // before opening the form; the Overview didn't, so its three entry points
  // walked a free user through naming a domain only to answer with the server's
  // 402 in a red box. Same check here, same upgrade popup.
  const [showLimit, setShowLimit] = useState(false)
  const { limit: projectLimit, atLimit } = useProjectLimit()
  // ProjectSwitcher fetches its own list, so it needs telling that the list
  // changed underneath it.
  const [switcherKey, setSwitcherKey] = useState(0)

  // Every "Create SEO Project" affordance on this page routes through here, so
  // the header button, the empty state and the switcher's "New project" item
  // can't drift apart on which one checks the cap.
  const startCreate = useCallback(() => {
    if (atLimit(projects.length)) setShowLimit(true)
    else setShowCreate(true)
  }, [atLimit, projects.length])

  // Project list — fetched once; the switcher only changes which id we scope to.
  useEffect(() => {
    let cancelled = false
    api.get<ProjectSummary[]>("/api/projects")
      .then((list) => { if (!cancelled) { setProjects(list ?? []); setProjectsError(null) } })
      .catch((e: unknown) => {
        if (cancelled) return
        setProjects([])
        setProjectsError(e instanceof Error ? e.message : "Couldn't load your projects.")
      })
      .finally(() => { if (!cancelled) setLoadedProjects(true) })
    return () => { cancelled = true }
  }, [])

  // Whether Search Console is linked. Account-wide, so it's fetched once rather
  // than per project. A failure leaves it null: unknown, not disconnected.
  useEffect(() => {
    let cancelled = false
    api.get<{ connected: boolean }>("/api/gsc/connection")
      .then((r) => { if (!cancelled) setGscConnected(!!r?.connected) })
      .catch(() => undefined)
    return () => { cancelled = true }
  }, [gscKey])

  // Which Search Console property this project is pointed at, if any. Scoped to
  // the project, so switching projects re-asks rather than carrying the last
  // one's answer over.
  useEffect(() => {
    if (!projectId) { setGscSite(null); return }
    let cancelled = false
    setGscSite(null)
    api.get<{ siteUrl: string | null; projectDomain: string }>(`/api/gsc/projects/${projectId}/site`)
      .then((r) => { if (!cancelled && r) setGscSite(r) })
      .catch(() => undefined)
    return () => { cancelled = true }
  }, [projectId, gscKey])

  useEffect(() => {
    if (projectId === null && projects.length > 0) setProjectId(projects[0]!.id)
  }, [projects, projectId])

  const loadDetail = useCallback(async (id: string) => {
    try { return await api.get<ProjectDetail>(`/api/projects/${id}`) } catch { return null }
  }, [])

  // Keywords + domain metrics for the selected project.
  useEffect(() => {
    if (!projectId) return
    let cancelled = false
    setRowsLoading(true)
    void loadDetail(projectId).then((d) => {
      if (cancelled) return
      setDetail(d)
      setRowsLoading(false)
    })
    return () => { cancelled = true }
  }, [projectId, loadDetail])

  // No keywords yet. The setup card below owns the explanation (and the
  // analysis run); this page just keeps refetching so the moment keywords land
  // the dashboard fills in without a manual reload.
  const noKeywords = !!detail && detail.keywords.length === 0
  useEffect(() => {
    if (!noKeywords || !projectId) return
    const t = setInterval(() => { void loadDetail(projectId).then((d) => d && setDetail(d)) }, 5000)
    // Five minutes: an AI analysis plus its first rank checks routinely outlasts
    // the old 60s window, which stranded the page on stale zeroes.
    const stop = setTimeout(() => clearInterval(t), 5 * 60_000)
    return () => { clearInterval(t); clearTimeout(stop) }
  }, [noKeywords, projectId, loadDetail])

  // Bumped to force a refetch of everything on demand — after "Run a check"
  // queues a job, say — without duplicating the fetch logic.
  const [refreshTick, setRefreshTick] = useState(0)
  const refresh = useCallback(() => {
    setRefreshTick((n) => n + 1)
    if (projectId) void loadDetail(projectId).then((d) => d && setDetail(d))
  }, [projectId, loadDetail])

  // The newest grid scan carrying a real reading, for the Maps card. One call.
  //
  // A scan still running, or one that failed every point, has nothing to put on
  // a card -- falling back to the promo there is right, because there genuinely
  // is nothing to show yet.
  //
  // Failure is silent and leaves mapScan null, which also falls back to the
  // promo. A dashboard must not raise an error about a tool the account may
  // never have touched.
  useEffect(() => {
    let cancelled = false
    void api
      .get<{ scans: ScanHistoryItem[] }>("/api/maps-tracker/scans")
      .then(({ scans }) => {
        if (!cancelled) setMapScan(scans.find((sc) => sc.keywords.some((k) => k.solv != null)) ?? null)
      })
      .catch(() => { if (!cancelled) setMapScan(null) })
    return () => { cancelled = true }
  }, [refreshTick])

  // Coverage stats + the two time series, re-fetched whenever the range changes.
  useEffect(() => {
    if (!projectId) return
    let cancelled = false
    setStatsLoading(true)
    const scope = `projectId=${encodeURIComponent(projectId)}`
    void Promise.all([
      api.get<OverviewResponse>(`/api/overview?range=${range}&${scope}`).catch(() => null),
      api.get<ProjectOverviewResponse>(`/api/projects/${projectId}/overview?range=${range}`).catch(() => null),
    ]).then(([ov, proj]) => {
      if (cancelled) return
      setOverview(ov)
      setHistory(proj?.history ?? [])
      setMovement(proj?.movement ?? null)
      setStatsLoading(false)
    })
    return () => { cancelled = true }
  }, [projectId, range, refreshTick])

  // ── Derived metrics ───────────────────────────────────────────────────────
  const m = useMemo(() => {
    const kws = detail?.keywords ?? []
    const ranked = kws.filter((k) => k.position != null)
    const positions = ranked.map((k) => k.position as number)
    const totalVol = kws.reduce((s, k) => s + (k.searchVolume ?? 0), 0)

    const visNow = ranked.reduce((s, k) => s + ctr(k.position) * (k.searchVolume ?? 0), 0)
    // Unrounded on purpose — the card decides how to show it. Rounding to one
    // decimal here turned a real 0.0013% into a flat "0%", which sat next to an
    // average position of 2.5 and read as a broken number rather than a tiny one.
    const visibility = totalVol > 0 ? (visNow / totalVol) * 100 : 0

    // Where each keyword stood 7 days ago, reconstructed from its delta — the
    // basis for every "new"/"lost" figure below. A keyword whose reconstructed
    // position lands past 100 was outside the results then, which is how a band
    // can gain a keyword that has no earlier ranking at all.
    const prevPos = (k: Keyword): number | null =>
      k.position == null ? null : k.d7 != null ? (k.position as number) + k.d7 : (k.position as number)

    const inBand = (p: number | null, lo: number, hi: number) => p != null && p >= lo && p <= hi
    const movement = (lo: number, hi: number) => {
      const nowIds = new Set(kws.filter((k) => inBand(k.position, lo, hi)).map((k) => k.id))
      const beforeIds = new Set(kws.filter((k) => inBand(prevPos(k), lo, hi)).map((k) => k.id))
      let added = 0, lost = 0
      for (const id of nowIds) if (!beforeIds.has(id)) added++
      for (const id of beforeIds) if (!nowIds.has(id)) lost++
      return { count: nowIds.size, added, lost }
    }

    const share = (n: number) => (kws.length ? Math.round((n / kws.length) * 100) : 0)
    const bands: Band[] = BAND_DEFS.map((d) => {
      const mv = movement(d.lo, d.hi)
      return { label: d.label, count: mv.count, added: mv.added, lost: mv.lost, share: share(mv.count) }
    })
    // The remainder. Nothing "enters" or "leaves" it in the band sense — it's
    // everything the other four rows didn't claim — so its movement cells stay
    // blank rather than printing a zero that means something different.
    const unranked = kws.length - ranked.length
    bands.push({ label: "bandUnranked", count: unranked, added: null, lost: null, share: share(unranked), highlight: unranked > 0 })

    const kwVis = (k: Keyword) => (totalVol > 0 ? round1((ctr(k.position) * (k.searchVolume ?? 0) / totalVol) * 100) : 0)
    const toTop = (k: Keyword): TopKeyword => ({
      id: k.id,
      keyword: k.keyword,
      position: k.position,
      delta: k.d7,
      visibility: kwVis(k),
      volume: k.searchVolume,
      checked: !!k.checkedAt,
      depth: k.depthSearched ?? null,
      latestAnalysisId: k.latestAnalysisId ?? null,
      // Same gate the keywords page applies to its "Rank #100+ → #1" button: a
      // keyword still being checked has no rank yet, so offering to take it "to
      // #1" would be promising against a number we haven't measured.
      canRank: k.position != null ? k.position > 1 : !!k.checkedAt,
    })
    // EVERY tracked keyword, not a top-N slice: Position Tracking splits these
    // into Winners/Losers tabs and shows a count on each, so a cap here would
    // make those counts lie. The list scrolls instead.
    //
    // Ranked first by the visibility each contributes, then the unranked by
    // search volume. Unranked used to be dropped entirely, so a project whose
    // keywords all sit past #100 showed "no ranked keywords yet" and hid every
    // keyword it was tracking.
    const topKeywords: TopKeyword[] = [
      ...ranked.sort((a, b) => kwVis(b) - kwVis(a) || (a.position ?? 999) - (b.position ?? 999)),
      ...kws.filter((k) => k.position == null).sort((a, b) => (b.searchVolume ?? 0) - (a.searchVolume ?? 0)),
    ].map(toTop)

    // The SERP these positions actually came from. Location and device are per
    // keyword, so the card reports the dominant pair rather than asserting a
    // hardcoded market — and flags when the project spans several.
    const tally = (vals: (string | null)[], fallback: string) => {
      const counts = new Map<string, number>()
      for (const v of vals) if (v) counts.set(v, (counts.get(v) ?? 0) + 1)
      const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1])
      return {
        top: sorted[0]?.[0] ?? fallback,
        distinct: sorted.length,
        // Every distinct value, busiest first — the scope line names them all
        // rather than reporting a count nobody can expand.
        all: sorted.length ? sorted.map(([code]) => code) : [fallback],
      }
    }
    // Tally on a DISPLAY name, not the raw market key: below country level
    // `location` is a DataForSEO code ("1026201") and the scope pill would name
    // the market as that. The city segment alone is enough here — the full
    // "Austin,Texas,United States" is shown on the keyword itself.
    const loc = tally(
      kws.map((k) => (k.locationLabel ? k.locationLabel.split(",")[0] : k.location)),
      "us",
    )
    const dev = tally(kws.map((k) => k.device), "desktop")
    // How many markets are actually in play, not just whether it's >1: the scope
    // line says "+2 more" rather than silently naming the dominant one, which
    // read as a claim that every keyword was checked there.
    const locationCount = Math.max(1, loc.distinct)
    const deviceCount = Math.max(1, dev.distinct)

    return {
      scope: {
        location: loc.top,
        device: dev.top,
        mixed: loc.distinct > 1 || dev.distinct > 1,
        locationCount,
        deviceCount,
        locations: loc.all,
        devices: dev.all,
      },
      tracked: kws.length,
      ranked: ranked.length,
      estTraffic: kws.reduce((s, k) => s + (k.monthlyTraffic ?? 0), 0),
      avgPos: positions.length ? round1(positions.reduce((a, b) => a + b, 0) / positions.length) : null,
      visibility,
      bands,
      topKeywords,
      // Movement is NOT derived here any more — it comes measured from the
      // overview endpoint. Reconstructing it from each keyword's 7-day delta
      // could never see a keyword entering or leaving the top 100, because the
      // delta is null whenever either end was unranked: New and Lost could only
      // ever be 0. The band table above still uses the reconstruction, which is
      // sound there — it only compares ranked positions against each other.
    }
  }, [detail])

  const pagesNow = history.length ? history[history.length - 1]!.pages : 0
  const domain = detail?.domain ?? projects.find((p) => p.id === projectId)?.domain ?? ""
  // Account grant + this project's property, as one value. The two are fetched
  // separately because they answer different questions, but every consumer needs
  // both to say anything true about Search Console for THIS project.
  const gscState: GscState = {
    connected: gscConnected,
    siteUrl: gscSite?.siteUrl ?? null,
    projectDomain: gscSite?.projectDomain ?? domain ?? null,
  }
  const noProjects = loadedProjects && projects.length === 0 && !projectsError
  const refreshed = detail?.lastScheduledCheck
    ? new Date(detail.lastScheduledCheck).toLocaleString(undefined, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })
    : null

  return (
    <WidgetProvider defs={widgetDefs}>
      <div className="flex flex-col gap-4 px-6 pb-10 pt-5">
        {/* ── Header ──
            No breadcrumb here: the shell's top bar already carries one, and two
            stacked trails read as a mistake. The switcher supplies its own
            chevron AND its own open-in-new-tab link, so the heading adds
            neither — it only names the page. */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
          <h1 className="flex min-w-0 max-w-full flex-wrap items-center gap-x-2 text-[22px] sm:text-[26px] font-bold leading-tight tracking-[-0.02em]">
            <span className="shrink-0">{t("title")}{domain ? ":" : ""}</span>
            <ProjectSwitcher
              value={projectId}
              onSelect={setProjectId}
              onNewProject={startCreate}
              refreshKey={switcherKey}
            />
          </h1>

          <div className="ml-auto flex flex-wrap items-center gap-2.5">
            <div className="inline-flex gap-0.5 rounded-[9px] bg-muted p-[3px]">
              {(["24h", "7d", "30d", "90d"] as const).map((r) => (
                <button
                  key={r}
                  onClick={() => setRange(r)}
                  className={
                    "rounded-[7px] px-2.5 py-[5px] text-[13px] transition-colors " +
                    (r === range
                      ? "bg-primary font-semibold text-primary-foreground"
                      : "font-medium text-muted-foreground hover:bg-border/60 hover:text-foreground")
                  }
                >
                  {r}
                </button>
              ))}
            </div>
            <Button
              className="h-[38px] gap-1.5 rounded-[9px] text-sm font-semibold"
              onClick={startCreate}
            >
              <Plus className="size-4" /> {t("createProject")}
            </Button>
          </div>
        </div>

        {projectsError && loadedProjects && projects.length === 0 ? (
          <div className="grid place-items-center rounded-lg border border-destructive/30 bg-destructive/5 py-16 text-center">
            <div className="max-w-md px-4">
              <h2 className="text-base font-bold">{t("loadFailed")}</h2>
              <p className="mt-1.5 text-sm text-muted-foreground">{projectsError}</p>
              <Button size="sm" variant="outline" className="mt-4" onClick={() => window.location.reload()}>{t("tryAgain")}</Button>
            </div>
          </div>
        ) : noProjects ? (
          <div className="grid place-items-center rounded-lg border border-dashed py-20 text-center">
            <div className="max-w-sm">
              <h2 className="text-base font-bold">{t("addFirstTitle")}</h2>
              <p className="mt-1.5 text-sm text-muted-foreground">{t("addFirstBody")}</p>
              <Button size="sm" className="mt-4" onClick={startCreate}>{t("createProject")}</Button>
            </div>
          </div>
        ) : !projectId ? (
          // The SAME placeholder grid the shell draws, so the hand-off from
          // "session loading" to "projects loading" is invisible. Two different
          // shapes here made one refresh look like two separate loads.
          <DashboardGridSkeleton />
        ) : (
          <>
            {/* Reports the REAL analysis run rather than asserting one exists —
                the old banner promised "this page fills in on its own" while
                nothing was actually running. */}
            {/* No autoStart: the analysis costs an AI credit and now announces
                itself in a dialog, so it asks before spending one rather than
                firing on page load and reporting it afterwards. */}
            {noKeywords && (
              <KeywordSetupCard projectId={projectId} domain={domain} />
            )}

            {/* ── The five headline figures ── */}
            <StatStrip
              loading={rowsLoading}
              da={detail?.domainAuthority ?? null}
              backlinks={detail?.domainBacklinks ?? null}
              tracked={m.tracked}
              organicKeywords={m.ranked}
              estTraffic={m.estTraffic}
            />

            {/* ── The tools worth interrupting for ──

                These lived at the foot of the wide column, below Position
                Tracking's keyword table, which on a project with a full table
                put them most of a scroll down the page — far enough that the
                dashboard's own tools were the last thing anyone reached.

                Full width, directly under the headline figures. The numbers
                still land first, which is the rule; going full width also makes
                each card wider, so the same six occupy LESS vertical space here
                than they did stacked in a 65% column.

                The Google rank tracker is deliberately not among them. It is
                the tool whose numbers fill this entire page — the table below
                is its output — so a card offering to introduce it talks past
                the reader. The Maps tracker goes here instead: same idea, on a
                surface this project genuinely has not been pointed at yet.

                Each is its own widget with its own ✕, so someone who never
                wants the AI prompt nudge can drop just that one and keep the
                rest. "Your tools" at the foot of the page is the full list;
                these six are the ones worth interrupting for. */}
            {/* Flex-wrap, not a grid with a fixed column count.

                A grid reserves its cells whether or not anything is in them, so
                the moment the number of cards stopped dividing by three -- one
                dismissed with its x, one removed from the code -- the last row
                kept two empty thirds of the page beside a single card. Every
                card here is dismissable, so that is not an edge case, it is the
                normal state after a week of use.

                With flex-wrap the cards on the final row grow to share whatever
                is left, so the block ends flush at any count: five wraps 3 + 2
                at half each, four wraps 3 + 1 full width, and dismissing one
                reflows the rest instead of leaving a hole where it was. */}
            <div className="flex flex-wrap gap-4">
              {/* The promo stands down once the real card is on the page: an
                  offer to "set up" a tool whose results are already above it
                  reads as the dashboard not knowing what the account has. */}
              {!mapScan && (
              <ToolCard
                id="tool-maps-tracker"
                title={tTool("mapsTitle")}
                description={tTool("mapsDesc")}
                href="/dashboard/google-maps-tracker"
                hint={tTool("mapsHint")}
                points={[
                  tTool("mapsP1"),
                  tTool("mapsP2"),
                  tTool("mapsP3"),
                ]}
              />
              )}
              <ToolCard
                id="tool-keyword-magic"
                title={tTool("magicTitle")}
                description={tTool("magicDesc")}
                href="/dashboard/keyword-magic"
                hint={tTool("magicHint")}
                points={[
                  tTool("magicP1"),
                  tTool("magicP2"),
                  tTool("magicP3"),
                ]}
                // Nothing to set up: it answers a query the moment you type
                // one, so "Set up" would be a promise of work that is not
                // there.
                cta={tTool("open")}
              />
              {/* The AI Prompt Tracker promo lived here. It has its own group in
                  the sidebar now -- four assistants plus the cross-assistant
                  view -- so a card on the Overview offering to introduce it was
                  the third place on one screen pointing at the same tool. */}
              <ToolCard
                id="tool-competitor-spy"
                title={tTool("spyTitle")}
                description={tTool("spyDesc")}
                href={`/dashboard/project/${projectId}/competitor-spy`}
                hint={tTool("spyHint")}
                points={[
                  tTool("spyP1"),
                  tTool("spyP2"),
                  tTool("spyP3"),
                ]}
                cta={tTool("open")}
              />
              <ToolCard
                id="tool-youtube-tracker"
                title={tTool("ytTitle")}
                description={tTool("ytDesc")}
                href="/dashboard/youtube"
                hint={tTool("ytHint")}
                points={[
                  tTool("ytP1"),
                  tTool("ytP2"),
                  tTool("ytP3"),
                ]}
              />
              <ToolCard
                id="tool-quick-serp"
                title={tTool("serpTitle")}
                description={tTool("serpDesc")}
                href="/dashboard/serp-checker"
                hint={tTool("serpHint")}
                points={[
                  tTool("serpP1"),
                  tTool("serpP2"),
                  tTool("serpP3"),
                ]}
                cta={tTool("open")}
              />
            </div>

            {/*
              ── The four main cards, in two independently-flowing columns ──

              These were two separate grid ROWS (Position Tracking | Site Audit,
              then Traffic Analytics | Keyword Movement). A row is only as short
              as its tallest card, so Position Tracking — with its keyword table
              and pagination — set a height the Site Audit card came nowhere near,
              and the second row couldn't start until that row ended. The result
              was hundreds of pixels of blank page under the audit before Keyword
              Movement appeared.

              One grid, two columns, each stacking its own cards: the wide column
              runs Position Tracking → Traffic Analytics, the narrow one runs
              Site Audit → Keyword Movement directly under it. The two sides no
              longer line up card-for-card, which is the point — nothing waits on
              a neighbour it has no relationship to.
            */}
            <MainColumns
              wide={
                <>
                {/* Wide column, not narrow: the grid and the keyword table sit
                    side by side, and at the narrow column's width they stack into
                    a very tall card. Rendered only once a scan has a reading --
                    until then the set-up promo below is what speaks for this tool,
                    and two cards about one untouched tool is one too many. */}
                {mapScan && <MapsTrackerCard scan={mapScan} />}
                <PositionTrackingCard
                  projectId={projectId}
                  loading={rowsLoading || statsLoading}
                  visibility={m.visibility}
                  avgPos={m.avgPos}
                  history={overview?.history ?? []}
                  bands={m.bands}
                  tracked={m.tracked}
                  ranked={m.ranked}
                  rangeLabel={t(RANGE_LABEL_KEY[range])}
                  rangeDays={RANGE_DAYS[range]}
                  // `history` (traffic) carries EVERY check day; overview.history
                  // only the days something ranked. The gap between the two is
                  // what the empty state needs to explain itself.
                  checkDays={history.length}
                  scope={m.scope}
                  keywords={m.topKeywords}
                />
                </>
              }
              narrow={
                <>
                {paid && <SiteCrawlCard projectId={projectId} />}
                <KeywordMovementCard
                  projectId={projectId}
                  loading={statsLoading || rowsLoading}
                  // Straight from the backend's first-vs-last comparison. Falling
                  // back to zeroes-with-zero-comparable makes the card say "no
                  // basis to compare" rather than "nothing moved".
                  movements={movement ?? { improved: 0, declined: 0, added: 0, lost: 0, comparable: 0 }}
                  tracked={m.tracked}
                  rangeLabel={t(RANGE_LABEL_KEY[range])}
                />
                </>
              }
            />

            {/* Full width, below both columns. A time series is the one thing on
                this page that gets genuinely better with horizontal room: in the
                narrow column, 30 days of daily samples were compressed into a
                few hundred pixels and individual days were unreadable. It also
                has no partner card to sit beside, so pinning it to one column
                left the other half of the row blank. */}
            <TrafficCard
              projectId={projectId}
              loading={statsLoading}
              history={history}
              estTraffic={m.estTraffic}
              pages={pagesNow}
              domain={domain}
              rangeLabel={t(RANGE_LABEL_KEY[range])}
              rangeDays={RANGE_DAYS[range]}
              gsc={gscState}
              /* The card can connect Google itself now, so it has to be able to
                 tell the page the answer changed — otherwise it keeps rendering
                 the invitation the user just accepted. */
              onGscChanged={refreshGsc}
            />

            <DashboardFooter refreshed={refreshed} />
          </>
        )}

        {/* The modal navigates into the new project's Rank Tracker on success;
            this only keeps local state consistent for the moment before it does. */}
        {showCreate && (
          <CreateProjectModal<ProjectSummary>
            onClose={() => setShowCreate(false)}
            onCreated={(p) => {
              setProjects((prev) => [p, ...prev])
              setProjectId(p.id)
              setSwitcherKey((k) => k + 1)
              setShowCreate(false)
            }}
            // The server owns the cap, so it can still refuse after the client
            // let the click through (usage hadn't resolved, or another tab
            // created a project first). Close the form — the 402 already fired
            // `billing:quota`, so the global QuotaUpsellModal is coming up with
            // the project-limit copy and shouldn't land on top of a half-filled
            // form showing the same message in red.
            onPlanLimit={() => setShowCreate(false)}
          />
        )}

        {showLimit && (
          <ProjectLimitModal
            limit={projectLimit}
            used={projects.length}
            onClose={() => setShowLimit(false)}
          />
        )}
      </div>
    </WidgetProvider>
  )
}
