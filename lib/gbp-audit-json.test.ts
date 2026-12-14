import { describe, expect, it } from "vitest"
import type { AiPlan, GbpAuditResponse } from "@/lib/gbp-audit"
import { AUDIT_JSON_FORMAT, auditCopyJson } from "@/lib/gbp-audit-json"
import { routeDemo } from "@/lib/demo/index"
import { mapsAuditDemo } from "@/lib/demo/maps-audit"

// The demo audit: a real, full Google Maps audit (facts + report).
const demo = () => {
  const r = routeDemo("/api/gbp-audit", mapsAuditDemo, "/api/gbp-audit/demo", "GET")
  if (!r || r.error) throw new Error("expected data")
  return r.data as GbpAuditResponse
}
const meta = { exportedAt: "2026-12-11T00:00:00.000Z", reportUrl: "https://app.example/r" }

describe("Copy JSON (auditCopyJson)", () => {
  const data = demo()
  const json = auditCopyJson(data, meta)

  it("is the versioned format, with the business, scores and every check", () => {
    expect(json.format).toBe(AUDIT_JSON_FORMAT)
    expect(json.business!.name).toBe(data.facts!.business.name)
    expect(json.business!.descriptionLength).toBe(data.facts!.business.description?.length ?? 0)
    expect(json.scores!.overall).toBe(data.report!.score)
    expect(json.checks).toHaveLength(data.report!.checks.length)
    expect(json.checks.every((c) => typeof c.found === "string" && typeof c.why === "string")).toBe(true)
  })

  it("reads the rank grid as a size × size matrix of positions", () => {
    const grid = data.facts!.grid!
    expect(json.rankGrid!.ranks).toHaveLength(grid.gridSize)
    expect(json.rankGrid!.ranks.every((row) => row.length === grid.gridSize)).toBe(true)
    const p = grid.points[0]!
    expect(json.rankGrid!.ranks[p.row]![p.col]).toBe(p.rank)
  })

  it("lists the competitors without the business itself, and every review", () => {
    expect(json.competitors!.items.some((c) => c.name === data.facts!.business.name)).toBe(false)
    expect(json.reviews.items).toHaveLength(data.facts!.reviews?.items.length ?? 0)
  })

  it("carries the AI plan, its ready-to-paste part included, and is null without one", () => {
    expect(json.aiPlan).toBeNull()
    const aiPlan: AiPlan = {
      version: 2,
      generatedAt: meta.exportedAt,
      locale: "en",
      model: "deepseek-chat",
      summary: "Fix the description first.",
      tasks: [{ id: "phone", title: "Phone number check", what: "", checks: ["phone"], status: "pass", found: "Listed", solution: null }],
      suggestions: { reviewReplies: [], description: { text: "New text.", why: "Names the town." }, keywordStrategy: null, attributes: [] },
    }
    const withPlan = auditCopyJson({ ...data, aiPlan }, meta)
    expect(withPlan.aiPlan).toEqual({
      generatedAt: meta.exportedAt,
      summary: "Fix the description first.",
      readyToPaste: aiPlan.suggestions,
      tasks: [{ id: "phone", title: "Phone number check", status: "pass", found: "Listed" }],
    })
  })
})
