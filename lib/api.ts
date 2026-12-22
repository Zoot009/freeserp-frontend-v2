// Central API client for the freeserp v2 backend.
// Talks to v2 endpoints, attaches the access token, and transparently rotates
// the refresh token on 401. Designed to be called from React via hooks or
// directly from server components.

import axios, { type AxiosResponse } from "axios"
import { demoResponse } from "@/lib/demo"

export const API_BASE =
  typeof window === "undefined"
    ? process.env.BACKEND_URL || process.env.NEXT_PUBLIC_API_URL || "http://localhost:3003"
    : process.env.NEXT_PUBLIC_API_URL || ""

const ACCESS_TOKEN_KEY = "freeserp:access_token"

// Hard ceiling on any single request so a hung connection can never leave the
// app stuck on a loading screen — axios has no default timeout.
const REQUEST_TIMEOUT_MS = 20_000

let inMemoryAccessToken: string | null = null
let refreshPromise: Promise<string | null> | null = null

const listeners = new Set<(token: string | null) => void>()

export function subscribeToToken(fn: (token: string | null) => void): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

function notify(token: string | null) {
  for (const fn of listeners) fn(token)
}

export function getAccessToken(): string | null {
  if (inMemoryAccessToken) return inMemoryAccessToken
  if (typeof window !== "undefined") {
    const stored = window.sessionStorage.getItem(ACCESS_TOKEN_KEY)
    if (stored) {
      inMemoryAccessToken = stored
      return stored
    }
  }
  return null
}

export function setAccessToken(token: string | null) {
  inMemoryAccessToken = token
  if (typeof window !== "undefined") {
    if (token) window.sessionStorage.setItem(ACCESS_TOKEN_KEY, token)
    else window.sessionStorage.removeItem(ACCESS_TOKEN_KEY)
  }
  notify(token)
}

export class ApiError extends Error {
  readonly status: number
  readonly code: string
  readonly details?: unknown

  constructor(message: string, status: number, code = "unknown", details?: unknown) {
    super(message)
    this.name = "ApiError"
    this.status = status
    this.code = code
    this.details = details
  }
}

/** The server refused a free account a paid tool (403 paid_plan_required). */
export function isPaidPlanRefusal(err: unknown): boolean {
  return err instanceof ApiError && err.code === "paid_plan_required"
}

/** Open the "This is a paid feature" upgrade dialog (QuotaUpsellModal). */
export function openUpgradePrompt(): void {
  window.dispatchEvent(new CustomEvent("billing:quota", { detail: { code: "plan_upgrade_required" } }))
}

/**
 * The message in an error body — { error: { code, message } }, or a legacy
 * plain string. Reading `body.error` alone rendered as "[object Object]".
 */
export function apiErrorMessage(body: unknown, fallback: string): string {
  const err = (body as { error?: unknown } | null | undefined)?.error
  const msg = typeof err === "string" ? err : (err as { message?: unknown } | null | undefined)?.message
  return typeof msg === "string" && msg ? msg : fallback
}

/**
 * A failure in plain words, never a bare "Something went wrong": the server's
 * own message when it gave one, else what actually happened on the way (no
 * connection, no answer in time, the server falling over).
 */
export function errorReason(e: unknown, fallback: string): string {
  if (e instanceof ApiError) {
    if (e.status === 402) return "There aren't enough credits for this."
    if (e.status === 429) return "Too many requests at once. Please wait a minute and try again."
    if (e.status === 413) return "This is too large to send in one go."
    // Business Profile Manager: Google's refusals (not approved yet, API off, Google down) say what to do.
    if (e.code.startsWith("google_") && e.message) return e.message
    if (e.status >= 500) return "Our server ran into a problem with this. Please try again."
    return e.message || fallback
  }
  if (axios.isAxiosError(e)) {
    if (e.code === "ECONNABORTED" || e.code === "ETIMEDOUT") return "The server took too long to answer. Please try again."
    return "Couldn't reach FreeSERP. Check the internet connection and try again."
  }
  return e instanceof Error && e.message ? e.message : fallback
}

/** A failure that passes by itself (no connection, a timeout, a rate limit, a server hiccup): worth trying again. */
export function isTransient(e: unknown): boolean {
  // status 0: no answer at all (see noAnswerError).
  if (e instanceof ApiError) return e.status === 0 || e.status === 429 || e.status >= 500
  return axios.isAxiosError(e)
}

interface RequestInitWithJson extends Omit<RequestInit, "body"> {
  body?: unknown
  query?: Record<string, string | number | boolean | undefined>
  skipAuth?: boolean
  skipRefresh?: boolean
  /**
   * Opt out of the global "session is over, go to /login" bounce on a 401.
   * For probes whose whole job is to find out whether anyone is signed in
   * (see AuthProvider), a 401 is an answer, not an expired session.
   */
  skipAuthRedirect?: boolean
}

/**
 * Routes where being signed out is the normal state. A 401 on one of these must
 * never bounce to /login: the visitor is already exactly where they meant to be,
 * and redirecting strands them on the wrong form — a "Sign up free" click landing
 * on the login page, which is how this was found.
 *
 * Matched on the path with any locale prefix stripped, so /es/signup counts too.
 */
const PUBLIC_AUTH_ROUTES = [
  "/login",
  "/signup",
  "/otp-login",
  "/forgot-password",
  "/reset-password",
  "/verify-email",
  "/auth",
  "/share",
  // Shared audit reports — read by people with no account. A stray 401 there
  // (the report's screenshot fetch was one) must not send them to a login page.
  "/audit/shared",
]

const LOCALE_PREFIX = /^\/(?:en|es|fr|de)(?=\/|$)/

function isPublicAuthPath(pathname: string): boolean {
  const path = pathname.replace(LOCALE_PREFIX, "") || "/"
  return PUBLIC_AUTH_ROUTES.some((r) => path === r || path.startsWith(`${r}/`))
}

function buildUrl(path: string, query?: RequestInitWithJson["query"]): string {
  const url = path.startsWith("http") ? new URL(path) : new URL(`${API_BASE}${path}`, "http://placeholder")
  if (query) {
    for (const [k, v] of Object.entries(query)) {
      if (v === undefined || v === null) continue
      url.searchParams.set(k, String(v))
    }
  }
  return path.startsWith("http") ? url.toString() : `${API_BASE}${url.pathname}${url.search}`
}

function readError(res: AxiosResponse): ApiError {
  // axios has already parsed the body into `res.data` (an object for JSON
  // responses, a string otherwise); tolerate both shapes.
  const body = res.data
  const wrapped = (body as { error?: { code?: string; message?: string; details?: unknown } } | undefined)?.error
  const code = wrapped?.code ?? "http_error"
  const message = wrapped?.message ?? res.statusText ?? "Request failed"
  return new ApiError(message, res.status, code, wrapped?.details)
}

async function refreshAccessToken(): Promise<string | null> {
  if (refreshPromise) return refreshPromise
  refreshPromise = (async () => {
    try {
      const res = await axios.post<{ accessToken?: string }>(
        `${API_BASE}/api/auth/refresh`,
        {},
        {
          withCredentials: true,
          headers: { "Content-Type": "application/json" },
          validateStatus: () => true,
          timeout: REQUEST_TIMEOUT_MS,
        },
      )
      if (res.status < 200 || res.status >= 300) return null
      const data = res.data
      if (data.accessToken) {
        setAccessToken(data.accessToken)
        return data.accessToken
      }
      return null
    } catch {
      return null
    } finally {
      refreshPromise = null
    }
  })()
  return refreshPromise
}

/**
 * The visitor id lib/utm already minted (cookie first, then localStorage), or
 * null. Read-only on purpose: minting stays in lib/utm, which imports this file
 * and so can't be imported back.
 */
function existingVisitorId(): string | null {
  if (typeof window === "undefined") return null
  const m = document.cookie.match(/(?:^|;\s*)fs_visitor_id=([^;]+)/)
  if (m) return decodeURIComponent(m[1])
  try {
    return localStorage.getItem("fs_visitor_id")
  } catch {
    return null
  }
}

/**
 * Changes (POST/PUT/PATCH/DELETE) currently on the wire, by method + URL + body.
 *
 * A double click — or a second click on a button that seemed to do nothing —
 * used to send the same change twice: two projects, two checks, two charges.
 * An identical change already in flight now hands back the SAME promise, so
 * both callers get the one real answer and the server sees one request. Reads
 * are left alone (they are cheap, and pollers legitimately overlap).
 */
const inFlight = new Map<string, Promise<unknown>>()

function dedupeKey(path: string, init: RequestInitWithJson): string | null {
  const method = ((init.method as string | undefined) ?? "GET").toUpperCase()
  if (method === "GET") return null
  const b = init.body
  // Only JSON-able bodies can be compared; a file upload is never deduped.
  if (typeof FormData !== "undefined" && b instanceof FormData) return null
  if (typeof Blob !== "undefined" && b instanceof Blob) return null
  try {
    return `${method} ${buildUrl(path, init.query)} ${JSON.stringify(b ?? null)}`
  } catch {
    return null
  }
}

export function apiRequest<T = unknown>(path: string, init: RequestInitWithJson = {}): Promise<T> {
  const key = dedupeKey(path, init)
  if (!key) return sendRequest<T>(path, init)
  const pending = inFlight.get(key)
  if (pending) return pending as Promise<T>
  const p = sendRequest<T>(path, init).finally(() => inFlight.delete(key))
  inFlight.set(key, p)
  return p
}

const RETRY_DELAY_MS = 800

/**
 * Tell analytics a request failed ("api:error"; lib/analytics.ts listens), so
 * failures show up in the funnel and as markers in the session recording. An
 * event rather than an import because analytics → utm → this file.
 */
function reportFailure(method: string, path: string, status: number, code?: string): void {
  if (typeof window === "undefined") return
  try {
    window.dispatchEvent(new CustomEvent("api:error", { detail: { method, path, status, code } }))
  } catch {
    /* never let reporting break a request */
  }
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/**
 * A request that got no answer at all, in words a person can act on. Thrown as
 * an ApiError (status 0) so every page that shows `err.message` says this
 * instead of axios's "Network Error" / "timeout of 20000ms exceeded".
 * A change that timed out may still have gone through, so it says to check
 * before repeating it rather than inviting a double submit.
 */
function noAnswerError(e: unknown, isRead: boolean): ApiError {
  const timedOut = axios.isAxiosError(e) && (e.code === "ECONNABORTED" || e.code === "ETIMEDOUT")
  if (timedOut) {
    return new ApiError(
      isRead
        ? "The server took too long to answer. Please try again."
        : "The server took too long to answer. Check whether it went through before trying again.",
      0,
      "timeout",
    )
  }
  return new ApiError("Couldn't reach FreeSERP. Check your internet connection and try again.", 0, "network_error")
}

async function sendRequest<T = unknown>(path: string, init: RequestInitWithJson = {}): Promise<T> {
  // Demo reports never reach the network: their data is generated in-process
  // and every write is refused (lib/demo/index.ts).
  const demo = await demoResponse(path, (init.method as string | undefined) ?? "GET")
  if (demo) {
    if (demo.error) throw new ApiError(demo.error.message, demo.error.status, demo.error.code)
    return demo.data as T
  }

  const { body, query, skipAuth, skipRefresh, skipAuthRedirect, headers, ...rest } = init
  const buildHeaders = (token: string | null): Record<string, string> => {
    const h: Record<string, string> = {
      "Accept": "application/json",
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(headers as Record<string, string> | undefined),
    }
    if (token && !skipAuth) h["Authorization"] = `Bearer ${token}`
    // The backend records product actions (project created, keywords added,
    // rank check, checkout) at the API; this keeps them on the same visitor
    // timeline as the page views around them.
    const vid = existingVisitorId()
    if (vid) h["X-Visitor-Id"] = vid
    return h
  }

  // axios serializes an object `data` to JSON itself (Content-Type is set
  // above), so we hand it the raw body rather than a pre-stringified string.
  const isRead = ((rest.method as string | undefined) ?? "GET").toUpperCase() === "GET"
  const once = (token: string | null): Promise<AxiosResponse> =>
    axios.request({
      url: buildUrl(path, query),
      method: (rest.method as string | undefined) ?? "GET",
      signal: rest.signal as AbortSignal | undefined,
      withCredentials: true,
      headers: buildHeaders(token),
      data: body === undefined ? undefined : body,
      timeout: REQUEST_TIMEOUT_MS,
      validateStatus: () => true,
    })
  // A read that hit a connection blip or a gateway hiccup (502/503/504) gets
  // one more try before anyone sees an error — reads are safe to repeat.
  // Changes are never retried here: the first one may have landed.
  const doRequest = async (token: string | null): Promise<AxiosResponse> => {
    try {
      const r = await once(token)
      if (isRead && (r.status === 502 || r.status === 503 || r.status === 504)) {
        await sleep(RETRY_DELAY_MS)
        return await once(token)
      }
      return r
    } catch (e) {
      // A request cancelled on purpose stays a cancellation: callers ignore it.
      if (axios.isCancel(e)) throw e
      if (!isRead) {
        const err = noAnswerError(e, false)
        reportFailure(((rest.method as string | undefined) ?? "POST").toUpperCase(), path, 0, err.code)
        throw err
      }
      await sleep(RETRY_DELAY_MS)
      try {
        return await once(token)
      } catch (e2) {
        if (axios.isCancel(e2)) throw e2
        const err = noAnswerError(e2, true)
        reportFailure("GET", path, 0, err.code)
        throw err
      }
    }
  }

  let res = await doRequest(skipAuth ? null : getAccessToken())

  if (res.status === 401 && !skipAuth && !skipRefresh) {
    const newToken = await refreshAccessToken()
    if (newToken) {
      res = await doRequest(newToken)
    } else {
      /**
       * Refresh failed too, so the session is genuinely over.
       *
       * This used to clear the token and throw, and nothing was listening. The
       * throw travelled up through whatever component was fetching, hit React's
       * error boundary, and rendered "This page couldn't load" — which reads as
       * the product being broken rather than as a login having expired. Every
       * page did it, because every page fetches something, so an expired
       * session looked like a total outage.
       *
       * Sending to login is the honest end of a session. The current path goes
       * along so the user returns to where they were, and the redirect happens
       * once even if a dozen parallel requests all 401 together.
       */
      setAccessToken(null)
      if (
        typeof window !== "undefined" &&
        !skipAuthRedirect &&
        !isPublicAuthPath(window.location.pathname)
      ) {
        const from = window.location.pathname + window.location.search
        window.location.href = `/login?next=${encodeURIComponent(from)}`
      }
      throw readError(res)
    }
  }

  if (res.status < 200 || res.status >= 300) {
    const err = readError(res)
    reportFailure(((rest.method as string | undefined) ?? "GET").toUpperCase(), path, res.status, err.code)
    // Global paywall signal: any 402 (quota exhausted, trial ended, plan limit
    // reached) also fires an event so the dashboard's upsell modal can offer the
    // upgrade path. Callers still receive the throw and keep their own handling.
    // A paid feature refused to a free account (403 paid_plan_required) opens the
    // same prompt, but only for an action the user took: a background read on a
    // free page failing quietly beats a modal nobody asked for.
    const planRefused =
      res.status === 403 && err.code === "paid_plan_required" && ((rest.method as string | undefined) ?? "GET").toUpperCase() !== "GET"
    if ((res.status === 402 || planRefused) && typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("billing:quota", {
          detail: { code: planRefused ? "plan_upgrade_required" : err.code, message: err.message, details: err.details },
        }),
      )
    }
    throw err
  }
  /**
   * Global "the balance may have moved" signal.
   *
   * Credits are spent as a side effect of ~15 different tool actions, and the
   * balance pill in the dashboard chrome has no way to know any of them
   * happened. Firing per-surface was the original plan and it did not survive
   * contact: `notifyCreditsChanged()` shipped with zero call sites, so the pill
   * sat on its mount-time number until a full page reload while credits really
   * were being deducted — which reads as the credit system not working at all.
   *
   * Dispatching centrally on any successful mutation is deliberately broader
   * than "requests that actually spend": a POST that costs nothing triggers one
   * cheap re-read of an aggregate, whereas a spend that fires nothing leaves a
   * visibly wrong number on screen. The asymmetry is the whole argument. It
   * also means a tool added later is covered without anyone remembering to.
   *
   * Same shape as the 402 `billing:quota` dispatch above. The event name is
   * `CREDITS_REFRESH_EVENT` in lib/credits.ts, written out here rather than
   * imported because that module imports this one.
   */
  if (typeof window !== "undefined") {
    const method = ((rest.method as string | undefined) ?? "GET").toUpperCase()
    if (method !== "GET") window.dispatchEvent(new Event("credits:refresh"))
  }

  if (res.status === 204) return undefined as T
  const ct = (res.headers["content-type"] as string | undefined) ?? ""
  if (!ct.includes("application/json")) return undefined as T
  return res.data as T
}

export const api = {
  get: <T>(path: string, opts?: RequestInitWithJson) => apiRequest<T>(path, { ...opts, method: "GET" }),
  post: <T>(path: string, body?: unknown, opts?: RequestInitWithJson) => apiRequest<T>(path, { ...opts, method: "POST", body }),
  patch: <T>(path: string, body?: unknown, opts?: RequestInitWithJson) => apiRequest<T>(path, { ...opts, method: "PATCH", body }),
  put: <T>(path: string, body?: unknown, opts?: RequestInitWithJson) => apiRequest<T>(path, { ...opts, method: "PUT", body }),
  delete: <T>(path: string, opts?: RequestInitWithJson) => apiRequest<T>(path, { ...opts, method: "DELETE" }),
}
