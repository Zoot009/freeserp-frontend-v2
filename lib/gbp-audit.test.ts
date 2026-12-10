import { describe, expect, it } from "vitest"
import { bestOf, contenders, findLeaderboardRow, gaps, minutesOf, rivalGrid, type Facts, type Grid } from "@/lib/gbp-audit"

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
