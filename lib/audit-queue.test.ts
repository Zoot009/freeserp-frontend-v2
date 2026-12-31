import { describe, expect, it } from "vitest"
import { nameOf, phaseOf, resultOf } from "./audit-queue"

describe("audit queue", () => {
  it("says what a running audit is doing", () => {
    expect([
      phaseOf("aeo", undefined),
      phaseOf("aeo", { status: "QUEUED" }),
      phaseOf("aeo", { status: "CRAWLING", progress: { pages: [3, 11] } }),
      phaseOf("aeo", { status: "ANALYZING", progress: { pages: [11, 11], answers: [4, 20] } }),
      phaseOf("aeo", { status: "SCORING", progress: null }),
      phaseOf("gbp", { status: "RUNNING", progress: { step: "rankings" } }),
      phaseOf("gbp", { status: "RUNNING", progress: null }),
    ]).toEqual(["Starting", "Starting", "Reading the site: 3 of 11 pages", "Asking the AI engines: 4 of 20 answers", "Working out the scores", "Running the 3×3 rank grid", "Running"])
    expect(phaseOf("aeo", { status: "ANALYZING", progress: { choosing: "2026-12-31T12:00:00Z" } })).toContain("pick its questions")
  })
  it("says how a finished one went", () => {
    expect([resultOf("gbp", { status: "COMPLETED", score: 0 }), resultOf("aeo", { status: "COMPLETED", score: 62, geoScore: 55 }), resultOf("gbp", { status: "COMPLETED" })]).toEqual(["Score 0/100", "AEO 62 · GEO 55", "Ready"])
  })
  it("names a business by its listing, its link, or as pasted", () => {
    const url = "https://www.google.com/maps/place/Joe%27s+Caf%C3%A9/@1,2,17z"
    expect([
      nameOf("gbp", { audit: { status: "RUNNING", name: "Joe's" }, input: { url } }),
      nameOf("gbp", { input: { url } }),
      nameOf("gbp", { input: { url: "https://www.google.com/maps/place/100%+Fit/@1,2" } }),
      nameOf("gbp", { input: { url: "https://maps.app.goo.gl/abc" } }),
      nameOf("aeo", { input: { url: "https://www.example.com/" } }),
    ]).toEqual(["Joe's", "Joe's Café", "google.com/maps/place/100%+Fit/@1,2", "maps.app.goo.gl/abc", "example.com"])
  })
})
