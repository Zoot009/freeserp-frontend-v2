import { describe, it, expect } from "vitest"
import { localeFromAcceptLanguage, stripUnsupportedLocale } from "./locale"

describe("localeFromAcceptLanguage", () => {
  it("uses the browser's first language when supported", () => {
    expect(localeFromAcceptLanguage("es-US,en-US;q=0.9")).toBe("es")
    expect(localeFromAcceptLanguage("fr-CA,fr;q=0.9")).toBe("fr")
    expect(localeFromAcceptLanguage("de")).toBe("de")
  })
  it("falls back to English, never to a lower-ranked language", () => {
    expect(localeFromAcceptLanguage("pt-BR,pt;q=0.9,es;q=0.8")).toBe("en")
    expect(localeFromAcceptLanguage("en-US,es;q=0.9")).toBe("en")
    expect(localeFromAcceptLanguage("it-IT")).toBe("en")
    expect(localeFromAcceptLanguage("*")).toBe("en")
    expect(localeFromAcceptLanguage(null)).toBe("en")
  })
})

describe("stripUnsupportedLocale", () => {
  it("strips language prefixes we don't serve", () => {
    expect(stripUnsupportedLocale("/pt/signup")).toBe("/signup")
    expect(stripUnsupportedLocale("/pt-BR/dashboard/projects")).toBe("/dashboard/projects")
    expect(stripUnsupportedLocale("/it")).toBe("/")
  })
  it("leaves supported locales and real routes alone", () => {
    for (const p of ["/es/signup", "/ES/signup", "/dashboard", "/flow", "/login", "/otp-login", "/share/x", "/", "/zz/x"]) {
      expect(stripUnsupportedLocale(p)).toBeNull()
    }
  })
})
