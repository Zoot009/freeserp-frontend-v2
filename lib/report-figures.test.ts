import { describe, expect, it } from "vitest"
import { applyFigures, figuresOf } from "./report-figures"

const edit = (key: string, score: number, original: number) => ({ [key]: { score, original } })

describe("report figures", () => {
  it("re-works the map grid's metrics from edited point ranks", () => {
    const scan = { keywords: [{ points: [
      { row: 0, col: 0, status: "SUCCEEDED", rank: 5 },
      { row: 0, col: 1, status: "SUCCEEDED", rank: null },
      { row: 0, col: 2, status: "FAILED", rank: null },
    ], visibility: 40, arp: 5, foundPoints: 1, bestRank: 5, worstRank: 5 }] }
    expect(figuresOf("mapsTracker", scan).map((f) => f.key)).toEqual(["mapsTracker.p0", "mapsTracker.p1"])
    const k = applyFigures("mapsTracker", scan, { ...edit("mapsTracker.p0", 1, 5), ...edit("mapsTracker.p1", 3, 0) }).keywords[0]
    expect([k.foundPoints, k.arp, k.bestRank, k.worstRank, k.visibility]).toEqual([2, 2, 1, 3, 95])
    expect(scan.keywords[0].points[0].rank).toBe(5) // the run's data is untouched
  })

  it("ignores an edit made against a different run value", () => {
    const data = { rows: [{ keyword: "a", status: "DONE", position: 12, searchVolume: 100 }] }
    expect(applyFigures("rankTracker", data, edit("rankTracker.pos0", 3, 9))).toBe(data)
    expect(applyFigures("rankTracker", data, edit("rankTracker.pos0", 0, 12)).rows[0].position).toBeNull()
  })

  it("moves the site in the quick SERP results and renumbers the rest", () => {
    const data = { domain: "me.com", found: true, position: 3, url: "https://me.com/", results: [
      { position: 1, domain: "a.com" }, { position: 2, domain: "b.com" }, { position: 3, domain: "me.com", url: "https://me.com/" },
    ] }
    const out = applyFigures("quickSerp", data, edit("quickSerp.pos", 1, 3))
    expect(out.results.map((r: { domain: string; position: number }) => `${r.position}${r.domain}`)).toEqual(["1me.com", "2a.com", "3b.com"])
    expect(applyFigures("quickSerp", data, edit("quickSerp.pos", 0, 3))).toMatchObject({ found: false, position: null })
  })

  it("scales the profile's categories with its overall score", () => {
    const data = { report: { score: 50, categories: [{ key: "reviews", score: 40 }, { key: "x", score: null }] }, previous: { score: 45 } }
    const out = applyFigures("gbpAudit", data, edit("gbpAudit.score", 75, 50))
    expect(out.report.categories.map((c: { score: number | null }) => c.score)).toEqual([60, null])
    expect(out.previous).toBeNull()
  })
})
