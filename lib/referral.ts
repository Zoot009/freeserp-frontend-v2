// Referral capture (backend billing/referral.ts). A visitor who lands with
// ?ref=CODE has it remembered here; the moment they have an account, the web app
// claims it once. The server decides whether it counts (a new, unpaid account,
// not the referrer themselves, not already referred) — the browser only carries it.
import { api } from "@/lib/api"
import { getVisitorId } from "@/lib/utm"

const KEY = "fs_ref"
const MAX_AGE_MS = 30 * 86_400_000

export function captureReferral(search: string): void {
  try {
    const code = new URLSearchParams(search).get("ref")?.trim().toLowerCase()
    if (!code || !/^[a-z0-9]{4,16}$/.test(code)) return
    localStorage.setItem(KEY, JSON.stringify({ code, at: Date.now() }))
  } catch {
    /* storage unavailable: the referral is simply not carried */
  }
}

let claiming = false

/** Call after any successful sign-in; a no-op unless a referral is waiting. */
export async function claimPendingReferral(): Promise<void> {
  if (claiming || typeof window === "undefined") return
  let stored: { code: string; at: number } | null = null
  try {
    stored = JSON.parse(localStorage.getItem(KEY) ?? "null")
  } catch {
    stored = null
  }
  if (!stored?.code) return
  if (Date.now() - stored.at > MAX_AGE_MS) {
    localStorage.removeItem(KEY)
    return
  }
  claiming = true
  try {
    await api.post("/api/referrals/claim", { code: stored.code, visitorId: getVisitorId() })
    localStorage.removeItem(KEY) // answered (accepted or refused): don't ask again
  } catch {
    /* network trouble: keep it for the next sign-in */
  } finally {
    claiming = false
  }
}
