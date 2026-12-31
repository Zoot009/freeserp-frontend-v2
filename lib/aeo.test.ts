import { describe, expect, it } from "vitest"
import { askedFewer, questionsOf, type VisibilitySummary } from "./aeo"

const engine = (id: string, count: number) =>
  ({ engine: id, status: "done", questions: Array.from({ length: count }, (_, i) => ({ question: `q${i}`, cited: [] })) }) as VisibilitySummary

describe("an engine asked fewer questions", () => {
  it("doesn't shorten the report, even when it comes first, and is named", () => {
    const measured = [engine("claude", 5), engine("gemini", 10)]
    expect(questionsOf(measured)).toHaveLength(10)
    expect(askedFewer(measured)).toBe(" Claude was asked the first 5.")
  })

  it("isn't mentioned when every engine got the same questions", () => {
    expect(askedFewer([engine("chatgpt", 10), engine("gemini", 10)])).toBe("")
    expect(askedFewer([engine("claude", 5)])).toBe("")
  })
})
