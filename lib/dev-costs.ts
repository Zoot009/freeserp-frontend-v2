/** One tool run as /api/dev/report-costs returns it (devReportCosts.ts in the backend). */
export interface DevRunCost {
  id: string
  tool: string
  at: string
  usd: number
  otherUsd: number
  before: number | null
  note: string | null
  lines: { service: string; endpoint: string; option: string | null; calls: number; usd: number }[]
}

/** A report's cost now and before. A run whose price wasn't changed counts the same in both. */
export const runTotals = (runs: DevRunCost[]) =>
  runs.reduce((t, r) => ({ now: t.now + r.usd, before: t.before + (r.before ?? r.usd) }), { now: 0, before: 0 })
