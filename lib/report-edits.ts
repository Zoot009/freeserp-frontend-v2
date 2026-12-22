/* eslint-disable @typescript-eslint/no-explicit-any -- each tool's payload is read loosely, a few fields each */
import { computeMetrics, computeVisibility } from "@/components/maps-tracker/grid"
import { setIn, type Path } from "@/components/gbp-audit/inline-edit"
import { isSiteResult, moveSite } from "@/lib/report-figures"
import { shiftPos, withRankChecks, withRanksShifted } from "@/lib/gbp-audit"
import type { RunKey } from "@/lib/report-builder"

/**
 * The in-house team's inline edits of a client report, for every run but the Maps audit (whose edits are saved
 * to the audit itself): [path, value] pairs by run, applied in order over what the run returned, which is never
 * changed. `derive` then works out again what follows from the edited values, so a total, an average or a place
 * in a list moves with them. "posts" holds the sample posts' edits. Stored with the report (StoredReport.edits)
 * and read by its shared link.
 */
export type Edit = [Path, unknown]
export type EditKey = RunKey | "posts"
export type ReportEdits = Partial<Record<EditKey, Edit[]>>

const within = (p: Path, outer: Path) => outer.length <= p.length && outer.every((k, i) => p[i] === k)

/** The run's edits with one more. An earlier one at the same place, or inside it, is dropped: this replaces it. */
export function addEdit(edits: Edit[] | undefined, path: Path, value: unknown): Edit[] {
  return [...(edits ?? []).filter(([p]) => !within(p, path)), [path, value]]
}

/** The run's data with the team's edits, and what follows from them worked out again. `data` isn't changed. */
export function editedData(key: EditKey, data: any, edits: Edit[] | undefined): any {
  if (!edits?.length || data == null) return data
  return derive(key, data, edits.reduce((x, [p, v]) => setIn(x, p, v), data))
}

/**
 * The ranking bar, last over everything the team typed (edits, then the numbers they changed): every ranking in
 * the section `n` places better (positive) or worse, and what follows worked out again (shiftRanks).
 */
export function shifted(key: EditKey, data: any, n: number): any {
  return !n || data == null ? data : derive(key, data, shiftRanks(key, data, n))
}

const checked = (r: any) => r.status != null && r.status !== "FAILED"

/**
 * The run with every one of the business's rankings `n` places better (n > 0) or worse, the lists they sit in
 * making room (shiftPos): Maps grid points, Google and YouTube positions, its place in the search results.
 * The Maps audit's ("gbp"), the business's grid, Maps results and buying-intent searches (withRanksShifted).
 */
export function shiftRanks(key: EditKey, d: any, n: number): any {
  if (!n || d == null) return d
  switch (key) {
    case "gbp": {
      if (!d.facts) return d
      // The checks the rankings decide follow, and the profile health score with them.
      const facts = withRanksShifted(d.facts, n)
      return { ...d, facts, report: d.report && withRankChecks(d.report, facts, d.edits) }
    }
    case "maps": {
      const [k, ...rest] = d.keywords ?? []
      if (!k?.points) return d
      return { ...d, keywords: [{ ...k, points: k.points.map((p: any) => (p.status === "SUCCEEDED" ? { ...p, rank: shiftPos(p.rank, n, 20) } : p)) }, ...rest] }
    }
    case "rank":
      return { ...d, rows: (d.rows ?? []).map((r: any) => (checked(r) ? { ...r, position: shiftPos(r.position, n, 100) } : r)) }
    case "yt":
      return {
        ...d,
        rows: (d.rows ?? []).map((r: any) => {
          if (!checked(r)) return r
          const p = shiftPos(r.notInTop ? null : r.bestVideoPosition, n, 20)
          return { ...r, bestVideoPosition: p, notInTop: p === null }
        }),
      }
    case "serp":
      // No website, no position of its own to move.
      return d.domain ? moveSite(d, shiftPos(d.found ? d.position : null, n, 10) ?? 0) : d
    default:
      return d
  }
}

/** `list` with row `i` moved to place `pos` (from 1), every row numbered again from 1 in `key`. */
export function moveRow<T extends object>(list: T[], i: number, pos: number, key = "position"): T[] {
  const rest = list.filter((_, j) => j !== i)
  const at = Math.max(0, Math.min(pos - 1, rest.length))
  return [...rest.slice(0, at), list[i], ...rest.slice(at)].map((r, n) => ({ ...r, [key]: n + 1 }))
}

const sum = (rows: any[] | undefined, k: string) => (rows ?? []).reduce((n, r) => n + (Number(r?.[k]) || 0), 0)

/** What follows from the edited values (`d`), against the run's own (`raw`). */
function derive(key: EditKey, raw: any, d: any): any {
  switch (key) {
    case "maps": {
      // The grid's numbers from its points.
      const [k, ...rest] = d.keywords ?? []
      if (!k?.points) return d
      const m = computeMetrics(k.points.filter((p: any) => p.status === "SUCCEEDED").map((p: any) => ({ rank: p.rank ?? null })))
      return { ...d, keywords: [{ ...k, ...m, visibility: computeVisibility(m.atrp) }, ...rest] }
    }
    case "serp": {
      // The site's position is its row's in the results.
      const own = (d.results ?? []).find((r: any) => isSiteResult(d, r))
      return own ? { ...d, found: true, position: own.position, url: own.url ?? d.url } : d
    }
    case "magic": {
      // The totals are over every idea, more than the rows shown: they move by what the rows changed.
      const before: any[] = raw.keywords ?? []
      const after: any[] = d.keywords ?? []
      if (before === after) return d
      const was = d.totalCount ?? before.length
      const count = Math.max(0, was + after.length - before.length)
      return {
        ...d,
        totalCount: count,
        totalVolume: d.totalVolume != null ? d.totalVolume + sum(after, "volume") - sum(before, "volume") : d.totalVolume,
        avgDifficulty: d.avgDifficulty != null && count > 0 ? (d.avgDifficulty * was + sum(after, "difficulty") - sum(before, "difficulty")) / count : d.avgDifficulty,
      }
    }
    case "links": {
      const g = d.internalLinkGraph
      const m = g?.metadata
      if (!m) return d
      // An orphan taken off (or added to) the list changes the count by as much.
      const before: any[] = raw.internalLinkGraph?.orphanData?.graphOrphans ?? []
      const after: any[] = g.orphanData?.graphOrphans ?? []
      const orphans = m.orphanPages != null && after !== before ? Math.max(0, m.orphanPages + after.length - before.length) : m.orphanPages
      return { ...d, internalLinkGraph: { ...g, metadata: { ...m, orphanPages: orphans, averageLinksPerPage: m.totalPages > 0 ? m.totalLinks / m.totalPages : m.averageLinksPerPage } } }
    }
    default:
      return d
  }
}
