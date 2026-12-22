import { describe, expect, it } from "vitest"
import { addEdit, editedData, moveRow, shifted, shiftRanks } from "@/lib/report-edits"
import { moveSite } from "@/lib/report-figures"

describe("the team's inline edits of a report", () => {
  it("replaces an earlier edit at the same place or inside it, and keeps the rest in order", () => {
    let e = addEdit(undefined, ["rows", 0, "position"], 4)
    e = addEdit(e, ["rows", 1, "keyword"], "b")
    e = addEdit(e, ["rows", 0, "position"], 2)
    expect(e).toEqual([
      [["rows", 1, "keyword"], "b"],
      [["rows", 0, "position"], 2],
    ])
    // The whole list replaced: the edits inside it go.
    expect(addEdit(e, ["rows"], [])).toEqual([[["rows"], []]])
  })

  it("leaves the run's own data alone", () => {
    const raw = { rows: [{ keyword: "a", position: 9 }] }
    const out = editedData("rank", raw, [[["rows", 0, "position"], 1]])
    expect(out.rows[0].position).toBe(1)
    expect(raw.rows[0].position).toBe(9)
    expect(editedData("rank", raw, [])).toBe(raw)
  })

  it("works the map grid's numbers out again from a pin's new rank", () => {
    const raw = {
      keywords: [
        {
          keyword: "plumber",
          foundPoints: 1,
          bestRank: 5,
          points: [
            { row: 0, col: 0, status: "SUCCEEDED", rank: 5 },
            { row: 0, col: 1, status: "SUCCEEDED", rank: null },
            { row: 0, col: 2, status: "FAILED", rank: null },
          ],
        },
      ],
    }
    const out = editedData("maps", raw, [[["keywords", 0, "points", 1], { row: 0, col: 1, status: "SUCCEEDED", rank: 3 }]])
    expect(out.keywords[0]).toMatchObject({ foundPoints: 2, scoredPoints: 2, bestRank: 3, worstRank: 5, arp: 4 })
    expect(out.keywords[0].visibility).toBeGreaterThan(0)
  })

  it("keeps the site's position on its row in the search results", () => {
    const raw = {
      domain: "acme.com",
      found: true,
      position: 3,
      url: "https://acme.com/",
      results: [
        { position: 1, domain: "a.com", url: "https://a.com" },
        { position: 2, domain: "b.com", url: "https://b.com" },
        { position: 3, domain: "acme.com", url: "https://acme.com/" },
      ],
    }
    // A competitor moved below the site: the site comes up to #2.
    const moved = editedData("serp", raw, [[["results"], moveRow(raw.results, 0, 3)]])
    expect(moved.results.map((r: { domain: string }) => r.domain)).toEqual(["b.com", "acme.com", "a.com"])
    expect(moved.position).toBe(2)
    // The site's own position typed: the results make room.
    const top = editedData("serp", raw, [[[], moveSite(raw, 1)]])
    expect(top.position).toBe(1)
    expect(top.results[0].domain).toBe("acme.com")
  })

  it("moves the keyword ideas' totals by what the rows changed, and the orphan count by the list", () => {
    const raw = { totalCount: 100, totalVolume: 5000, avgDifficulty: 40, keywords: [{ keyword: "a", volume: 300, difficulty: 50 }, { keyword: "b", volume: 200, difficulty: 30 }] }
    const out = editedData("magic", raw, [
      [["keywords", 0, "volume"], 1300],
      [["keywords"], [{ keyword: "a", volume: 1300, difficulty: 50 }]],
    ])
    expect(out.totalCount).toBe(99)
    expect(out.totalVolume).toBe(5800)
    expect(out.avgDifficulty).toBeCloseTo((40 * 100 - 30) / 99)

    const links = { internalLinkGraph: { metadata: { totalPages: 10, totalLinks: 50, orphanPages: 3 }, orphanData: { graphOrphans: ["/a", "/b", "/c"] } } }
    const fewer = editedData("links", links, [
      [["internalLinkGraph", "orphanData", "graphOrphans"], ["/a"]],
      [["internalLinkGraph", "metadata", "totalLinks"], 80],
    ])
    expect(fewer.internalLinkGraph.metadata).toMatchObject({ orphanPages: 1, averageLinksPerPage: 8 })
  })
})

describe("the ranking bar over a report's sections", () => {
  it("moves the Google and YouTube positions, leaving the rows a check couldn't make", () => {
    const rank = { rows: [{ keyword: "a", position: 12, status: "COMPLETED" }, { keyword: "b", position: null, status: "COMPLETED" }, { keyword: "c", position: null, status: "FAILED" }] }
    expect(shiftRanks("rank", rank, 5).rows.map((r: { position: number | null }) => r.position)).toEqual([7, 96, null])
    const yt = { rows: [{ keyword: "a", bestVideoPosition: 3, notInTop: false, status: "COMPLETED" }] }
    expect(shiftRanks("yt", yt, -18).rows[0]).toMatchObject({ bestVideoPosition: null, notInTop: true })
  })

  it("moves the site in the search results, and works the map grid's numbers out again", () => {
    const serp = { domain: "acme.com", found: false, position: null, results: [1, 2, 3].map((p) => ({ position: p, domain: `${p}.com`, url: `https://${p}.com` })) }
    const up = shifted("serp", serp, 10)
    expect(up.position).toBe(1)
    expect(up.results[0].domain).toBe("acme.com")
    const maps = { keywords: [{ points: [{ status: "SUCCEEDED", rank: 6 }, { status: "SUCCEEDED", rank: null }] }] }
    expect(shifted("maps", maps, 3).keywords[0]).toMatchObject({ foundPoints: 2, bestRank: 3, worstRank: 18 })
  })

  it("moves the ranks over the team's edits from what was found, so the bar never adds up and goes back", () => {
    const raw = { rows: [{ keyword: "a", position: 1, status: "COMPLETED" }, { keyword: "b", position: 2, status: "COMPLETED" }] }
    const edits = addEdit(undefined, ["rows", 0, "keyword"], "plumber")
    // Pushed off the list and back: each from what was found, the gap between them kept.
    const edited = editedData("rank", raw, edits)
    expect(shifted("rank", edited, -100).rows.map((r: any) => r.position)).toEqual([null, null])
    expect(shifted("rank", edited, -10).rows.map((r: any) => r.position)).toEqual([11, 12])
    expect(shifted("rank", edited, 0).rows[0]).toMatchObject({ keyword: "plumber", position: 1 })
    expect(raw.rows[0]).toMatchObject({ keyword: "a", position: 1 })
  })
})
