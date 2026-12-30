import { describe, expect, it } from "vitest"
import { ago, queueProgress } from "./queue-panel"
import { inQueue } from "@/lib/report-builder"

describe("report queue", () => {
  it("counts failed checks as finished", () => {
    expect(queueProgress({ runs: { gbp: "done", maps: "failed", aeo: "running", serp: "waiting" } })).toEqual({ total: 4, settled: 2, failed: 1 })
  })
  it("is in the queue until it's finished", () => {
    expect([inQueue({}), inQueue({ queue: { addedAt: "x" } }), inQueue({ queue: { addedAt: "x", finishedAt: "y" } })]).toEqual([false, true, false])
  })
  it("says how long ago", () => {
    const now = Date.parse("2026-12-30T12:00:00Z")
    expect([ago("2026-12-30T11:59:40Z", now), ago("2026-12-30T11:48:00Z", now), ago("2026-12-30T10:30:00Z", now)]).toEqual(["just now", "12 min ago", "1 h 30 min ago"])
  })
})
