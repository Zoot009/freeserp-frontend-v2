"use client"

// Dev-only: what the report on screen, and your other recent runs, cost us at
// DataForSEO, next to what they cost before the cost cuts. Backed by
// /api/dev/report-costs, which the API only mounts in development.

import { useCallback, useEffect, useState } from "react"
import { usePathname } from "next/navigation"
import { api, ApiError } from "@/lib/api"
import { runTotals, type DevRunCost } from "@/lib/dev-costs"
import { Button } from "@/components/ui/button"

const TOOLS: Record<string, string> = {
  aeo_audit: "AEO audit",
  gbp_audit: "Google Maps audit",
  map_scan: "Maps grid scan",
  page_audit: "Page / site audit",
  site_crawl_job: "Site audit",
  keyword_volume_job: "Search volume",
  keyword_research: "Keyword Magic",
  serp_live: "Live SERP check",
  ads_analysis: "Ads analysis",
  llm_run: "AI prompt check",
  project_backlinks: "Project backlinks",
  gmb: "GMB tools",
  gbp_manager: "Review desk",
}
const usd = (n: number) => `$${n.toFixed(4)}`

/** The report on screen, from its address: a built report's ?id=, else the last record id in the path. */
function reportPath(pathname: string): string | null {
  if (pathname.includes("/report-builder/report")) {
    const id = new URLSearchParams(window.location.search).get("id")
    return id && `/built/${encodeURIComponent(id)}`
  }
  const id = pathname.split("/").reverse().find((p) => /^c[a-z0-9]{20,}$/.test(p))
  return id ? `/report/${id}` : null
}

function Change({ now, before }: { now: number; before: number | null }) {
  if (before == null) return <span className="muted">no old price on record</span>
  const pct = Math.round((now / before - 1) * 100)
  return <span style={{ fontWeight: 600, color: pct < 0 ? "var(--pos)" : pct > 0 ? "var(--neg)" : undefined }}>{pct > 0 ? `+${pct}` : pct}%</span>
}

function Runs({ runs, open }: { runs: DevRunCost[]; open?: boolean }) {
  return runs.map((r) => (
    <details key={`${r.tool}${r.id}`} open={open} style={{ borderTop: "1px solid var(--border)", padding: "8px 14px" }}>
      <summary style={{ cursor: "pointer" }}>
        <b>{TOOLS[r.tool] ?? r.tool}</b> <span className="tiny muted">{new Date(r.at).toLocaleString()}</span>
        <div className="tabular">
          {usd(r.usd)} {r.before != null && <span className="muted">was {usd(r.before)}</span>} <Change now={r.usd} before={r.before} />
        </div>
        {r.note && <div className="tiny" style={{ color: "var(--warn)" }}>{r.note}</div>}
      </summary>
      <table className="tiny tabular" style={{ width: "100%", marginTop: 6 }}>
        <tbody>
          {r.lines.map((l, i) => (
            <tr key={i}>
              <td style={{ wordBreak: "break-all" }}>{l.service === "dataforseo" ? "" : `${l.service}: `}{l.endpoint}{l.option ? ` · ${l.option}` : ""}</td>
              <td style={{ textAlign: "right", whiteSpace: "nowrap", paddingLeft: 8 }}>{l.calls} × {usd(l.usd / l.calls)}</td>
              <td style={{ textAlign: "right", paddingLeft: 8 }}>{usd(l.usd)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {r.otherUsd > 0 && <div className="tiny muted">Plus {usd(r.otherUsd)} for AI and other services, not compared.</div>}
    </details>
  ))
}

export function DevCostPanel() {
  const pathname = usePathname()
  const [open, setOpen] = useState(false)
  const [report, setReport] = useState<DevRunCost[] | null>(null) // null: this page isn't a report
  const [recent, setRecent] = useState<DevRunCost[]>([])
  const [state, setState] = useState("")

  const load = useCallback(async () => {
    setState("Loading…")
    try {
      const path = reportPath(pathname)
      const get = (p: string) => api.get<{ runs: DevRunCost[] }>(`/api/dev/report-costs${p}`).then((r) => r.runs)
      const [one, all] = await Promise.all([path ? get(path) : null, get("")])
      setReport(one)
      setRecent(all)
      setState("")
    } catch (e) {
      setState(e instanceof ApiError && e.status === 404 ? "Costs only show with a backend running in development." : e instanceof Error ? e.message : "Couldn't load the costs.")
    }
  }, [pathname])

  useEffect(() => {
    if (open) load()
  }, [open, load])

  const total = runTotals(report ?? [])
  return (
    <div className="print:hidden" style={{ position: "fixed", right: 16, bottom: 16, zIndex: 60, fontSize: 13 }}>
      {open && (
        <div className="rounded-lg border border-dashed bg-background" role="region" aria-label="Report costs" style={{ width: 400, maxWidth: "calc(100vw - 32px)", maxHeight: "70vh", overflow: "auto", marginBottom: 8, boxShadow: "0 8px 30px rgb(0 0 0 / .2)" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 14px" }}>
            <span><b>DataForSEO cost</b> <span className="chip warn" style={{ fontSize: 10 }}>DEV ONLY</span></span>
            <Button variant="outline" size="sm" onClick={load}>Refresh</Button>
          </div>
          {state && <div className="muted" style={{ padding: "0 14px 10px" }}>{state}</div>}
          {report && (
            <>
              <div style={{ padding: "0 14px 10px" }}>
                {report.length ? (
                  <>
                    <div className="tiny muted">This report</div>
                    <div className="tabular" style={{ fontSize: 20, fontWeight: 600 }}>{usd(total.now)}</div>
                    <div className="tabular"><span className="muted">was about {usd(total.before)}</span> <Change now={total.now} before={total.before} /></div>
                  </>
                ) : (
                  "This report has no paid calls: it used saved data, or hasn't been charged yet."
                )}
              </div>
              <Runs runs={report} open={report.length === 1} />
            </>
          )}
          <div className="tiny muted" style={{ borderTop: "1px solid var(--border)", padding: "10px 14px 6px" }}>
            Your paid runs, last 2 days. &ldquo;Was&rdquo; is the team&apos;s average for 15–28 Dec 2026.
          </div>
          <Runs runs={recent} />
        </div>
      )}
      <Button variant="outline" size="sm" className="ml-auto flex shadow-md" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? "Close costs" : "$ Costs"}
      </Button>
    </div>
  )
}
