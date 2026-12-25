"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { Plus } from "lucide-react"
import { useRouter } from "@/i18n/navigation"
import { api, isPaidPlanRefusal } from "@/lib/api"
import { Icon } from "@/components/dashboard/icons"
import { ToolContext } from "@/components/dashboard/tool-context"
import { ScanHistory } from "@/components/maps-tracker/scan-history"
import type { ScanHistoryItem } from "@/components/maps-tracker/types"
import { demoMapsScanSummary } from "@/lib/demo/maps-tracker"

const NEW_SCAN = "/dashboard/google-maps-tracker/new"
// Only while something is still running — a settled list doesn't change on its
// own, and this page is somewhere people leave open.
const POLL_MS = 5000
/** Scans asked for at a time; the next page loads as the end of the list nears. */
const PAGE = 30

type Totals = { scans: number; reports: number }
type ListAnswer = { scans: ScanHistoryItem[]; nextCursor?: string; total?: Totals | null }

const listUrl = (query: string, cursor?: string) =>
  `/api/maps-tracker/scans?${new URLSearchParams({ limit: String(PAGE), ...(query && { q: query }), ...(cursor && { cursor }) })}`

function isTerminal(status: string): boolean {
  return status === "COMPLETED" || status === "PARTIAL" || status === "FAILED" || status === "CANCELLED"
}

/**
 * Every scan this account has run, newest first, a page at a time as the list
 * is scrolled. The search asks the server, so it finds scans not loaded yet.
 *
 * One row per keyword rather than per scan: a three-keyword scan produces three
 * separate readings, each with its own heatmap and its own top-3 number, and
 * they're read one at a time. That also lines up with the report URL, which is
 * already per keyword.
 *
 * The demo scan is pinned first for everyone, so an account that has never
 * scanned sees the empty state with an example report under it rather than
 * being sent straight to the builder. The demo is display-only: the counts
 * and polling read the account's own scans.
 */
export default function GoogleMapsTrackerPage() {
  const router = useRouter()
  const [history, setHistory] = useState<ScanHistoryItem[] | null>(null)
  const [nextCursor, setNextCursor] = useState<string | null>(null)
  const [total, setTotal] = useState<Totals | null>(null)
  const [failed, setFailed] = useState(false)
  const [q, setQ] = useState("")
  // `q` once typing pauses: what the list is asked for.
  const [query, setQuery] = useState("")
  // The search the list on screen answers; null before the first answer.
  const [answered, setAnswered] = useState<string | null>(null)
  const [loadingMore, setLoadingMore] = useState(false)
  const [moreFailed, setMoreFailed] = useState(false)
  // Moves on with each new search, so a late answer to the one before is dropped.
  const generation = useRef(0)
  const sentinel = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const t = setTimeout(() => setQuery(q.trim()), 300)
    return () => clearTimeout(t)
  }, [q])

  // The first page: afresh for a new search, or, while a scan runs, in place
  // of the loaded scans it holds (a running scan is a new one, so it's there).
  const loadFirst = useCallback(
    async (fresh: boolean) => {
      const gen = fresh ? ++generation.current : generation.current
      try {
        const page = await api.get<ListAnswer>(listUrl(query))
        if (gen !== generation.current) return
        const ids = new Set(page.scans.map((s) => s.id))
        setHistory((prev) => (fresh || !prev ? page.scans : [...page.scans, ...prev.filter((s) => !ids.has(s.id))]))
        if (fresh) {
          setNextCursor(page.nextCursor ?? null)
          setMoreFailed(false)
          setAnswered(query)
        }
        setTotal(page.total ?? null)
        setFailed(false)
      } catch (err) {
        if (gen !== generation.current) return
        // A free account is refused the list: it has no scans of its own, so it
        // gets the empty state with the demo, not an error.
        if (isPaidPlanRefusal(err)) {
          setHistory([])
          setNextCursor(null)
          setAnswered(query)
          return
        }
        // An API error is not "you have no scans": `history` stays as it was.
        setFailed(true)
      }
    },
    [query],
  )

  useEffect(() => {
    void loadFirst(true)
  }, [loadFirst])

  // The page after the last one loaded, for the search the list answers.
  const loadMore = useCallback(async () => {
    if (!nextCursor || loadingMore || answered == null) return
    const gen = generation.current
    setLoadingMore(true)
    try {
      const page = await api.get<ListAnswer>(listUrl(answered, nextCursor))
      if (gen !== generation.current) return
      setHistory((prev) => {
        const ids = new Set((prev ?? []).map((s) => s.id))
        return [...(prev ?? []), ...page.scans.filter((s) => !ids.has(s.id))]
      })
      setNextCursor(page.nextCursor ?? null)
    } catch {
      // Not tried again on its own: the end of the list would ask again at once, and again.
      if (gen === generation.current) setMoreFailed(true)
    } finally {
      setLoadingMore(false)
    }
  }, [nextCursor, loadingMore, answered])

  // The next page once the end of the list is near. A new observer after each
  // page fires at once if the end is still in view, so a tall screen fills up.
  useEffect(() => {
    const el = sentinel.current
    if (!el || !nextCursor || moreFailed) return
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) void loadMore()
    }, { rootMargin: "600px 0px" })
    io.observe(el)
    return () => io.disconnect()
  }, [nextCursor, moreFailed, loadMore])

  // Keep the list honest while a scan is in flight, and stop as soon as
  // everything has settled.
  // ponytail: only the first page is read again; a scan still running further
  // down shows its state as of when it loaded, until a reload.
  const hasRunning = history != null && history.slice(0, PAGE).some((s) => !isTerminal(s.status))
  useEffect(() => {
    if (!hasRunning) return
    const t = setInterval(() => void loadFirst(false), POLL_MS)
    return () => clearInterval(t)
  }, [hasRunning, loadFirst])

  const scans = history ?? []
  // Reports, not scans: a run of three keywords is three readings, and that is
  // the number worth stating. The server counts the whole list; without its
  // count, what's loaded.
  const counts = total ?? { scans: scans.length, reports: scans.reduce((n, s) => n + s.keywords.length, 0) }
  const searching = answered !== q.trim()
  // The demo first, then the cards the search matches: a match on the business
  // or its address keeps all of that scan's keywords. The server finds the
  // scans; this keeps their matching keywords, and follows typing at once.
  const shown = useMemo(() => {
    const all = [demoMapsScanSummary(), ...scans]
    const needle = q.trim().toLowerCase()
    if (!needle) return all
    const has = (text: string) => text.toLowerCase().includes(needle)
    return all
      .map((s) => (has(s.location.name) || has(s.location.address) ? s : { ...s, keywords: s.keywords.filter((k) => has(k.keyword)) }))
      .filter((s) => s.keywords.length > 0)
  }, [scans, q])

  if (history == null && !failed) {
    return (
      <div className="page" style={{ color: "var(--text-mute)", fontSize: 13, padding: 60, textAlign: "center" }}>
        Loading…
      </div>
    )
  }

  return (
    <div className="page mt-page">
      <div className="page-h">
        <div>
          <h1>Google Maps Rank Tracker</h1>
          <div className="sub">
            Every grid scan you&apos;ve run. Open one to see where you ranked, block by block.
          </div>
        </div>
        <button type="button" className="btn primary" onClick={() => router.push(NEW_SCAN)}>
          <Plus size={14} /> New scan
        </button>
      </div>

      <ToolContext id="maps-tracker" />

      {failed && (
        <div
          className="tiny"
          style={{
            margin: "16px 0", padding: "10px 12px", borderRadius: "var(--r-md)",
            background: "var(--neg-soft)", color: "var(--neg)",
          }}
          role="alert"
        >
          Couldn&apos;t load your scans. Refresh to try again.
        </div>
      )}

      <div style={{ marginTop: 18 }}>
        <div className="row" style={{ justifyContent: "space-between", gap: 12, flexWrap: "wrap", marginBottom: 12 }}>
          <div style={{ fontSize: 13.5, fontWeight: 600 }}>
            {counts.reports} {counts.reports === 1 ? "report" : "reports"}
            {counts.scans > 0 && (
              <span className="tiny muted" style={{ fontWeight: 400 }}>
                {" "}from {counts.scans} {counts.scans === 1 ? "scan" : "scans"}
                {answered ? <> matching &ldquo;{answered}&rdquo;</> : null}
              </span>
            )}
          </div>
          {(scans.length > 0 || q || answered) && (
            <input
              type="search"
              className="input"
              style={{ width: 280, maxWidth: "100%" }}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search keyword or business"
              aria-label="Search reports by keyword or business"
            />
          )}
        </div>

        {failed && history == null ? (
          // The fetch never landed. Saying "nothing scanned yet" here would be
          // a guess dressed up as a fact.
          <div className="card" style={{ padding: 32, textAlign: "center" }}>
            <div className="tiny muted">Your scans couldn&apos;t be loaded just now.</div>
          </div>
        ) : (
          <>
          {scans.length === 0 && !failed && answered === "" && (
          <div
            className="card"
            style={{
              border: "1px dashed var(--border-strong)", background: "transparent",
              textAlign: "center", padding: 40, marginBottom: 16,
            }}
          >
            <div className="eyebrow"><span className="spark"><Icon.spark /></span> Nothing scanned yet</div>
            <div className="b" style={{ margin: "8px 0 14px" }}>
              Pick a business and a keyword, and we&apos;ll search from every point on a grid around it.
            </div>
            <button type="button" className="btn primary" onClick={() => router.push(NEW_SCAN)}>
              <Plus size={14} /> New scan
            </button>
          </div>
          )}
          <ScanHistory
            scans={shown}
            emptyLabel={searching ? "Searching…" : `No reports match “${q.trim()}”.`}
            // Straight to the report — the page a scan is read on — rather than
            // through the old scan url, which only forwards there now.
            onOpen={(scanId, keywordId) => router.push(`/reports/maps-tracker/${scanId}/${keywordId}`)}
          />
          <div ref={sentinel} />
          {loadingMore && (
            <div className="tiny muted" style={{ textAlign: "center", padding: 16 }}>Loading more…</div>
          )}
          {moreFailed && (
            <div className="tiny muted" style={{ textAlign: "center", padding: 16 }}>
              Couldn&apos;t load more scans.{" "}
              <button type="button" className="btn sm" onClick={() => setMoreFailed(false)}>Try again</button>
            </div>
          )}
          </>
        )}
      </div>
    </div>
  )
}
