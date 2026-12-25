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

function isTerminal(status: string): boolean {
  return status === "COMPLETED" || status === "PARTIAL" || status === "FAILED" || status === "CANCELLED"
}

/**
 * Every scan this account has run, newest first.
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
  const [failed, setFailed] = useState(false)
  const [q, setQ] = useState("")
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null)

  const load = useCallback(async () => {
    try {
      const { scans } = await api.get<{ scans: ScanHistoryItem[] }>("/api/maps-tracker/scans")
      setHistory(scans)
      setFailed(false)
      return scans
    } catch (err) {
      // A free account is refused the list: it has no scans of its own, so it
      // gets the empty state with the demo, not an error.
      if (isPaidPlanRefusal(err)) {
        setHistory([])
        return []
      }
      // An API error is not "you have no scans" — leaving `history` null keeps
      // the first-run redirect below from firing on a failed request.
      setFailed(true)
      return null
    }
  }, [])

  useEffect(() => {
    void load()
    return () => {
      if (pollRef.current) clearInterval(pollRef.current)
    }
  }, [load])

  // Keep the list honest while a scan is in flight, and stop as soon as
  // everything has settled.
  const hasRunning = history != null && history.some((s) => !isTerminal(s.status))
  useEffect(() => {
    if (!hasRunning) {
      if (pollRef.current) {
        clearInterval(pollRef.current)
        pollRef.current = null
      }
      return
    }
    if (pollRef.current) return
    pollRef.current = setInterval(() => void load(), POLL_MS)
  }, [hasRunning, load])

  const scans = history ?? []
  // Reports, not scans: a run of three keywords is three readings, and that is
  // the number worth stating.
  const reportCount = useMemo(
    () => scans.reduce((n, s) => n + s.keywords.length, 0),
    [scans],
  )
  // The demo first, then the cards a search matches: a match on the business
  // or its address keeps all of that scan's keywords.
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
            {reportCount} {reportCount === 1 ? "report" : "reports"}
            {scans.length > 0 && (
              <span className="tiny muted" style={{ fontWeight: 400 }}>
                {" "}from {scans.length} {scans.length === 1 ? "scan" : "scans"}
              </span>
            )}
          </div>
          {scans.length > 0 && (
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
          {scans.length === 0 && !failed && (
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
            emptyLabel={`No reports match “${q.trim()}”.`}
            // Straight to the report — the page a scan is read on — rather than
            // through the old scan url, which only forwards there now.
            onOpen={(scanId, keywordId) => router.push(`/reports/maps-tracker/${scanId}/${keywordId}`)}
          />
          </>
        )}
      </div>
    </div>
  )
}
