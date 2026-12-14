import { describe, expect, it } from "vitest"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import fixture from "@/lib/demo/maps-audit.fixture.json"
import type { Facts } from "@/lib/gbp-audit"
import { changed, SECTIONS, SectionForm } from "./edit-facts"

// A full audit as the backend stores it (the demo's fixture): every section it has.
const facts = fixture.facts as unknown as Facts
const draw = (key: (typeof SECTIONS)[number]["key"], value: unknown) =>
  renderToStaticMarkup(createElement(SectionForm, { field: SECTIONS.find((s) => s.key === key)!.field, value, onChange: () => {} }))

describe("the audit data editor", () => {
  it("draws every section of a real audit, every list row and nested field included", () => {
    for (const s of SECTIONS) {
      expect(facts[s.key], s.key).toBeDefined()
      const html = draw(s.key, facts[s.key])
      expect(html, s.key).not.toMatch(/Not set|Not collected/)
      expect(html.length, s.key).toBeGreaterThan(200)
    }
  })

  it("offers to add a section the audit has no data for, but not one only a run can make", () => {
    expect(draw("website", null)).toContain("Add")
    expect(draw("commercialRanks", undefined)).toContain("Add")
    expect(draw("grid", null)).toContain("Not collected")
  })

  it("counts absent and null as the same, so an old audit doesn't open with unsaved changes", () => {
    expect(changed({ ...facts, posts: undefined }, { ...facts, posts: null }, "posts")).toBe(false)
    expect(changed({ ...facts, notes: ["x"] }, facts, "notes")).toBe(true)
  })
})
