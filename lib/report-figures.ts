/* eslint-disable @typescript-eslint/no-explicit-any -- each tool's payload is read loosely, a few fields each */
import { computeMetrics, computeVisibility } from "@/components/maps-tracker/grid"
import type { AdjustedScores, Deliverable } from "@/lib/report-builder"

/**
 * The numbers the in-house team can change in a report section before sending it.
 * Each figure is keyed for `StoredReport.scores`. The run's data is never changed:
 * `applyFigures` returns a copy with the team's numbers in place and every number
 * that follows from them (counts, averages, the map grid's metrics) worked out again.
 * Readers see the result with no note that anything was changed.
 */
export type Figure = {
  key: string
  label: string
  /** The run's own value, whole. 0 for a position means "not ranking". */
  value: number
  max?: number
  /** Figures shown together, such as the map grid's points. */
  group?: string
}

const int = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.round(v) : undefined)
const checked = (r: any) => r.status != null && r.status !== "FAILED"

/** The figures a finished section offers. The old score keys (site, page, aeo, geo, score) stay as they were saved. */
export function figuresOf(d: Deliverable, data: any): Figure[] {
  const f = (key: string, label: string, v: unknown, max?: number, group?: string): Figure[] => {
    const value = int(v)
    return value === undefined ? [] : [{ key, label, value, max, group }]
  }
  switch (d) {
    case "siteAudit":
    case "pageAudit":
      return [...f(d === "siteAudit" ? "site" : "page", "Website score", data?.report?.overallScore, 100), ...f(`${d}.pages`, "Pages crawled", data?.report?.totals?.pages)]
    case "aeo":
      return [...f("aeo", "AEO score", data?.breakdown?.aeo, 100), ...f("geo", "GEO score", data?.breakdown?.geo, 100)]
    case "keywordScore":
      return [
        ...f("score", "Keyword score", data?.overallScore, 100),
        ...f("keywordScore.da", "Domain authority", data?.domainAuthority, 100),
        ...f("keywordScore.pa", "Page authority", data?.pageAuthority, 100),
        ...f("keywordScore.backlinks", "Backlinks", data?.domainBacklinks),
      ]
    case "gbpAudit":
      return f("gbpAudit.score", "Profile score", data?.report?.score, 100)
    case "mapsTracker": {
      const points: any[] = data?.keywords?.[0]?.points ?? []
      return points.flatMap((p, i) => (p.status === "SUCCEEDED" ? f(`mapsTracker.p${i}`, `Row ${p.row + 1}, col ${p.col + 1}`, p.rank ?? 0, 20, "Map grid rank (0 = not in top 20)") : []))
    }
    case "rankTracker":
      return (data?.rows ?? []).flatMap((r: any, i: number) => [
        ...(checked(r) ? f(`rankTracker.pos${i}`, r.keyword, r.position ?? 0, 100, "Google position (0 = not ranking)") : []),
        ...f(`rankTracker.vol${i}`, r.keyword, r.searchVolume, undefined, "Searches / mo"),
      ])
    case "quickSerp":
      return [
        ...f("quickSerp.pos", "Position (0 = not in top 10)", data?.found ? data.position : 0, 10),
        ...f("quickSerp.vol", "Monthly searches", data?.searchVolume),
        ...f("quickSerp.kd", "Difficulty", data?.keywordDifficulty, 100),
      ]
    case "youtube":
      return (data?.rows ?? []).flatMap((r: any, i: number) => (checked(r) ? f(`youtube.pos${i}`, r.keyword, r.notInTop ? 0 : (r.bestVideoPosition ?? 0), 100, "Best video position (0 = not in results)") : []))
    case "links": {
      const m = data?.internalLinkGraph?.metadata ?? {}
      return [
        ...f("links.pages", "Pages", m.totalPages),
        ...f("links.links", "Internal links", m.totalLinks),
        ...f("links.orphans", "Orphan pages", m.orphanPages ?? data?.internalLinkGraph?.orphanData?.graphOrphans?.length),
        ...f("links.hubs", "Hub pages", m.hubPages),
      ]
    }
    case "keywordMagic":
      return [
        ...f("keywordMagic.count", "Keyword ideas", data?.totalCount ?? data?.keywords?.length),
        ...f("keywordMagic.volume", "Total searches", data?.totalVolume),
        ...f("keywordMagic.kd", "Average difficulty", data?.avgDifficulty, 100),
      ]
    default:
      return []
  }
}

/** The section's data with the team's numbers in place, and what follows from them worked out again. */
export function applyFigures(d: Deliverable, data: any, scores: AdjustedScores): any {
  const figs = figuresOf(d, data)
  // An edit counts only while the run still gives the number it was made against: a section run again starts clean.
  const edited = new Map(figs.flatMap((fg) => (scores[fg.key] && scores[fg.key]!.original === fg.value ? [[fg.key, scores[fg.key]!.score]] : [])))
  if (!edited.size) return data
  const v = (key: string, raw: any) => (edited.has(key) ? edited.get(key)! : raw)
  const has = (key: string) => edited.has(key)
  switch (d) {
    case "siteAudit":
    case "pageAudit": {
      const k = d === "siteAudit" ? "site" : "page"
      const r = data.report
      return { ...data, report: { ...r, overallScore: v(k, r.overallScore), totals: r.totals && { ...r.totals, pages: v(`${d}.pages`, r.totals.pages) } } }
    }
    case "aeo": {
      const b = data.breakdown
      const aeo = v("aeo", b.aeo)
      const geo = v("geo", b.geo)
      // The category grades and the radar follow the overall scores by the same share, so the section reads as one.
      const ratio = b.aeo + b.geo > 0 ? (aeo + geo) / (b.aeo + b.geo) : 1
      const categories = ratio === 1 ? b.categories : b.categories.map((c: any) => ({ ...c, score: clamp100(c.score * ratio) }))
      // No "since last audit" change measured from a changed score.
      return { ...data, breakdown: { ...b, aeo, geo, categories }, previous: null }
    }
    case "keywordScore":
      return {
        ...data,
        overallScore: v("score", data.overallScore),
        domainAuthority: v("keywordScore.da", data.domainAuthority),
        pageAuthority: v("keywordScore.pa", data.pageAuthority),
        domainBacklinks: v("keywordScore.backlinks", data.domainBacklinks),
      }
    case "gbpAudit": {
      const r = data.report
      const score = v("gbpAudit.score", r.score)
      const ratio = r.score > 0 ? score / r.score : 1
      const categories = r.categories.map((c: any) => (c.score == null ? c : { ...c, score: r.score > 0 ? clamp100(c.score * ratio) : score }))
      // No "since last audit" change measured from a changed score.
      return { ...data, report: { ...r, score, categories }, previous: null }
    }
    case "mapsTracker": {
      const [k, ...rest] = data.keywords
      const points = k.points.map((p: any, i: number) => {
        const key = `mapsTracker.p${i}`
        return has(key) ? { ...p, rank: edited.get(key)! > 0 ? edited.get(key) : null } : p
      })
      const m = computeMetrics(points.filter((p: any) => p.status === "SUCCEEDED").map((p: any) => ({ rank: p.rank })))
      return { ...data, keywords: [{ ...k, points, ...m, visibility: computeVisibility(m.atrp) }, ...rest] }
    }
    case "rankTracker":
      return {
        ...data,
        rows: data.rows.map((r: any, i: number) => {
          const pos = v(`rankTracker.pos${i}`, r.position)
          return { ...r, position: has(`rankTracker.pos${i}`) && pos === 0 ? null : pos, searchVolume: v(`rankTracker.vol${i}`, r.searchVolume) }
        }),
      }
    case "quickSerp": {
      let out = { ...data, searchVolume: v("quickSerp.vol", data.searchVolume), keywordDifficulty: v("quickSerp.kd", data.keywordDifficulty) }
      if (has("quickSerp.pos")) out = moveSite(out, edited.get("quickSerp.pos")!)
      return out
    }
    case "youtube":
      return {
        ...data,
        rows: data.rows.map((r: any, i: number) => {
          const key = `youtube.pos${i}`
          if (!has(key)) return r
          const p = edited.get(key)!
          return { ...r, bestVideoPosition: p > 0 ? p : null, notInTop: p === 0 }
        }),
      }
    case "links": {
      const g = data.internalLinkGraph
      const m = g.metadata
      const totalPages = v("links.pages", m.totalPages)
      const totalLinks = v("links.links", m.totalLinks)
      return {
        ...data,
        internalLinkGraph: {
          ...g,
          metadata: {
            ...m,
            totalPages,
            totalLinks,
            averageLinksPerPage: totalPages > 0 ? totalLinks / totalPages : m.averageLinksPerPage,
            orphanPages: v("links.orphans", m.orphanPages ?? g.orphanData?.graphOrphans?.length),
            hubPages: v("links.hubs", m.hubPages),
          },
        },
      }
    }
    case "keywordMagic":
      return { ...data, totalCount: v("keywordMagic.count", data.totalCount ?? data.keywords?.length), totalVolume: v("keywordMagic.volume", data.totalVolume), avgDifficulty: v("keywordMagic.kd", data.avgDifficulty) }
    default:
      return data
  }
}

const clamp100 = (n: number) => Math.max(0, Math.min(100, Math.round(n)))

/** Whether a quick SERP check's result is the site's own page. */
export function isSiteResult(data: any, r: any): boolean {
  const domain: string = (data?.domain ?? "").toLowerCase()
  return !!domain && (r?.domain === domain || String(r?.domain ?? "").endsWith(`.${domain}`))
}

/** The quick SERP check with the site moved to `pos` in the top 10 (0: out of it), the others renumbered around it. */
export function moveSite(data: any, pos: number): any {
  const domain: string = (data.domain ?? "").toLowerCase()
  const isSite = (r: any) => isSiteResult(data, r)
  const results: any[] = data.results ?? []
  const own = results.find(isSite)
  const others = results.filter((r) => !isSite(r))
  if (pos <= 0) return { ...data, found: false, position: null, url: null, results: others.map((r, i) => ({ ...r, position: i + 1 })) }
  const url = own?.url ?? data.url ?? `https://${domain}/`
  const site = own ?? { domain, url, title: domain, snippet: null }
  const at = Math.min(pos, others.length + 1) - 1
  const list = [...others.slice(0, at), site, ...others.slice(at)].map((r, i) => ({ ...r, position: i + 1 }))
  return { ...data, found: true, position: at + 1, url, results: list }
}
