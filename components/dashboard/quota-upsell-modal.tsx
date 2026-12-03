"use client"

// Global paywall upsell. Listens for the `billing:quota` window event fired by
// lib/api.ts whenever ANY request returns 402 (daily quota, project or keyword
// limits) and offers the upgrade path right at the moment of intent:
//  - credits accounts → how many credits short, and a link to buy them. Never a
//    worker tier: the backend refuses that PATCH for them (not_worker_plan).
//  - free users → subscribe CTA to /pricing
//  - worker subscribers → one-click prorated bump to the next worker tier (PATCH
//    /api/billing/workers), with a live "charged now" preview when available.
// Mounted once in the dashboard layout; uses the dashboard's .modal-* pattern.

import { useCallback, useEffect, useRef, useState } from "react"
import Link from "next/link"
import { useTranslations } from "next-intl"
import { toast } from "sonner"
import { api, ApiError } from "@/lib/api"
import { fetchBillingConfig } from "@/lib/billing-config"
import { useCredits, formatCredits, BUY_CREDITS_HREF } from "@/lib/credits"
import { Icon } from "@/components/dashboard/icons"
import { track } from "@/lib/analytics"

interface QuotaEventDetail {
  code?: string
  message?: string
  details?: unknown
}

interface Usage {
  plan: "free" | "paid"
  workerCount: number
  perWorkerDailyChecks: number
  dailyUsed: number
  dailyLimit: number
  dailyRemaining: number
}

interface WorkersPreview {
  workerCount: number
  interval: "month" | "year"
  currency: string
  amountDueCents: number
  recurringCents: number
}

// Don't reopen for a burst of parallel 402s (e.g. a page firing several
// requests at once) or immediately after the user dismissed it.
const REOPEN_COOLDOWN_MS = 5_000

const KNOWN_CODES = new Set([
  // Prepaid balance is empty or too low. NOT a daily quota: nothing resets at
  // midnight, so this must never fall through to that copy — the user has to
  // buy credits or wait for their monthly refill.
  "insufficient_credits",
  // Keyword Magic sends this when a free user opens a paid-only tab. It was
  // missing from the allowlist, so it silently rendered as "out of checks
  // today", which is neither true nor actionable.
  "plan_upgrade_required",
  "daily_quota_exhausted",
  // Free user out of checks for TODAY only — they reset at midnight UTC.
  // Deliberately not a paywall, so this renders as an FYI.
  "free_daily_quota_exhausted",
  "project_limit_reached",
  // Sticky daily project-creation cap (delete→recreate can't farm past it).
  "project_create_limit_reached",
  "keyword_limit_reached",
  // Free daily keyword-add cap (delete→re-add can't farm past it).
  "keyword_add_limit_reached",
  "ai_analysis_limit_reached",
  // A free account's daily runs of a paid tool (Keyword Magic, page audits…)
  // while credit charging is off. Daily, so it reads like the free-daily FYI.
  "free_daily_limit",
])

/** What a 402 carries, depending on the code. Every field optional — older APIs send none. */
interface QuotaDetails {
  limit?: number
  used?: number
  required?: number
  available?: number
  shortfall?: number
}

function formatMoney(cents: number, currency: string): string {
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency: currency.toUpperCase() }).format(cents / 100)
  } catch {
    return `$${(cents / 100).toFixed(2)}`
  }
}

export function QuotaUpsellModal() {
  const t = useTranslations("quotaUpsell")
  const [open, setOpen] = useState(false)
  const { credits } = useCredits()
  // Read inside the event handler, which is bound once. Only a KNOWN worker
  // subscriber is offered a worker tier: a credits account (or one whose
  // balance has not loaded) is refused that PATCH, so it must never see it.
  const isWorkerRef = useRef(false)
  useEffect(() => {
    isWorkerRef.current = credits?.mode === "worker"
  }, [credits?.mode])
  const [code, setCode] = useState<string>("daily_quota_exhausted")
  const [serverMessage, setServerMessage] = useState("")
  const [eventDetails, setEventDetails] = useState<QuotaDetails | null>(null)
  const [usage, setUsage] = useState<Usage | null>(null)
  const [nextTier, setNextTier] = useState<number | null>(null)
  const [checksPerDay, setChecksPerDay] = useState(15)
  const [preview, setPreview] = useState<WorkersPreview | null>(null)
  const [busy, setBusy] = useState(false)
  const lastShownAt = useRef(0)

  const close = useCallback(() => {
    lastShownAt.current = Date.now()
    setOpen(false)
  }, [])

  useEffect(() => {
    const onQuota = async (ev: Event) => {
      const detail = (ev as CustomEvent<QuotaEventDetail>).detail ?? {}
      const evCode = detail.code && KNOWN_CODES.has(detail.code) ? detail.code : "daily_quota_exhausted"
      if (Date.now() - lastShownAt.current < REOPEN_COOLDOWN_MS) return
      lastShownAt.current = Date.now()

      setCode(evCode)
      setServerMessage(detail.message ?? "")
      setEventDetails((detail.details as QuotaDetails | undefined) ?? null)
      setUsage(null)
      setNextTier(null)
      setPreview(null)
      setOpen(true)

      // Out of credits has nothing to read here: the 402 carries the numbers.
      if (evCode === "insufficient_credits") return

      try {
        const [u, cfg] = await Promise.all([api.get<Usage>("/api/usage"), fetchBillingConfig()])
        setUsage(u)
        setChecksPerDay(cfg.perWorkerDailyChecks)
        // A worker tier is only ever offered to a KNOWN worker subscriber. A
        // paid credits account is refused that PATCH (not_worker_plan), so it
        // never fetches the preview — let alone sees the button.
        if (u.plan === "paid" && isWorkerRef.current) {
          // First configured tier strictly above the current count — also lifts
          // grandfathered 1-worker subs onto the smallest current tier.
          const next = cfg.tiers.find((tier) => tier > u.workerCount) ?? null
          setNextTier(next)
          if (next !== null) {
            try {
              const p = await api.get<WorkersPreview>("/api/billing/workers/preview", {
                query: { workerCount: next },
              })
              setPreview(p)
            } catch {
              // preview_unavailable (PayU) or transient error — show the tier
              // without the prorated line.
            }
          }
        }
      } catch {
        // Usage fetch failed — keep the generic free-style CTA below.
      }
    }
    window.addEventListener("billing:quota", onQuota)
    return () => window.removeEventListener("billing:quota", onQuota)
  }, [])

  const confirmUpgrade = useCallback(async () => {
    if (nextTier === null) return
    setBusy(true)
    try {
      await api.patch("/api/billing/workers", { workerCount: nextTier })
      window.dispatchEvent(new Event("usage:refresh"))
      toast.success(t("upgraded", { checks: nextTier * checksPerDay }))
      close()
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("upgradeFailed"))
    } finally {
      setBusy(false)
    }
  }, [nextTier, checksPerDay, close, t])

  if (!open) return null

  const isWorker = credits?.mode === "worker"
  const isPaid = isWorker && usage?.plan === "paid"
  // Out of credits. Nothing resets at midnight and no tier upgrade helps —
  // the way forward is buying credits, or the monthly refill.
  const isCreditsShort = code === "insufficient_credits"
  // A paid tool or feature refused to a free account: nothing to wait for, only
  // a plan or a credit pack opens it.
  const isPaidFeature = code === "plan_upgrade_required"
  // A free account's daily runs of a paid tool. Comes back tomorrow, so the
  // dismiss button leads, like the free-daily FYI below.
  const isFreeDailyLimit = code === "free_daily_limit"
  // Out of checks for today. Informational — no upgrade push, and the dismiss
  // button becomes the primary action.
  const isFreeDaily = code === "free_daily_quota_exhausted"
  const refillDate = credits?.nextRefillAt
    ? new Date(credits.nextRefillAt).toLocaleDateString(undefined, { day: "numeric", month: "long" })
    : null
  const bodyKey = isFreeDaily
    ? "bodyFreeDailyQuota"
    : code === "project_limit_reached" || code === "project_create_limit_reached"
      ? "bodyProjectLimit"
      : code === "keyword_limit_reached" || code === "keyword_add_limit_reached"
        ? "bodyKeywordLimit"
        : code === "ai_analysis_limit_reached"
          ? "bodyAiLimit"
          : "bodyDailyQuota"

  return (
    <div className="fs-app">
      <div className="modal-bg" onClick={busy ? undefined : close}>
        <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 470 }}>
          <div className="modal-h">
            <div>
              <div className="eyebrow" style={{ margin: 0, fontSize: 11 }}>
                <span className="spark"><Icon.spark /></span> {t("eyebrow")}
              </div>
              <div className="b" style={{ fontSize: 18, marginTop: 4 }}>
                {isCreditsShort
                  ? t("titleCredits")
                  : isPaidFeature
                    ? t("titlePaidFeature")
                    : isFreeDailyLimit
                    ? t("titleFreeDailyLimit")
                    : isPaid
                      ? t("titlePaid")
                      : usage?.plan === "paid"
                        ? // A paid credits account has no daily checks to be out of.
                          t("titleLimit")
                        : isFreeDaily
                          ? t("titleFreeDaily")
                          : t("titleFree")}
              </div>
            </div>
            <button type="button" onClick={close} className="icon-btn" aria-label={t("close")} disabled={busy}>
              <Icon.close />
            </button>
          </div>

          <div className="modal-b" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div className="tiny muted" style={{ lineHeight: 1.6 }}>
              {isCreditsShort ? (
                <>
                  {eventDetails?.required != null && eventDetails.available != null
                    ? t("bodyCredits", {
                        required: formatCredits(eventDetails.required),
                        available: formatCredits(eventDetails.available),
                        shortfall: formatCredits(
                          eventDetails.shortfall ?? Math.max(0, eventDetails.required - eventDetails.available),
                        ),
                      })
                    : t("bodyCreditsGeneric")}
                  {refillDate && (credits?.monthlyAllowance ?? 0) > 0
                    ? ` ${t("bodyCreditsRefill", { credits: formatCredits(credits!.monthlyAllowance), date: refillDate })}`
                    : ""}
                </>
              ) : isPaidFeature ? (
                t("bodyPaidFeature")
              ) : isFreeDailyLimit ? (
                t("bodyFreeDailyLimit", { limit: eventDetails?.limit ?? 0 })
              ) : !isWorker && bodyKey === "bodyDailyQuota" ? (
                // A credits account has no daily check quota, so the fallback
                // copy ("resets at midnight UTC") would be false. The server's
                // own message says what actually happened.
                serverMessage || t("bodyCreditsGeneric")
              ) : (
                t(bodyKey, {
                  // The AI-cap error carries its own limit/used in the 402 details;
                  // the daily-quota codes read from the usage summary.
                  used: eventDetails?.used ?? usage?.dailyUsed ?? 0,
                  limit: eventDetails?.limit ?? usage?.dailyLimit ?? 0,
                })
              )}
            </div>

            {isPaid && nextTier !== null && (
              <div
                className="card tight"
                style={{ borderColor: "var(--brand)", background: "var(--brand-soft)", display: "flex", flexDirection: "column", gap: 8 }}
              >
                <div className="b" style={{ fontSize: 14 }}>
                  {t("nextTier", { checks: nextTier * checksPerDay })}
                </div>
                {preview ? (
                  <div className="tiny muted" style={{ lineHeight: 1.55 }}>
                    {t("proratedNow", { amount: formatMoney(preview.amountDueCents, preview.currency) })}
                    <br />
                    {t("thenRecurring", {
                      amount: formatMoney(preview.recurringCents, preview.currency),
                      interval: preview.interval === "year" ? t("perYear") : t("perMonth"),
                    })}
                  </div>
                ) : (
                  <div className="tiny muted">{t("proratedGeneric")}</div>
                )}
              </div>
            )}

            {isPaid && nextTier === null && usage && (
              <div className="tiny muted" style={{ lineHeight: 1.6 }}>{t("maxTier")}</div>
            )}
          </div>

          <div className="modal-f">
            {isCreditsShort ? (
              <>
                <button type="button" className="btn" onClick={close}>
                  {t("notNow")}
                </button>
                <Link href={BUY_CREDITS_HREF} target="_blank" rel="noopener" onClick={() => { track("upgrade_cta_clicked", { placement: "quota_modal", code }); close() }}>
                  <button type="button" className="btn primary">{t("buyCredits")}</button>
                </Link>
              </>
            ) : isFreeDailyLimit ? (
              <>
                <Link href={BUY_CREDITS_HREF} target="_blank" rel="noopener" onClick={() => { track("upgrade_cta_clicked", { placement: "quota_modal", code }); close() }}>
                  <button type="button" className="btn">{t("buyCredits")}</button>
                </Link>
                <button type="button" className="btn primary" onClick={close}>
                  {t("gotIt")}
                </button>
              </>
            ) : isFreeDaily ? (
              // Dismissal is the primary action — the user has done nothing wrong
              // and their checks come back tomorrow. Plans stay one click away as
              // a secondary, so this is still an upsell surface without being a
              // paywall.
              <>
                <Link href="/pricing?clicked-buy-button" target="_blank" rel="noopener" onClick={() => { track("upgrade_cta_clicked", { placement: "quota_modal", code }); close() }}>
                  <button type="button" className="btn">{t("seePlans")}</button>
                </Link>
                <button type="button" className="btn primary" onClick={close}>
                  {t("gotIt")}
                </button>
              </>
            ) : (
              <>
                <button type="button" className="btn" onClick={close} disabled={busy}>
                  {t("notNow")}
                </button>
                {isPaid && nextTier !== null ? (
                  <button type="button" className="btn primary" onClick={confirmUpgrade} disabled={busy}>
                    {busy ? t("working") : t("upgradeCta", { checks: nextTier * checksPerDay })}
                  </button>
                ) : (
                  <Link href="/pricing?clicked-buy-button" target="_blank" rel="noopener" onClick={() => { track("upgrade_cta_clicked", { placement: "quota_modal", code }); close() }}>
                    <button type="button" className="btn primary">{t("subscribeCta")}</button>
                  </Link>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
