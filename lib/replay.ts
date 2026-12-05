// Session-replay recorder (rrweb): captures DOM-diff events for the admin
// "Watch replay" viewer. Recording starts on load and is NOT gated on the
// cookie-consent flag that lib/analytics.ts still honours — replay deliberately
// runs for every visitor. Keyed by the same visitorId/sessionId pair as analytics,
// so a recorded session lines up with that visitor's row in the admin Overview
// table.
//
// What is never recorded:
//  - form field values (maskAllInputs) — passwords, emails, card fields, keywords
//  - text inside [data-private] (the signed-in name / email in the chrome)
//  - secrets in the page URL (token, code, otp, … query params; OAuth fragments)
// Card payments happen on Stripe's own pages / iframes, which rrweb cannot see.
//
// Delivery (why some sessions used to arrive incomplete):
//  - a refused upload (429 from a shared IP, a 5xx) is retried with backoff
//    instead of dropped; one too big for the server (413) is split in halves
//  - the tail sent on page-hide is cut into pieces under the ~64 KB cap that
//    sendBeacon / keepalive impose, instead of one oversized request that fails
"use client"

import type { eventWithTime } from "rrweb"
import { trackingAuth, trackingQuery, getVisitorId } from "@/lib/utm"
import { getSessionId } from "@/lib/analytics"

const REPLAY_ENDPOINT = "/api/events/replay"
const FLUSH_INTERVAL_MS = 15000
const MAX_BUFFER_SIZE = 300
const BEACON_MAX_BYTES = 60_000
const RETRY_MIN_MS = 1000
const RETRY_MAX_MS = 30_000

let stopRecordingFn: (() => void) | null = null
let addCustomEvent: ((tag: string, payload: unknown) => void) | null = null
let flushTimer: ReturnType<typeof setInterval> | null = null
let retryTimer: ReturnType<typeof setTimeout> | null = null
let retryDelay = RETRY_MIN_MS
const buffer: eventWithTime[] = []
let initialized = false

// Whole parameter names (or a _suffix): "keyword" contains "key" and must survive.
// e / t: the unsubscribe link's email and token.
const SECRET_PARAM = /^(e|t)$|(^|[_-])(token|code|otp|key|secret|password|pass|sig|signature|session|auth|email|hash)$/i

/** A page URL with secrets removed, for the recording's Meta events. Exported for tests. */
export function scrubUrl(href: string): string {
  try {
    const u = new URL(href)
    for (const k of [...u.searchParams.keys()]) if (SECRET_PARAM.test(k)) u.searchParams.set(k, "redacted")
    if (/access_token|id_token|code=/.test(u.hash)) u.hash = ""
    return u.toString()
  } catch {
    return href
  }
}

const bodyFor = (events: eventWithTime[]) =>
  JSON.stringify({ visitorId: getVisitorId(), sessionId: getSessionId(), source: "app", events })

function scheduleRetry() {
  if (retryTimer) return
  retryTimer = setTimeout(() => {
    retryTimer = null
    send(false)
  }, retryDelay)
  retryDelay = Math.min(retryDelay * 2, RETRY_MAX_MS)
}

async function deliver(events: eventWithTime[]): Promise<void> {
  try {
    const res = await fetch(REPLAY_ENDPOINT + trackingQuery(), {
      method: "POST",
      headers: { "Content-Type": "application/json", ...trackingAuth() },
      body: bodyFor(events),
      credentials: "include",
    })
    if (res.ok) {
      retryDelay = RETRY_MIN_MS
      return
    }
    // Too big for the server: halves will fit (a single event that doesn't is unsendable).
    if (res.status === 413 && events.length > 1) {
      const mid = Math.ceil(events.length / 2)
      await deliver(events.slice(0, mid))
      await deliver(events.slice(mid))
      return
    }
    if (res.status === 400 || res.status === 413) return // can never succeed: don't loop
    throw new Error(`replay upload ${res.status}`) // 429 / 5xx: worth retrying
  } catch {
    // Put it back (it may be the FullSnapshot, without which nothing plays);
    // the server orders chunks by event time, so a late retry still lines up.
    buffer.unshift(...events)
    scheduleRetry()
  }
}

/** Page is going away: beacon-sized pieces, each with its own chance of getting out. */
function sendTail(events: eventWithTime[]) {
  const url = REPLAY_ENDPOINT + trackingQuery()
  let piece: eventWithTime[] = []
  let size = 0
  const ship = () => {
    if (!piece.length) return
    const body = bodyFor(piece)
    const beaconed =
      typeof navigator !== "undefined" &&
      typeof navigator.sendBeacon === "function" &&
      navigator.sendBeacon(url, new Blob([body], { type: "application/json" }))
    if (!beaconed) {
      // Over the beacon cap (one huge event) or beacon unavailable: last try.
      void fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...trackingAuth() },
        body,
        keepalive: body.length < BEACON_MAX_BYTES,
        credentials: "include",
      }).catch(() => {})
    }
    piece = []
    size = 0
  }
  for (const e of events) {
    const n = JSON.stringify(e).length
    if (size + n > BEACON_MAX_BYTES) ship()
    piece.push(e)
    size += n
  }
  ship()
}

function send(useBeacon: boolean) {
  if (buffer.length === 0) return
  const events = buffer.splice(0, buffer.length)
  if (useBeacon) sendTail(events)
  else void deliver(events)
}

/**
 * Put a labelled marker in the recording's timeline (an onboarding step, a
 * validation message, a failed request…), so the admin player shows WHY the
 * screen changed, not only that a click happened. No-op until recording starts.
 */
export function replayMark(tag: string, payload?: Record<string, unknown>): void {
  try {
    addCustomEvent?.(tag, payload ?? {})
  } catch {
    /* never let a marker break the page */
  }
}

async function startRecording() {
  if (stopRecordingFn) return // already running
  const { record, EventType } = await import("rrweb") // dynamic import: keep rrweb out of the initial bundle

  stopRecordingFn =
    record({
      emit: (event) => {
        const e = event as eventWithTime
        if (e.type === EventType.Meta) {
          const data = e.data as { href?: string }
          if (data?.href) data.href = scrubUrl(data.href)
        }
        buffer.push(e)
        // The FullSnapshot is much bigger than the keepalive-fetch/beacon cap — flush
        // it immediately over a plain, uncapped fetch rather than risk it sitting in
        // the buffer until a quick bounce forces it through the capped unload path.
        if (e.type === EventType.FullSnapshot) send(false)
        else if (buffer.length >= MAX_BUFFER_SIZE) send(false)
      },
      // Blanks every form field's recorded value — any input could be PII.
      maskAllInputs: true,
      // Text marked private (the signed-in user's name / email) is recorded as ****.
      maskTextSelector: "[data-private], [data-private] *",
      sampling: { scroll: 200, mousemoveCallback: 400 },
      // rrweb hooks every input's value setter, so scripts filling hidden
      // fields (the Turnstile token, React re-rendering form state) were
      // recorded as typing — dozens of fake keystrokes per click. Nobody types
      // into a hidden field; and the flag lets the reader drop any other
      // script-set value (userTriggered: false) from what a person did.
      ignoreSelector: 'input[type="hidden"]',
      userTriggeredOnInput: true,
    }) ?? null
  addCustomEvent = (tag, payload) => record.addCustomEvent(tag, payload)

  if (!flushTimer) flushTimer = setInterval(() => send(false), FLUSH_INTERVAL_MS)
}

export function initSessionReplay(): void {
  if (typeof window === "undefined" || initialized) return
  initialized = true

  void startRecording()

  // Flush on both signals — visibilitychange fires reliably on mobile (pagehide is
  // inconsistent there), pagehide covers desktop back/forward-cache cases. Both use
  // the beacon path since the page may be gone by the time a normal fetch resolves.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") send(true)
  })
  window.addEventListener("pagehide", () => send(true))
}
