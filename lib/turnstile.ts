// Cloudflare Turnstile. Copied from ui-freeserp-v2/lib/turnstile.ts (kept identical);
// here it guards account creation: one fresh token per signup / OTP request, sent as X-Turnstile-Token;
// the backend verifies it in requireHumanForSignup (backend shared/middleware/turnstile.ts).
// Invisible unless Cloudflare decides to ask the visitor something, then it shows at the
// bottom of the screen. Off (no token, no script) until NEXT_PUBLIC_TURNSTILE_SITE_KEY is set.

const SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY

type Turnstile = {
  render: (el: HTMLElement, opts: Record<string, unknown>) => string
  remove: (id: string) => void
}
declare global {
  interface Window {
    turnstile?: Turnstile
  }
}

const LOAD_TIMEOUT_MS = 10_000
let script: Promise<void> | null = null
let box: HTMLDivElement | null = null
let widget: string | null = null

function load(): Promise<void> {
  if (window.turnstile) return Promise.resolve()
  script ??= new Promise<void>((resolve, reject) => {
    const s = document.createElement("script")
    s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
    s.async = true
    s.onload = () => resolve()
    s.onerror = () => {
      script = null
      reject(new Error("turnstile script blocked"))
    }
    document.head.appendChild(s)
  })
  // A request that neither loads nor errors (a stalled network, some blockers)
  // left the form on "checking…" forever: nothing else bounds this wait.
  return Promise.race([
    script,
    new Promise<void>((_, reject) =>
      setTimeout(() => {
        if (!window.turnstile) script = null
        reject(new Error("turnstile script timed out"))
      }, LOAD_TIMEOUT_MS),
    ),
  ])
}

/** A fresh token for one submit, or null when Turnstile is off or can't run. */
export async function getTurnstileToken(): Promise<string | null> {
  if (!SITE_KEY || typeof window === "undefined") return null
  try {
    await load()
  } catch {
    return null
  }
  const ts = window.turnstile
  if (!ts) return null
  return new Promise((resolve) => {
    const done = (token: string | null) => {
      clearTimeout(timer)
      resolve(token)
    }
    const timer = setTimeout(() => done(null), 30_000)
    if (!box) {
      box = document.createElement("div")
      Object.assign(box.style, { position: "fixed", bottom: "16px", left: "50%", transform: "translateX(-50%)", zIndex: "2147483647" })
      document.body.appendChild(box)
    }
    if (widget) ts.remove(widget)
    widget = ts.render(box, {
      sitekey: SITE_KEY,
      appearance: "interaction-only",
      callback: (token: string) => done(token),
      "error-callback": () => done(null),
      "expired-callback": () => done(null),
    })
  })
}

/** Headers to send with a free-tool request: the token, when there is one. */
export const turnstileHeaders = (token: string | null): Record<string, string> =>
  token ? { "X-Turnstile-Token": token } : {}
