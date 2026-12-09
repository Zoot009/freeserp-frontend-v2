"use client"

// Credit balance and the price card, shared by the shell pill, the billing page
// and the pricing page — so all three quote the same numbers from the same
// place rather than each hardcoding a copy that drifts.

import { useEffect, useState, useSyncExternalStore } from "react"
import { api } from "@/lib/api"

export type BillingMode = "worker" | "credits"

export interface CreditSummary {
  /** A grandfathered worker subscriber still meters on daily checks, not credits. */
  mode: BillingMode
  balance: number
  expiringSoon: number
  nextExpiryAt: string | null
  monthlyAllowance: number
  nextRefillAt: string | null
  planSlug: string
  /** When the free plan stops (or stopped) refilling; null on a plan. */
  freeEndsAt?: string | null
  /** Never subscribed, so a monthly plan's first-month intro price applies. */
  introEligible?: boolean
  /**
   * The backend's rule for plan-priced actions (a free account holding bought
   * credits counts as paid). Quote variant "paid" off this, not planSlug.
   */
  paid?: boolean
}

export interface CreditLedgerEntry {
  id: string
  entryType: "grant" | "hold" | "settle" | "refund" | "expire" | "adjust"
  credits: number
  balanceAfter: number
  action: string | null
  refType: string | null
  createdAt: string
}

export interface CreditPlan {
  key: string
  credits: number
  priceCents: number | null
  currency: string
  /** A monthly plan's first month for a first-time subscriber; renews at priceCents. */
  introCents?: number | null
}

export interface CreditActionRate {
  action: string
  variant: string | null
  credits: number
  unitSize: number
  unitLabel: string | null
  /** Flat charge added once per action, on top of the per-unit blocks. Only
   *  maps.scan.point sets one today (the per-scan setup that doesn't scale
   *  with grid size). Optional because older API builds omit it. */
  baseCredits?: number
  /** Floor the total is lifted to. Defaults to 1 server-side. */
  minCredits?: number
}

export interface CreditRateCard {
  actions: CreditActionRate[]
  plans: CreditPlan[]
  /** Any-amount top-ups (subscribers only). Optional: older API builds sent fixed packs instead. */
  topup?: { minCents: number; maxCents: number; creditsPerDollar: number; expiryMonths: number }
  freeMonthly: number
}

/**
 * Action keys, mirroring CREDIT_ACTIONS in the backend's credits/catalog.ts.
 * Surfaces reference these rather than the literal strings, so a rename that
 * misses one becomes a type error instead of a silently unpriced button.
 */
export const CREDIT_ACTION_KEYS = {
  rankCheck: "serp.check.standard",
  rankCheckPriority: "serp.check.priority",
  liveCheck: "serp.live",
  youtubeCheck: "youtube.check",
  mapsScanPoint: "maps.scan.point",
  keywordMagicSearch: "keyword_magic.search",
  keywordAdd: "keyword.add",
  competitorAnalysis: "ca.analysis",
  competitorChat: "ca.chat.message",
  internalLinking: "ila.analysis",
  keywordScore: "ka.analysis",
  onPageAudit: "opa.audit",
  siteCrawlPage: "site_crawl.page",
  pageAudit: "page_audit.run",
  pageAuditAsk: "page_audit.ask_ai",
  backlinksRefresh: "backlinks.refresh",
  keywordSuggestions: "ks.run",
  llmPromptSample: "llm.prompt.sample",
  aeoAudit: "aeo.audit",
  gbpAudit: "gbp.audit",
  gbpAiPlan: "gbp.audit.ai_plan",
  adsAnalysis: "ads.analysis",
  gmbOptimize: "gmb.optimize",
  gmbPost: "gmb.post",
  gmbPostImage: "gmb.post.image",
  gmbReviews: "gmb.reviews",
  gmbReviewReply: "gmb.review.reply",
} as const

export type CreditActionKey = (typeof CREDIT_ACTION_KEYS)[keyof typeof CREDIT_ACTION_KEYS]

/**
 * Fired after anything spends, so the balance pill refreshes at once rather
 * than on its next poll.
 *
 * Dispatched centrally by `apiRequest` in lib/api.ts on every successful
 * mutation — see the note there for why it is not fired per surface. This
 * helper stays for the cases the HTTP layer cannot see, such as a balance
 * changed by another tab or restored from a cancelled job.
 */
export const CREDITS_REFRESH_EVENT = "credits:refresh"

export function notifyCreditsChanged(): void {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(CREDITS_REFRESH_EVENT))
}

/** Where "Buy credits" goes: the billing page, scrolled to the top-up packs. */
export const BUY_CREDITS_HREF = "/dashboard/billing?topup=packs"

/**
 * The `credits` message for a keyword add whose first check didn't run.
 *
 * The server sends back `checkSkipped` with the code it refused the check
 * with: `insufficient_credits`, a daily-allowance code, or 'error'. Each has
 * its own way out, and only the first is fixed by buying credits — telling a
 * free user who has simply used today's checks to buy more would be wrong.
 */
export function skippedCheckMessage(code: string): "addedCheckSkipped" | "addedCheckWaitsDaily" | "addedCheckNotRun" {
  if (code === "insufficient_credits") return "addedCheckSkipped"
  if (code === "free_daily_quota_exhausted" || code === "daily_quota_exhausted") return "addedCheckWaitsDaily"
  return "addedCheckNotRun"
}

/**
 * How often an open, visible tab re-reads the balance on its own.
 *
 * The spend signals cover what THIS tab did. They cannot see a worker settling
 * a hold and returning the unused part, a failed check being refunded, or a
 * scheduled run charging overnight — so without a timer those only showed
 * after a reload, and the pill disagreed with the statement in the meantime.
 */
const CREDITS_POLL_MS = 60_000

// One balance for the whole page. Every price label reads it, and when each
// held its own copy a page with twenty labels made twenty identical requests
// on every refresh — which made a polling timer unaffordable.
let creditsData: CreditSummary | null = null
let creditsLoaded = false
let creditsInflight: Promise<void> | null = null
const creditsListeners = new Set<() => void>()

function loadCredits(): Promise<void> {
  creditsInflight ??= api
    .get<CreditSummary>("/api/credits")
    .then(
      (d) => {
        creditsData = d
      },
      () => {
        // A failed balance read must not break the page it sits in; the pill
        // simply doesn't render until the next refresh succeeds.
        creditsData = null
      },
    )
    .finally(() => {
      creditsLoaded = true
      creditsInflight = null
      creditsListeners.forEach((l) => l())
    })
  return creditsInflight
}

let stopCreditsRefresh: (() => void) | null = null

/**
 * Refresh triggers live only while something is subscribed: the spend signals
 * (`usage:refresh` is the one the rest of the app already fires after a check),
 * coming back to the tab, and the slow timer — skipped while the tab is hidden,
 * where nobody is reading the number.
 */
function subscribeCredits(listener: () => void): () => void {
  creditsListeners.add(listener)
  if (!stopCreditsRefresh) {
    void loadCredits()
    const onRefresh = () => void loadCredits()
    const onVisible = () => {
      if (document.visibilityState === "visible") void loadCredits()
    }
    const timer = setInterval(onVisible, CREDITS_POLL_MS)
    window.addEventListener(CREDITS_REFRESH_EVENT, onRefresh)
    window.addEventListener("usage:refresh", onRefresh)
    window.addEventListener("focus", onRefresh)
    document.addEventListener("visibilitychange", onVisible)
    stopCreditsRefresh = () => {
      clearInterval(timer)
      window.removeEventListener(CREDITS_REFRESH_EVENT, onRefresh)
      window.removeEventListener("usage:refresh", onRefresh)
      window.removeEventListener("focus", onRefresh)
      document.removeEventListener("visibilitychange", onVisible)
    }
  }
  return () => {
    creditsListeners.delete(listener)
    if (creditsListeners.size === 0) {
      stopCreditsRefresh?.()
      stopCreditsRefresh = null
    }
  }
}

/** Live balance, shared by every component on the page. */
export function useCredits() {
  const credits = useSyncExternalStore(subscribeCredits, () => creditsData, () => null)
  const loading = useSyncExternalStore(subscribeCredits, () => !creditsLoaded, () => true)
  return { credits, loading, reload: loadCredits }
}

// The price card changes only when an admin edits a rate, so one read per page
// load is plenty — shared, for the same reason as the balance above.
let ratesPromise: Promise<CreditRateCard | null> | null = null

/** The price card. */
export function useCreditRates() {
  const [rates, setRates] = useState<CreditRateCard | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    ratesPromise ??= api.get<CreditRateCard>("/api/credits/rates").catch(() => {
      // Let the next mount try again rather than caching the failure.
      ratesPromise = null
      return null
    })
    void ratesPromise.then((r) => {
      if (cancelled) return
      setRates(r)
      setLoading(false)
    })
    return () => {
      cancelled = true
    }
  }, [])

  return { rates, loading }
}

export function formatCredits(n: number): string {
  return n.toLocaleString("en-US")
}

export function formatPrice(cents: number | null, currency = "USD"): string {
  if (cents == null) return "—"
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency,
      maximumFractionDigits: cents % 100 === 0 ? 0 : 2,
    }).format(cents / 100)
  } catch {
    return `$${(cents / 100).toFixed(2)}`
  }
}

/**
 * The cheapest monthly plan on the live rate card, e.g. "$9", for "Paid plans
 * from $9/month". Annual and legacy (plan:credits-*) tiers are left out: a
 * yearly price per month is not what "/month" promises. Null until rates load,
 * so a caller drops the price rather than guessing one.
 */
export function startingMonthlyPrice(rates: Pick<CreditRateCard, "plans"> | null): string | null {
  const monthly = (rates?.plans ?? []).filter((p) => p.key.endsWith("-monthly") && p.priceCents != null)
  if (!monthly.length) return null
  const cheapest = monthly.reduce((a, b) => (b.priceCents! < a.priceCents! ? b : a))
  return formatPrice(cheapest.priceCents, cheapest.currency)
}

// ── Quoting an action before it runs ──────────────────────────────────────
//
// Mirrors creditsFor() in the backend's credits/catalog.ts EXACTLY: round the
// units up to whole blocks, multiply, then apply the floor — except a rate of
// zero, which stays zero because another action is paying for that work.
//
// The duplication is deliberate. Quoting on the server would mean a round trip
// before every button could label itself, and a price that appears a moment
// after the button does is worse than no price at all. The rate card these read
// from is the same one the charge resolves against, so the only thing that can
// drift is this arithmetic — which is why it is written once, here.

export function quoteCredits(
  rates: CreditRateCard | null,
  action: string,
  units = 1,
  variant?: string | null,
): number | null {
  if (!rates) return null
  const candidates = rates.actions.filter((r) => r.action === action)
  if (candidates.length === 0) return null
  const rate =
    (variant ? candidates.find((r) => r.variant === variant) : undefined) ??
    candidates.find((r) => r.variant == null) ??
    candidates[0]
  if (!rate) return null
  // Mirrors creditsFor() in the backend's credits/catalog.ts. The base charge
  // is NOT zero-rated the same way a 0-credit per-unit rate is: only a rate
  // with no per-unit AND no base component costs nothing.
  const base = rate.baseCredits ?? 0
  if (rate.credits === 0 && base === 0) return 0
  const size = Math.max(1, rate.unitSize)
  const raw = base + Math.ceil(Math.max(0, units) / size) * rate.credits
  return Math.max(raw, rate.minCredits ?? 1)
}

export interface CreditQuote {
  /** Null while the rate card is still loading, or if the action is unpriced. */
  cost: number | null
  balance: number | null
  /** True once we know the balance cannot cover it. */
  short: boolean
  /** What is left afterwards, for "1,240 → 1,224" style previews. */
  after: number | null
  /** False for grandfathered worker subscribers, who spend checks not credits. */
  applies: boolean
}

/**
 * What this action will cost and whether the user can afford it. The one hook
 * every "this will use N credits" label should call, so no surface invents its
 * own arithmetic.
 */
export function useCreditQuote(action: string, units = 1, variant?: string | null): CreditQuote {
  const { rates } = useCreditRates()
  const { credits } = useCredits()
  return toQuote(quoteCredits(rates, action, units, variant), credits)
}

function toQuote(cost: number | null, credits: CreditSummary | null): CreditQuote {
  const balance = credits?.balance ?? null
  const applies = credits?.mode === "credits"
  return {
    cost,
    balance,
    applies,
    short: applies && cost != null && balance != null && cost > balance,
    after: cost != null && balance != null ? balance - cost : null,
  }
}

// ── Rank checks ───────────────────────────────────────────────────────────

/**
 * Which rate a manual rank check is charged at. Mirrors rankings.service:
 * a free plan is always charged the standard rate; a paid plan jumps the
 * queue at the priority rate when the batch it ASKED for is no larger than
 * the server's interactive-priority limit (`/api/usage` rankCheck
 * .priorityMaxKeywords, 0 when priority is off), and pays standard above it.
 *
 * Decided on the requested count, not on what survives trimming, because that
 * is what the server decides on — quoting the trimmed count could promise the
 * cheap rate for a batch the server prices at the dear one.
 */
export function rankCheckAction(requested: number, opts: { free: boolean; priorityMax: number }): CreditActionKey {
  return !opts.free && requested > 0 && requested <= opts.priorityMax
    ? CREDIT_ACTION_KEYS.rankCheckPriority
    : CREDIT_ACTION_KEYS.rankCheck
}

// ── AI prompt runs ────────────────────────────────────────────────────────

/** One prompt asked on one assistant, `samples` times — the unit a run is charged in. */
export interface PromptRunUnit {
  platform: string
  samples: number
}

/**
 * What a batch of AI prompt runs costs.
 *
 * Mirrors llmRun.service: each prompt on each assistant is reserved on its
 * own, priced at that assistant's rate (variant = platform). Claude and
 * Perplexity answer through a dearer endpoint than ChatGPT and Gemini, so one
 * rate times the answer count — or treating every platform but Claude as the
 * cheap one, which is what this replaced — under-quotes any batch with them.
 */
export function quotePromptRuns(rates: CreditRateCard | null, runs: PromptRunUnit[]): number | null {
  if (!rates) return null
  let total = 0
  for (const r of runs) {
    const c = quoteCredits(rates, CREDIT_ACTION_KEYS.llmPromptSample, r.samples, r.platform)
    if (c == null) return null
    total += c
  }
  return total
}

/** useCreditQuote for a batch of AI prompt runs, which can span several rates. */
export function usePromptRunQuote(runs: PromptRunUnit[]): CreditQuote {
  const { rates } = useCreditRates()
  const { credits } = useCredits()
  return toQuote(quotePromptRuns(rates, runs), credits)
}

/**
 * Credits for one answer on this assistant, and the cheapest assistant's rate
 * beside it so a dearer one can be marked. Nulls while the rate card loads;
 * `applies` false for a worker subscriber, who is not charged per answer.
 */
export function useAnswerRate(platform: string): { rate: number | null; base: number | null; applies: boolean } {
  const { rates } = useCreditRates()
  const { credits } = useCredits()
  return {
    rate: quoteCredits(rates, CREDIT_ACTION_KEYS.llmPromptSample, 1, platform),
    base: quoteCredits(rates, CREDIT_ACTION_KEYS.llmPromptSample, 1),
    applies: credits?.mode === "credits",
  }
}
