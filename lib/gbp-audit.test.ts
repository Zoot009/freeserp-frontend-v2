import { describe, expect, it } from "vitest"
import { bestOf, contenders, findLeaderboardRow, gaps, mapsResults, minutesOf, rivalGrid, withResultRank, withTargetRank, type Business, type Facts, type Grid, type GridPoint } from "@/lib/gbp-audit"

const row = (rank: number, title: string, reviewCount: number, rating: number, isTarget = false) => ({
  rank, title, reviewCount, rating, isTarget, cid: null, placeId: null, category: "Cafe", domain: null, website: null, address: null, imageUrl: null,
})

// You are #2 at your pin; Prairie leads everything, and is top 3 at more grid points.
const facts = {
  business: { name: "Harbor Lane", logo: null, mainImage: null, rating: 4.3, reviewCount: 41, category: "Coffee roasters", website: null },
  visibility: {
    keyword: "coffee", depth: 20, rank: 2,
    results: [row(1, "Prairie", 340, 4.8), row(2, "Harbor Lane", 41, 4.3, true), row(3, "Third Street", 212, 4.7), row(4, "Capitol", 158, 4.6), row(5, "Old Mill", 61, 4.4)],
  },
  grid: {
    metrics: { scoredPoints: 9, top3Points: 1 },
    points: [
      { status: "SUCCEEDED", top: [{ rank: 1, title: "Prairie", isTarget: false }, { rank: 2, title: "Harbor Lane", isTarget: true }] },
      { status: "SUCCEEDED", top: [{ rank: 1, title: "Prairie", isTarget: false }, { rank: 4, title: "Capitol", isTarget: false }] },
      { status: "FAILED", top: [{ rank: 1, title: "Prairie", isTarget: false }] },
    ],
  },
} as unknown as Facts

describe("you vs your top 3", () => {
  it("takes the three nearest rivals, and counts their top-3 reach on the grid", () => {
    const { you, rivals, scored } = contenders(facts)
    expect(you).toMatchObject({ name: "Harbor Lane", you: true, rank: 2, top3: 1 })
    expect(rivals.map((r) => r.name)).toEqual(["Prairie", "Third Street", "Capitol"])
    // A failed point doesn't count, and rank 4 isn't top 3.
    expect(rivals.map((r) => r.top3)).toEqual([2, 0, 0])
    expect(scored).toBe(9)
  })

  it("names where the rivals are ahead, in plain words", () => {
    const { you, rivals, scored } = contenders(facts)
    expect(gaps(you, rivals, scored)).toEqual([
      "Prairie has 8.3× your reviews (340 vs 41).",
      "Prairie is rated higher (4.8★ vs your 4.3★).",
      "Prairie is in the top 3 at 2 of 9 grid points; you are at 1.",
    ])
  })

  it("marks the best value, lowest for rank", () => {
    expect(bestOf([2, 1, 3], true)).toBe(1)
    expect(bestOf([41, 340, null])).toBe(340)
    expect(bestOf([41, null])).toBeNull()
  })
})


describe("competitors' grids", () => {
  const point = (row: number, col: number, status: "SUCCEEDED" | "FAILED" = "SUCCEEDED") =>
    ({ row, col, lat: 0, lng: 0, isCenter: row === 1 && col === 1, status, rank: 2, top: [] })
  const grid = {
    points: [point(0, 0), point(0, 1), point(1, 1), point(2, 2, "FAILED")],
    metrics: { arp: 2, atrp: 2, solv: 100, visibility: 90, foundPoints: 3, scoredPoints: 3, top3Points: 3 },
  } as unknown as Grid
  // The leaderboard scores three points, in its own order.
  const lbPoints = [{ row: 1, col: 1 }, { row: 0, col: 0 }, { row: 0, col: 1 }]
  const rival = { name: "Prairie", cid: "11", placeId: null, isTarget: false, visibility: 70, arp: 4, ranks: { 0: 1, 1: 6 } }

  it("re-ranks each point for the competitor, by the leaderboard's point index", () => {
    const g = rivalGrid(grid, lbPoints, rival)
    expect(g.points.map((p) => [p.row, p.col, p.status, p.rank])).toEqual([
      [0, 0, "SUCCEEDED", 6],
      [0, 1, "SUCCEEDED", null], // scored, not in the top 20
      [1, 1, "SUCCEEDED", 1],
      [2, 2, "FAILED", null],
    ])
    expect(g.metrics).toMatchObject({ scoredPoints: 3, foundPoints: 2, top3Points: 1, visibility: 70, arp: 4 })
  })

  it("finds the competitor by Google id, then by name, never the business itself", () => {
    const rows = [
      { ...rival, name: "You", cid: "99", isTarget: true },
      { ...rival, name: "Prairie Grounds", cid: "11" },
      { ...rival, name: "Third Street", cid: null },
    ]
    expect(findLeaderboardRow(rows, { cid: "11", placeId: null, title: "Prairie" })?.name).toBe("Prairie Grounds")
    expect(findLeaderboardRow(rows, { cid: null, placeId: null, title: "third street " })?.name).toBe("Third Street")
    expect(findLeaderboardRow(rows, { cid: "99", placeId: null, title: "You" })).toBeNull()
  })
})

describe("minutesOf", () => {
  it("reads the AI's effort in minutes, the top of a range, in the plan's languages", () => {
    expect(minutesOf("15 minutes")).toBe(15)
    expect(minutesOf("30 min a week")).toBe(30)
    expect(minutesOf("1–2 hours")).toBe(120)
    expect(minutesOf("1.5 h")).toBe(90)
    expect(minutesOf("2 horas")).toBe(120)
    expect(minutesOf("1,5 Stunden")).toBe(90)
    expect(minutesOf("10-15 minutos")).toBe(15)
  })

  it("is null when it doesn't say", () => {
    expect(minutesOf("Ongoing")).toBeNull()
    expect(minutesOf(undefined)).toBeNull()
  })
})

describe("withTargetRank (the team typing the business's rank at a grid point)", () => {
  const t = (rank: number, title: string, isTarget = false) => ({ rank, title, rating: 4.5, reviewCount: 10, isTarget })
  // As in a real point: the top three, and the business at #19.
  const point: GridPoint = { row: 0, col: 0, lat: 0, lng: 0, isCenter: false, status: "SUCCEEDED", rank: 19, top: [t(1, "A"), t(2, "B"), t(3, "C"), t(19, "You", true)] }
  const biz = { name: "You", rating: 4.3, reviewCount: 27 }
  const list = (p: GridPoint) => p.top.map((x) => `${x.rank} ${x.title}`)

  it("moves the business up the list, pushing the ones it passes down one", () => {
    const up = withTargetRank(point, 2, biz)
    expect(up.rank).toBe(2)
    expect(list(up)).toEqual(["1 A", "2 You", "3 B", "4 C"])
  })

  it("moves it back, the others coming up again, and takes it out for not in the top 20", () => {
    expect(list(withTargetRank(withTargetRank(point, 2, biz), 19, biz))).toEqual(list(point))
    const gone = withTargetRank(withTargetRank(point, 1, biz), null, biz)
    expect(gone.rank).toBeNull()
    expect(list(gone)).toEqual(["1 A", "2 B", "3 C"])
  })

  it("adds the business from its profile when it wasn't listed, and makes a failed point a searched one", () => {
    const failed: GridPoint = { ...point, status: "FAILED", rank: null, top: [t(1, "A"), t(2, "B")] }
    const next = withTargetRank(failed, 2, biz)
    expect(next.status).toBe("SUCCEEDED")
    expect(next.top).toContainEqual({ rank: 2, title: "You", rating: 4.3, reviewCount: 27, isTarget: true })
    expect(list(next)).toEqual(["1 A", "2 You", "3 B"])
  })
})

describe("withResultRank (the team typing a rank in the Maps results at the business)", () => {
  const vis = facts.visibility!
  const biz = facts.business as unknown as Business
  const list = (v: typeof vis) => mapsResults({ ...facts, visibility: v } as Facts).map((r) => `${r.rank} ${r.title}`)

  it("moves a competitor, the others making room, and the business's own rank follows its row", () => {
    const next = withResultRank(vis, 3, 1, biz)
    expect(list(next)).toEqual(["1 Capitol", "2 Prairie", "3 Harbor Lane", "4 Third Street", "5 Old Mill"])
    expect(next.rank).toBe(3)
  })

  it("moves the business, and takes it out of the results for not ranked", () => {
    const down = withResultRank(vis, 1, 4, biz)
    expect(list(down)).toEqual(["1 Prairie", "2 Third Street", "3 Capitol", "4 Harbor Lane", "5 Old Mill"])
    expect(down.rank).toBe(4)
    const gone = withResultRank(vis, 1, null, biz)
    expect(gone.rank).toBeNull()
    expect(list(gone)).toEqual(["1 Prairie", "2 Third Street", "3 Capitol", "4 Old Mill"])
  })

  it("adds the business from its profile when it isn't listed, and refuses a rank that isn't a whole number from 1", () => {
    const gone = withResultRank(vis, 1, null, biz)
    const back = withResultRank(gone, -1, 2, biz)
    expect(list(back)).toEqual(["1 Prairie", "2 Harbor Lane", "3 Third Street", "4 Capitol", "5 Old Mill"])
    expect(back.results.find((r) => r.isTarget)?.title).toBe("Harbor Lane")
    expect(() => withResultRank(vis, 0, 0, biz)).toThrow()
    expect(() => withResultRank(vis, 0, null, biz)).toThrow()
  })
})
