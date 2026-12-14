import { describe, expect, it, vi } from "vitest"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import fixture from "@/lib/demo/maps-audit.fixture.json"
import type { GbpAuditResponse } from "@/lib/gbp-audit"
import { FigureProvider, InlineEditProvider, setIn } from "./inline-edit"
import { ReportHero, ReportSections, TABS } from "./report"

// The report renders outside Next here: no locale router, no message catalogue. (vi.mock is hoisted above the imports.)
vi.mock("@/i18n/navigation", () => ({ Link: (p: object) => createElement("a", p), usePathname: () => "/", useRouter: () => ({}), redirect: () => {}, getPathname: () => "/" }))
vi.mock("next-intl", () => ({ useTranslations: () => (k: string) => k, useLocale: () => "en" }))

// The demo's audit: every section of a real one, scored by the backend.
const data = { audit: { id: "a", status: "COMPLETED", createdAt: fixture.facts.fetchedAt }, previous: null, others: [], ...fixture } as unknown as GbpAuditResponse

// An AI plan of the stored shape, with a solution and a ready-to-paste part.
const aiPlan = {
  version: 2,
  generatedAt: "2026-12-01T00:00:00.000Z",
  locale: "en",
  model: "m",
  summary: "Fix the description first.",
  tasks: [
    {
      id: "description_optimisation",
      group: "profile",
      title: "Description check",
      what: "Write a description",
      checks: [],
      status: "fail",
      found: "Too short",
      solution: { priority: "high", why: "Why.", steps: ["Write it.", "Paste it."], effort: "15 minutes", impact: "high", impactNote: "More searches.", paste: [{ kind: "description", label: "Description", text: "We fix bikes." }] },
    },
  ],
  suggestions: { reviewReplies: [{ author: "Ann", rating: 2, review: "Slow.", reply: "Sorry." }], description: { text: "We fix bikes.", why: "Names the town." }, keywordStrategy: null, attributes: [] },
}

const draw = (save: ((path: (string | number)[], value: unknown) => Promise<void>) | null, tab: (typeof TABS)[number]["key"], d: GbpAuditResponse = data, text: Record<string, string> = {}) =>
  renderToStaticMarkup(
    createElement(
      InlineEditProvider,
      { value: save },
      createElement(
        FigureProvider,
        { value: text },
        createElement(ReportHero, { data: d }),
        createElement(ReportSections, { data: d, tab, printAll: false, onOpen: () => {} }),
      ),
    ),
  )

describe("inline editing in the Maps audit report", () => {
  it("changes nothing for anyone not editing: no outlines, no buttons", () => {
    for (const t of TABS) {
      const html = draw(null, t.key)
      expect(html, t.key).not.toContain("Click to edit")
      // The add and remove buttons' own styling.
      expect(html, t.key).not.toMatch(/border-brand\/60|hover:bg-red-500\/10/)
    }
  })

  it("outlines the audit's values on every data tab while editing", () => {
    const save = async () => {}
    const counts = Object.fromEntries(TABS.map((t) => [t.key, (draw(save, t.key).match(/title="Click to edit"/g) ?? []).length]))
    for (const tab of ["overview", "profile", "reviews", "rankings", "website", "citations"] as const) expect(counts[tab], tab).toBeGreaterThan(5)
  })

  it("outlines what the report works out too: scores, checks, the plan and the AI plan", () => {
    const save = async () => {}
    const withPlan = { ...data, aiPlan } as unknown as GbpAuditResponse
    for (const tab of ["plan", "ai-plan"] as const) expect((draw(save, tab, withPlan).match(/title="Click to edit"/g) ?? []).length, tab).toBeGreaterThan(5)
    // Without editing, the AI plan reads as before.
    expect(draw(null, "ai-plan", withPlan)).not.toMatch(/Click to edit|border-brand\/60|hover:bg-red-500\/10/)
  })

  it("shows a figure the team typed in place of the worked-out one, to everyone", () => {
    const worked = draw(null, "overview")
    const typed = draw(null, "overview", data, { "overview.issues": "Seventeen", "h2h.gap.0": "A typed gap." })
    expect(worked).not.toContain("Seventeen")
    expect(typed).toContain("Seventeen")
    expect(typed).toContain("A typed gap.")
    expect(typed).not.toContain("Click to edit")
  })

  it("replaces one value deep in a section, leaving the rest as they were", () => {
    const section = { items: [{ text: "a", n: 1 }, { text: "b", n: 2 }], requested: 2 }
    const next = setIn(section, ["items", 1, "text"], "c") as typeof section
    expect(next).toEqual({ items: [{ text: "a", n: 1 }, { text: "c", n: 2 }], requested: 2 })
    expect(next.items[0]).toBe(section.items[0])
    expect(section.items[1]!.text).toBe("b")
  })
})
