"use client"

// Reads the domain a visitor previewed on the marketing site's landing page, so
// their first project is already named after it instead of being an empty
// dashboard.
//
// Written by freeserp-v2/lib/landing/pendingDomain.ts. The cookie NAME and the
// localhost/production domain-scoping rules must stay in sync between the two
// files — they are separate deployments and cannot share a module.
//
// The value is UNTRUSTED: it is a cookie, editable by anyone. It is re-validated
// here before use, and the backend validates again on create.

const COOKIE = "fs_pending_domain"

/** Query-string fallback for visitors who block cookies (the signup CTA carries it). */
const QUERY_PARAM = "domain"

/**
 * Same normalization the landing page applies, repeated because the two apps are
 * separate deployments. Returns null for anything that isn't a plausible host,
 * so a tampered or stale cookie is ignored rather than creating a junk project.
 */
export function normalizeDomain(raw: string): string | null {
  let s = raw.trim().toLowerCase()
  if (!s) return null

  s = s.replace(/^[a-z][a-z0-9+.-]*:\/\//, "")
  s = s.replace(/^[^@/]*@/, "")
  s = s.split(/[/?#]/)[0] ?? ""
  s = s.split(":")[0] ?? ""
  s = s.replace(/^www\./, "")
  s = s.replace(/\.+$/, "")

  if (s.length > 253) return null
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(s)) return null
  return s
}

function readCookie(name = COOKIE): string | null {
  try {
    const match = document.cookie.match(new RegExp(`(?:^|;\\s*)${name}=([^;]*)`))
    return match?.[1] ? decodeURIComponent(match[1]) : null
  } catch {
    return null
  }
}

/**
 * The pending domain, from the cookie or (if cookies are blocked) the `?domain=`
 * the landing page's signup CTA appends. Null when there's nothing usable.
 */
export function readPendingDomain(): string | null {
  if (typeof document === "undefined") return null

  const fromCookie = readCookie()
  if (fromCookie) {
    const normalized = normalizeDomain(fromCookie)
    if (normalized) return normalized
  }

  try {
    const fromQuery = new URLSearchParams(window.location.search).get(QUERY_PARAM)
    if (fromQuery) return normalizeDomain(fromQuery)
  } catch {
    /* ignore */
  }
  return null
}

/**
 * Expire the cookie. Cleared on BOTH scopes because we can't know which one the
 * landing page used — production writes it on `.freeserp.com`, local dev writes
 * it host-only, and deleting a cookie requires matching its domain attribute.
 * Clearing the wrong one is a no-op, so doing both is safe.
 */
export function clearPendingDomain(name = COOKIE): void {
  if (typeof document === "undefined") return
  try {
    const expire = `${name}=; path=/; max-age=0; samesite=lax`
    document.cookie = expire
    const host = window.location.hostname
    if (host === "freeserp.com" || host.endsWith(".freeserp.com")) {
      document.cookie = `${expire}; domain=.freeserp.com`
    }
  } catch {
    /* ignore */
  }
}

/**
 * Host-only (no `domain=` attribute) — this is the app's own origin and the
 * value never needs to travel back to the marketing site.
 */
function writeCookie(name: string, value: string): void {
  if (typeof document === "undefined") return
  try {
    const parts = [
      `${name}=${encodeURIComponent(value)}`,
      "path=/",
      `max-age=${30 * 24 * 60 * 60}`,
      "samesite=lax",
    ]
    if (window.location.protocol === "https:") parts.push("secure")
    document.cookie = parts.join("; ")
  } catch {
    /* ignore */
  }
}

// ── The keyword checked alongside that domain ──────────────────────────────
// "Track this keyword free" on the marketing checker carries the keyword too, so
// the first project starts tracking it. Same cookie rules as the domain; written
// by savePendingKeyword in freeserp-v2/lib/landing/pendingDomain.ts.

const KEYWORD_COOKIE = "fs_pending_keyword"

/**
 * Most keywords one handoff carries. Each becomes a tracked keyword with a
 * rank check, so a long list would quietly spend a new account's credits.
 * ponytail: matches AUTO_TRACK_MAX in create-project-modal; raise both together.
 */
export const PENDING_KEYWORDS_MAX = 10

export interface PendingKeyword {
  /** One or more, de-duplicated, in the order given. */
  keywords: string[]
  /** Country code, the same value the add-keywords API takes as `location`. */
  location: string
  device: "desktop" | "mobile"
}

/** Trim, collapse whitespace, drop control chars; null if empty or oversized. */
function cleanKeyword(raw: unknown): string | null {
  if (typeof raw !== "string") return null
  // eslint-disable-next-line no-control-regex
  const k = raw.replace(/[\u0000-\u001f\u007f]/g, " ").trim().replace(/\s+/g, " ")
  return k && k.length <= 200 ? k : null
}

function cleanKeywords(list: unknown[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of list) {
    const k = cleanKeyword(raw)
    if (!k || seen.has(k.toLowerCase())) continue
    seen.add(k.toLowerCase())
    out.push(k)
    if (out.length === PENDING_KEYWORDS_MAX) break
  }
  return out
}

/**
 * Null unless the value is plausible: the cookie is as untrusted as the domain
 * one. Accepts `{ keywords: [...] }` and the single `{ keyword }` shape that the
 * marketing site's cookie and the account's saved signup keyword still use.
 */
export function toPendingKeyword(v: unknown): PendingKeyword | null {
  if (!v || typeof v !== "object") return null
  const o = v as { keyword?: unknown; keywords?: unknown; location?: unknown; device?: unknown }
  const keywords = cleanKeywords(Array.isArray(o.keywords) ? o.keywords : [o.keyword])
  const location = typeof o.location === "string" ? o.location.trim().toLowerCase() : ""
  if (!keywords.length || !/^[a-z]{2,8}$/.test(location)) return null
  return { keywords, location, device: o.device === "mobile" ? "mobile" : "desktop" }
}

export function parsePendingKeyword(raw: string | null): PendingKeyword | null {
  if (!raw) return null
  try {
    return toPendingKeyword(JSON.parse(raw))
  } catch {
    return null
  }
}

export function readPendingKeyword(): PendingKeyword | null {
  if (typeof document === "undefined") return null
  return parsePendingKeyword(readCookie(KEYWORD_COOKIE))
}

/** The add-keywords API body items, each in the handoff's country and device. */
export function keywordItems(p: PendingKeyword, keywords = p.keywords) {
  return keywords.map((keyword) => ({ keyword, location: p.location, device: p.device }))
}

/**
 * What a marketing-site link handed over in its query string. Supported:
 *   domain | url | website   the site (any URL form; normalised to a host)
 *   keyword | keywords       repeatable, and each may be a comma/newline list
 *   country | location       country code, default "us" (the API's default)
 *   device                   desktop | mobile
 * Everything is validated; anything implausible is dropped, never guessed at.
 */
export function pendingFromParams(params: URLSearchParams): { domain: string | null; keyword: PendingKeyword | null } {
  const rawDomain = params.get("domain") || params.get("url") || params.get("website") || ""
  const keywords = [...params.getAll("keyword"), ...params.getAll("keywords")].flatMap((v) => v.split(/[,\n]/))
  return {
    domain: rawDomain ? normalizeDomain(rawDomain) : null,
    keyword: keywords.length
      ? toPendingKeyword({
          keywords,
          location: params.get("country") || params.get("location") || "us",
          device: params.get("device"),
        })
      : null,
  }
}

/**
 * Save a marketing link's site / keywords as cookies on this origin, so they
 * survive the rest of sign-up: email verification, OAuth redirects, /flow and
 * page refreshes. Called by the signup and login pages. Only overwrites what the
 * link actually carries, so a bare /signup never wipes an earlier handoff.
 */
export function capturePendingFromUrl(params: URLSearchParams): void {
  const { domain, keyword } = pendingFromParams(params)
  if (domain) writeCookie(COOKIE, domain)
  if (keyword) writeCookie(KEYWORD_COOKIE, JSON.stringify(keyword))
}

/** Used up (project created / keywords tracked) or dismissed. */
export function clearPendingHandoff(): void {
  clearPendingDomain()
  clearPendingKeyword()
}

/** Something from the marketing site is still waiting to become a project. */
export function hasPendingHandoff(): boolean {
  return !!(readPendingDomain() || readPendingKeyword())
}

export function clearPendingKeyword(): void {
  clearPendingDomain(KEYWORD_COOKIE)
}

/** Project name derived from a domain: "seoptimer.com" -> "seoptimer". */
export function projectNameFor(domain: string): string {
  return domain.split(".")[0] || domain
}

/**
 * Save the site / keyword they arrived with to the account (first value wins),
 * so the activation emails can name them and the first-check form can prefill
 * them on another device. Leaves the cookies alone: the projects page still
 * consumes them here. Best-effort.
 */
export async function saveSignupIntent(post: (path: string, body: unknown) => Promise<unknown>): Promise<void> {
  const domain = readPendingDomain()
  if (!domain) return
  const kw = readPendingKeyword()
  // The account stores one keyword (for the activation emails); the full list
  // stays in the cookie for this browser's first project.
  await post("/api/me/signup-intent", {
    domain,
    ...(kw ? { keyword: kw.keywords[0], location: kw.location, device: kw.device } : {}),
  }).catch(() => undefined)
}
