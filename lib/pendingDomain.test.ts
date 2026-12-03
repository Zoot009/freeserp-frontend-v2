import { describe, it, expect } from "vitest"
import { normalizeDomain, parsePendingKeyword, pendingFromParams, PENDING_KEYWORDS_MAX } from "./pendingDomain"

// The create-project form's check: what it accepts must match the backend's
// createProjectSchema (tests/unit/project-domain.spec.ts there).
describe("normalizeDomain", () => {
  it("reduces pasted URLs to the host", () => {
    for (const raw of ["example.com", "https://www.Example.com/pricing?a=1", "http://example.com:8080", " www.example.com. ", "user@example.com"]) {
      expect(normalizeDomain(raw)).toBe("example.com")
    }
  })
  it("rejects what isn't a website domain", () => {
    for (const raw of ["ab", "localhost", "example", "", "exa mple.com"]) expect(normalizeDomain(raw)).toBeNull()
  })
})

// The fs_pending_keyword cookie is editable by anyone, and whatever it holds is
// sent to the add-keywords API, so only a plausible keyword gets through.
describe("parsePendingKeyword", () => {
  it("keeps a valid keyword, tidied (the marketing site's single-keyword shape)", () => {
    expect(parsePendingKeyword(JSON.stringify({ keyword: "  dentist   in Mumbai ", location: "IN", device: "mobile" }))).toEqual({
      keywords: ["dentist in Mumbai"],
      location: "in",
      device: "mobile",
    })
  })

  it("keeps a list, de-duplicated case-insensitively and capped", () => {
    const many = Array.from({ length: 15 }, (_, i) => `kw ${i}`)
    expect(parsePendingKeyword(JSON.stringify({ keywords: ["SEO", "seo", " rank\ttracker "], location: "us" }))?.keywords).toEqual(["SEO", "rank tracker"])
    expect(parsePendingKeyword(JSON.stringify({ keywords: many, location: "us" }))?.keywords).toHaveLength(PENDING_KEYWORDS_MAX)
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
    expect(parsePendingKeyword(JSON.stringify({ keywords: [1, null, {}], location: "us" }))).toBeNull()
  })
})

describe("pendingFromParams", () => {
  const from = (qs: string) => pendingFromParams(new URLSearchParams(qs))

  it("reads a keyword with no domain (the homepage hero link), defaulting the country", () => {
    expect(from("keyword=plumber%20london")).toEqual({
      domain: null,
      keyword: { keywords: ["plumber london"], location: "us", device: "desktop" },
    })
  })

  it("reads domain, several keywords, country and device", () => {
    expect(from("url=https://www.Example.com/pricing&keyword=a&keyword=b&keywords=c,%20d%0Ae&country=GB&device=mobile")).toEqual({
      domain: "example.com",
      keyword: { keywords: ["a", "b", "c", "d", "e"], location: "gb", device: "mobile" },
    })
  })

  it("drops what isn't plausible instead of guessing", () => {
    expect(from("domain=javascript:alert(1)&keyword=seo&country=<script>")).toEqual({ domain: null, keyword: null })
    expect(from("domain=example.com&keyword=%20,%20")).toEqual({ domain: "example.com", keyword: null })
  })
})
