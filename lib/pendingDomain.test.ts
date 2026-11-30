import { describe, it, expect } from "vitest"
import { parsePendingKeyword } from "./pendingDomain"

// The fs_pending_keyword cookie is editable by anyone, and whatever it holds is
// sent to the add-keywords API, so only a plausible keyword gets through.
describe("parsePendingKeyword", () => {
  it("keeps a valid keyword, tidied", () => {
    expect(parsePendingKeyword(JSON.stringify({ keyword: "  dentist   in Mumbai ", location: "IN", device: "mobile" }))).toEqual({
      keyword: "dentist in Mumbai",
      location: "in",
      device: "mobile",
    })
  })

  it("defaults an unknown device to desktop", () => {
    expect(parsePendingKeyword(JSON.stringify({ keyword: "seo", location: "us", device: "tv" }))?.device).toBe("desktop")
  })

  it("rejects missing, oversized or malformed values", () => {
    expect(parsePendingKeyword(null)).toBeNull()
    expect(parsePendingKeyword("not json")).toBeNull()
    expect(parsePendingKeyword(JSON.stringify({ keyword: "", location: "us" }))).toBeNull()
    expect(parsePendingKeyword(JSON.stringify({ keyword: "x".repeat(201), location: "us" }))).toBeNull()
    expect(parsePendingKeyword(JSON.stringify({ keyword: "seo", location: "united states" }))).toBeNull()
    expect(parsePendingKeyword(JSON.stringify({ keyword: "seo" }))).toBeNull()
  })
})
