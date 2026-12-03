import { routing, type Locale } from "@/i18n/routing"

/**
 * The visitor's EXPLICIT language choice: written only by the language switcher
 * and by signing up on a localised page — never by merely visiting a URL.
 *
 * It replaces next-intl's NEXT_LOCALE cookie (disabled in i18n/routing.ts),
 * which re-wrote itself to whatever locale the last visited URL had. One click
 * on an /es/ link — a Spanish marketing page, a shared link — pinned that
 * browser to Spanish for every later visit, which is how US and Brazilian
 * visitors kept landing on the Spanish signup.
 */
export const LOCALE_PREF_COOKIE = "fs_locale"

export function isSupportedLocale(v: string | null | undefined): v is Locale {
  return !!v && (routing.locales as readonly string[]).includes(v)
}

/**
 * The browser's FIRST language, if we support it — else English. Never a
 * second or third choice: "pt-BR, pt, es" is a Portuguese speaker, and handing
 * them Spanish because it appears further down their list is exactly the bug.
 */
export function localeFromAcceptLanguage(header: string | null | undefined): Locale {
  const first = header?.split(",")[0]?.split(";")[0]?.trim().toLowerCase().split(/[-_]/)[0] ?? ""
  return isSupportedLocale(first) ? first : routing.defaultLocale
}

/**
 * "/pt/signup" → "/signup": a language prefix this app does not serve, so the
 * page is shown in a language it does have instead of 404ing. Null when the
 * first segment is not a language code (a real route) or is one we support.
 */
export function stripUnsupportedLocale(pathname: string): string | null {
  // A 2-letter language, optionally with a region or script (pt, pt-BR, es-419,
  // zh-Hant). Not 3-letter codes or free-form subtags: "/otp-login" is a page,
  // though "otp" is a language code and "-login" parses as a subtag.
  const m = /^\/([a-z]{2}(?:[-_](?:[a-z]{2}|\d{3}|[a-z]{4}))?)(\/.*)?$/i.exec(pathname)
  if (!m) return null
  const code = m[1]!.replace("_", "-")
  if (isSupportedLocale(code.toLowerCase())) return null // next-intl handles /ES/ etc.
  let name: string | undefined
  try {
    name = new Intl.DisplayNames(["en"], { type: "language" }).of(code)
  } catch {
    return null
  }
  // DisplayNames echoes back codes it doesn't know: then it's not a language.
  if (!name || name.toLowerCase() === code.toLowerCase()) return null
  return m[2] || "/"
}

/** Remember an explicit choice for a year (client only). */
export function rememberLocale(locale: Locale): void {
  try {
    const secure = window.location.protocol === "https:" ? "; secure" : ""
    document.cookie = `${LOCALE_PREF_COOKIE}=${locale}; path=/; max-age=${365 * 24 * 60 * 60}; samesite=lax${secure}`
  } catch {
    /* cookies blocked: the URL prefix still carries the language */
  }
}
