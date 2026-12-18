import { describe, expect, it } from "vitest"
import {
  bestOf,
  contenders,
  findLeaderboardRow,
  gaps,
  mapsResults,
  minutesOf,
  rivalGrid,
  rivalGridInStep,
  shiftPos,
  shiftedRank,
  withRankChecks,
  withRanksShifted,
  withPinInStep,
  withPointRowRank,
  withResultRank,
  withTargetRank,
  withoutResult,
  type Business,
  type Facts,
  type Grid,
  type GridPoint,
  type LeaderboardRow,
  type Report,
} from "@/lib/gbp-audit"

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

describe("the business's pin and the Maps results there, kept in step (one search)", () => {
  const biz = { name: "Harbor Lane", rating: 4.3, reviewCount: 41 } as unknown as Business
  const r = (rank: number, title: string, isTarget = false) => ({ ...row(rank, title, 10, 4.5, isTarget) })
  // Not in the top 20 at its own pin: "20+".
  const vis = { keyword: "coffee", lat: 0, lng: 0, depth: 20, rank: null, results: [r(1, "Prairie"), r(2, "Third Street"), r(3, "Capitol"), r(4, "Old Mill"), r(5, "Bean")] }
  const point = (row: number, col: number, rank: number | null, top: GridPoint["top"]): GridPoint => ({ row, col, lat: 0, lng: 0, isCenter: row === 1 && col === 1, status: "SUCCEEDED", rank, top })
  const t = (rank: number, title: string, isTarget = false) => ({ rank, title, rating: 4.5, reviewCount: 10, isTarget })
  const grid = {
    keyword: "coffee", gridSize: 3, depth: 20,
    points: [point(0, 0, 2, [t(1, "Prairie"), t(2, "Harbor Lane", true), t(3, "Capitol"), t(4, "Bean")]), point(1, 1, null, [t(1, "Prairie"), t(2, "Third Street"), t(3, "Capitol")])],
    metrics: {},
  } as unknown as Grid
  const facts = { business: biz, visibility: vis, grid } as unknown as Facts
  const names = (top: { rank: number; title: string }[]) => top.map((x) => `${x.rank} ${x.title}`)

  it("a pin edited from 20+ to #3 moves the business to #3 in the results, and the pin's own list follows", () => {
    const center = withTargetRank(grid.points[1], 3, biz)
    const sent = withPinInStep(facts, "grid", { ...grid, points: [grid.points[0], center] })
    expect(sent.visibility?.rank).toBe(3)
    expect(names(sent.visibility!.results)).toEqual(["1 Prairie", "2 Third Street", "3 Harbor Lane", "4 Capitol", "5 Old Mill", "6 Bean"])
    const pin = sent.grid!.points[1]
    expect(pin.rank).toBe(3)
    expect(names(pin.top)).toEqual(["1 Prairie", "2 Third Street", "3 Harbor Lane", "4 Capitol"])
    // Another point's edit leaves the results alone.
    expect(withPinInStep(facts, "grid", { ...grid, points: [withTargetRank(grid.points[0], 1, biz), grid.points[1]] }).visibility).toBeUndefined()
  })

  it("a rank typed in the results moves the pin: its colour (rank) and its list", () => {
    const sent = withPinInStep(facts, "visibility", withResultRank(vis, -1, 1, biz as Business))
    expect(sent.grid!.points[1].rank).toBe(1)
    expect(names(sent.grid!.points[1].top)).toEqual(["1 Harbor Lane", "2 Prairie", "3 Third Street", "4 Capitol"])
    // The business unmarked in the results: no longer ranked at its pin.
    const ranked = withResultRank(vis, -1, 2, biz as Business)
    const unmarked = { ...ranked, results: ranked.results.map((x) => ({ ...x, isTarget: false })) }
    expect(withPinInStep(facts, "visibility", unmarked).grid!.points[1].rank).toBeNull()
  })

  it("a result taken out closes the gap, the business coming up a place", () => {
    const ranked = withResultRank(vis, -1, 4, biz as Business)
    const out = withoutResult(ranked, 1)
    expect(names(out.results)).toEqual(["1 Prairie", "2 Capitol", "3 Harbor Lane", "4 Old Mill", "5 Bean"])
    expect(out.rank).toBe(3)
  })

  it("at any other point a competitor moved or taken out shifts the rest, the business's rank with them", () => {
    const up = withPointRowRank(grid.points[0], 2, 1)
    expect(names(up.top)).toEqual(["1 Capitol", "2 Prairie", "3 Harbor Lane", "4 Bean"])
    expect(up.rank).toBe(3)
    const out = withPointRowRank(grid.points[0], 0, null)
    expect(names(out.top)).toEqual(["1 Harbor Lane", "2 Capitol", "3 Bean"])
    expect(out.rank).toBe(1)
  })

  it("shifts a rank past the business's move, and drops it past the depth", () => {
    expect(shiftedRank(5, null, 3)).toBe(6)
    expect(shiftedRank(2, null, 3)).toBe(2)
    expect(shiftedRank(5, 2, 8)).toBe(4)
    expect(shiftedRank(20, null, 1)).toBeNull()
    expect(shiftedRank(null, null, 1)).toBeNull()
  })

  it("a competitor's grid follows: the results' rank at the pin, the business's list where it's on it, shifted elsewhere", () => {
    const g = { ...grid, points: [point(0, 0, 1, [t(1, "Harbor Lane", true), t(2, "Prairie")]), point(1, 1, 3, []), point(0, 1, 1, [t(1, "Harbor Lane", true)])] } as unknown as Grid
    const lb = { points: [{ row: 0, col: 0 }, { row: 1, col: 1 }, { row: 0, col: 1 }], rows: [] as LeaderboardRow[] }
    const scan = (ranks: Record<number, number>, isTarget = false): LeaderboardRow => ({ name: isTarget ? "Harbor Lane" : "Prairie", cid: null, placeId: null, isTarget, visibility: 50, arp: 2, ranks })
    // The scan had the business at 5, 9, 4 and Prairie at 1, 1, 2; the team has since moved the business up.
    lb.rows = [scan({ 0: 5, 1: 9, 2: 4 }, true), scan({ 0: 1, 1: 1, 2: 2 })]
    const out = rivalGridInStep(g, lb, lb.rows[1], { rank: 4, title: "Prairie" })
    expect(out.points.map((p) => p.rank)).toEqual([2, 4, 3])
    expect(out.metrics.top3Points).toBe(2)
    // Worked out again from the moved ranks, not the scan's average.
    expect(out.metrics.arp).toBe(3)
  })
})

describe("the ranking bar: every one of the business's rankings moved n places", () => {
  it("moves a position, brings not-ranked in from just past the list, and keeps to 1 and the depth", () => {
    expect(shiftPos(8, 3, 20)).toBe(5)
    expect(shiftPos(null, 3, 20)).toBe(18)
    expect(shiftPos(2, 5, 20)).toBe(1)
    expect(shiftPos(19, -3, 20)).toBeNull()
    expect(shiftPos(null, -3, 20)).toBeNull()
  })

  it("moves the audit's grid, the Maps results at the pin with it, and the buying-intent searches; the grid's numbers follow", () => {
    const biz = { name: "Harbor Lane", rating: 4.3, reviewCount: 41 } as unknown as Business
    const t = (rank: number, title: string, isTarget = false) => ({ rank, title, rating: 4.5, reviewCount: 10, isTarget })
    const r = (rank: number, title: string, isTarget = false) => row(rank, title, 10, 4.5, isTarget)
    const point = (row: number, col: number, rank: number | null, top: GridPoint["top"], status: GridPoint["status"] = "SUCCEEDED"): GridPoint => ({ row, col, lat: 0, lng: 0, isCenter: row === 1 && col === 1, status, rank, top })
    const facts = {
      business: biz,
      visibility: { keyword: "coffee", lat: 0, lng: 0, depth: 20, rank: 4, results: [r(1, "Prairie"), r(2, "Third Street"), r(3, "Capitol"), r(4, "Harbor Lane", true), r(5, "Bean")] },
      grid: {
        keyword: "coffee", gridSize: 3, depth: 20,
        points: [point(0, 0, null, [t(1, "Prairie")]), point(1, 1, 4, [t(1, "Prairie"), t(2, "Third Street"), t(3, "Capitol"), t(4, "Harbor Lane", true)]), point(0, 1, null, [], "FAILED")],
        metrics: {},
      },
      commercialRanks: [{ keyword: "coffee near me", rank: 6, depth: 20, top: [] }],
    } as unknown as Facts
    const up = withRanksShifted(facts, 2)
    expect(up.grid!.points.map((p) => p.rank)).toEqual([19, 2, null])
    expect(up.grid!.points[2].status).toBe("FAILED")
    expect(up.visibility!.rank).toBe(2)
    expect(up.visibility!.results.map((x) => `${x.rank} ${x.title}`)).toEqual(["1 Prairie", "2 Harbor Lane", "3 Third Street", "4 Capitol", "5 Bean"])
    expect(up.grid!.metrics).toMatchObject({ foundPoints: 2, scoredPoints: 2, top3Points: 1 })
    expect(up.commercialRanks![0].rank).toBe(4)
    expect(withRanksShifted(facts, 0)).toBe(facts)
  })
  it("works out the ranking checks again, and the profile health score with them; a typed score moves as much", () => {
    const biz = { name: "Harbor Lane", rating: 4.3, reviewCount: 41 } as unknown as Business
    const point = (row: number, col: number, rank: number | null): GridPoint => ({ row, col, lat: 0, lng: 0, isCenter: row === 1 && col === 1, status: "SUCCEEDED", rank, top: [] })
    const facts = {
      business: biz,
      visibility: { keyword: "coffee", lat: 0, lng: 0, depth: 20, rank: 4, results: [row(1, "Prairie", 9, 4.5), row(4, "Harbor Lane", 41, 4.3, true)] },
      grid: { keyword: "coffee", gridSize: 3, depth: 20, spacingMeters: 1000, points: [point(0, 0, null), point(1, 1, 4)], metrics: {} },
      commercialRanks: [{ keyword: "coffee near me", rank: 6, depth: 20, top: [] }],
    } as unknown as Facts
    const check = (id: string, category: string, status: string, weight: number) => ({ id, category, status, weight, label: id, value: "", detail: "", fix: status === "pass" ? null : `fix ${id}`, priority: "high" })
    const checks = [check("claimed", "profile", "pass", 3), check("local_rank", "visibility", "warn", 3), check("grid_coverage", "visibility", "fail", 2.5), check("commercial_rankings", "keywords", "warn", 2.5)]
    const cat = (key: string, score: number) => ({ key, label: key, score, passed: 0, warned: 0, failed: 0 })
    // As the server scores it: (100×14 + 27×11 + 50×11 + 0×30) / 66 = 34.
    const report = { score: 34, categories: [cat("profile", 100), cat("visibility", 27), cat("keywords", 50), cat("citations", 0)], checks, findings: checks.slice(1), strengths: [], plan: [] } as unknown as Report

    const up = withRankChecks(report, withRanksShifted(facts, 2))
    expect(up.checks.map((c) => c.status)).toEqual(["pass", "pass", "warn", "warn"]) // #2; top 3 at 1 of 2 points; #4
    expect(up.checks[1].value).toBe("#2 for “coffee”")
    expect(up.categories.map((c) => c.score)).toEqual([100, 77, 50, 0])
    expect(up.score).toBe(42)
    expect(up.findings.map((c) => c.id)).toEqual(["grid_coverage", "commercial_rankings"])
    expect(up.plan[2].items[0]).toMatch(/^Build prominence beyond the doorstep/)

    const down = withRankChecks(report, withRanksShifted(facts, -10))
    expect(down.checks.slice(1).map((c) => c.status)).toEqual(["fail", "fail", "fail"])
    expect(down.score).toBe(21)

    // The team typed 1: it moves with the bar, never under 0. A check they set stays as they set it.
    const typed = { ...report, score: 1 }
    expect(withRankChecks(typed, withRanksShifted(facts, 2), { score: 1 }).score).toBe(9)
    expect(withRankChecks(typed, withRanksShifted(facts, -10), { score: 1 }).score).toBe(0)
    expect(withRankChecks(report, withRanksShifted(facts, 2), { checks: { local_rank: { status: "fail" } } }).checks[1].status).toBe("fail")
  })
})
