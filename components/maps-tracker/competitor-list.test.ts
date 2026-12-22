import { describe, expect, it } from "vitest"
import { asTyped } from "./competitor-list"
import type { CompetitorRow } from "./types"

const row = (key: string, solv: number, arp: number, isTarget = false) => ({ key, solv, arp, visibility: 50, isTarget }) as CompetitorRow

describe("the competitor list with typed figures", () => {
  const rows = [row("a", 100, 1.4), row("b", 22, 8.8), row("you", 22, 9, true), row("c", 11, 7.8)]

  it("keeps the server's rows when nothing was typed over them", () => {
    expect(asTyped(rows, null, "kw:cmp")).toBe(rows)
    expect(asTyped(rows, { "kw:headline": "x" }, "kw:cmp")).toBe(rows)
  })

  it("moves a business by what was typed for it: top-3 share first, then average rank", () => {
    expect(asTyped(rows, { "kw:cmp:you:top3": "50%" }, "kw:cmp").map((r) => r.key)).toEqual(["a", "you", "b", "c"])
    const byRank = asTyped(rows, { "kw:cmp:you:arp": "2.5" }, "kw:cmp")
    expect(byRank.map((r) => r.key)).toEqual(["a", "you", "b", "c"])
    expect(byRank[1]!.arp).toBe(2.5)
    expect(asTyped(rows, { "kw:cmp:a:top3": "0%" }, "kw:cmp").map((r) => r.key)).toEqual(["b", "you", "c", "a"])
  })
})
