import { describe, it, expect } from "vitest"
import { scrubUrl } from "./replay"
import { endpointPattern } from "./analytics"

// Recordings keep the page URL (rrweb Meta events): secrets in it must not survive.
describe("scrubUrl", () => {
  it("redacts secret-looking query params and OAuth fragments", () => {
    const out = scrubUrl("https://app.freeserp.com/reset-password?token=abc123&email=a%40b.com&api_key=k9&next=%2Fdashboard#access_token=xyz")
    expect(out).not.toContain("abc123")
    expect(out).not.toContain("a%40b.com")
    expect(out).not.toContain("xyz")
    expect(out).not.toContain("k9")
    expect(out).toContain("next=%2Fdashboard")
  })
  it("leaves ordinary URLs alone", () => {
    expect(scrubUrl("https://app.freeserp.com/signup?keyword=seo&utm_source=google")).toBe(
      "https://app.freeserp.com/signup?keyword=seo&utm_source=google",
    )
  })
})

// api_error events group by endpoint, not by every project / keyword id.
describe("endpointPattern", () => {
  it("replaces id segments and drops the query", () => {
    expect(endpointPattern("/api/projects/cmf3x9a2b0001/keywords?page=2")).toBe("/api/projects/:id/keywords")
    expect(endpointPattern("/api/keyword-magic")).toBe("/api/keyword-magic")
    expect(endpointPattern("/api/youtube/42/keywords")).toBe("/api/youtube/42/keywords")
  })
})
