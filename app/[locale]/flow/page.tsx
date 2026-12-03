"use client"

import { useEffect, useMemo, useState } from "react"
import Image from "next/image"
import { useRouter } from "@/i18n/navigation"
import { useTranslations } from "next-intl"
import { LanguageSwitcher } from "@/components/language-switcher"
import { api, ApiError } from "@/lib/api"
import { useAuth } from "@/lib/auth"
import { track, trackOnce } from "@/lib/analytics"
import { cn } from "@/lib/utils"
import {
  useCreditRates,
  formatCredits,
  formatPrice,
  type CreditPlan,
} from "@/lib/credits"
import { Progress } from "@/components/ui/progress"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { Checkbox } from "@/components/ui/checkbox"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Check } from "lucide-react"

// Labels live in messages (flow.roles.*, flow.experience.*, flow.focus.*); the
// keys are what the API and analytics store, so they never change with language.
const ROLE_OPTIONS = ["business_owner", "marketing_head", "in_house_team", "freelancer", "agency", "other"]
const OTHER_MAX = 120
const EXPERIENCE_OPTIONS = ["guidance", "independent", "expert", "unsure"]
const FOCUS_OPTIONS = ["rank_tracking", "keyword_research", "competitor", "content", "backlinks", "local", "ai_visibility", "unsure"]
// Display names per rate-card plan key, matching credit-pricing.tsx so the
// onboarding step and the pricing page cannot name the same tier differently.
// `recommended` is the tier the step's "For you" badge lands on — the same one
// the pricing page marks most popular.
const PLAN_COPY: Record<string, { name: string; recommended?: boolean }> = {
  "plan:starter-monthly": { name: "Starter" },
  "plan:pro-monthly": { name: "Pro", recommended: true },
  "plan:agency-3k-monthly": { name: "Agency" },
}
// The free tier is not on the rate card; it is the default selection so the
// plan step's Continue works without a choice and never lands on checkout.
const FREE_PLAN_KEY = "free"

// Offline fallback, mirroring DEFAULT_CREDIT_RATES in the backend's
// credits/catalog.ts. GET /api/credits/rates is the source of truth; this only
// keeps the step from rendering an empty card row if that call fails.
const FALLBACK_PLANS: CreditPlan[] = [
  { key: "plan:starter-monthly", credits: 500, priceCents: 900, currency: "USD" },
  { key: "plan:pro-monthly", credits: 4000, priceCents: 4900, currency: "USD" },
  { key: "plan:agency-3k-monthly", credits: 12500, priceCents: 12900, currency: "USD" },
]
const FALLBACK_FREE_MONTHLY = 100
const PLAN_FEATURES = ["feature1", "feature2", "feature3", "feature4", "feature5"] as const
const TOTAL_STEPS = 4

// Reusable selectable card (radio / checkbox) matching the Semrush option rows.
function OptionCard({ active, control, label, onClick }: { active: boolean; control: React.ReactNode; label: string; onClick?: () => void }) {
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onClick}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onClick?.() } }}
      className={cn(
        "flex cursor-pointer select-none items-center gap-3 rounded-lg border bg-background px-4 py-3.5 transition-all",
        active ? "border-primary bg-primary/5 ring-1 ring-primary" : "border-input hover:border-muted-foreground/40",
      )}
    >
      {/* Control is purely visual — the whole row's onClick owns the toggle, so
          clicks never double-fire via label→control forwarding. */}
      <span className="pointer-events-none">{control}</span>
      <span className="text-sm font-medium text-foreground">{label}</span>
    </div>
  )
}

/**
 * Where an existing account was headed when the dashboard sent it here for its
 * missing role (an email's deep link, a bookmark). Internal paths only, like
 * login's ?next, so it can't become an open redirect.
 */
function readNext(): string | null {
  if (typeof window === "undefined") return null
  const next = new URLSearchParams(window.location.search).get("next")
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return null
  return next
}

export default function FlowPage() {
  const t = useTranslations("flow")
  const router = useRouter()
  const { user, loading, refreshUser } = useAuth()

  const [step, setStep] = useState(1)
  const [role, setRole] = useState<string | null>(null)
  const [otherText, setOtherText] = useState("")
  const [experience, setExperience] = useState<string | null>(null)
  const [focuses, setFocuses] = useState<string[]>([])
  const [selectedPlanKey, setSelectedPlanKey] = useState(FREE_PLAN_KEY)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [ready, setReady] = useState(false)

  // A validation message belongs to the step that raised it.
  useEffect(() => setError(""), [step])

  useEffect(() => {
    if (loading || ready) return
    if (!user) { router.replace("/login"); return }
    if (!user.emailVerified) { router.replace("/verify-email"); return }
    if (user.occupationRole) { router.replace(readNext() ?? "/dashboard"); return }
    setReady(true)
    trackOnce("onboarding_started")
  }, [user, loading, ready, router])

  const needsOther = role === "other"
  const toggleFocus = (key: string) =>
    setFocuses((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]))

  // Prices, credit allowances and the free monthly grant all come from the
  // same rows that get charged, so what this step quotes and what Stripe bills
  // cannot drift apart.
  const { rates, loading: ratesLoading } = useCreditRates()
  const plans = useMemo(() => {
    const list = rates?.plans?.length ? rates.plans : FALLBACK_PLANS
    // The endpoint makes no ordering promise, and a card row that is not
    // cheapest-first reads as three unrelated prices rather than one scale.
    return list.filter((p) => PLAN_COPY[p.key]).sort((a, b) => (a.priceCents ?? 0) - (b.priceCents ?? 0))
  }, [rates])
  const freeMonthly = rates?.freeMonthly ?? FALLBACK_FREE_MONTHLY
  // null = the free plan (also the fallback if a paid key vanishes from the rates).
  const selectedPlan = plans.find((p) => p.key === selectedPlanKey) ?? null
  const pickPlan = (key: string) => {
    setSelectedPlanKey(key); setError("")
    track("plan_selected", { plan: key.replace(/^plan:/, "") })
  }

  const submitRole = async () => {
    if (!role || (needsOther && !otherText.trim())) { setError(t("roleError")); return }
    setError(""); setBusy(true)
    try {
      await api.put("/api/me/occupation", { role, ...(needsOther ? { otherText: otherText.trim() } : {}) })
      track("flow_role", { role })
      track("onboarding_step_completed", { step: 1, name: "role", value: role })
      await refreshUser()
      // An existing account sent here on its way somewhere (an email's link):
      // the role was the only thing missing, so go there now. The experience,
      // focus and plan steps are for new sign-ups; a free user never lands on
      // checkout without choosing a plan.
      const next = readNext()
      if (next) { track("flow_skip_to_next", { next: next.split("?")[0] }); router.replace(next); return }
      setStep(2)
    } catch (err: unknown) {
      setError(err instanceof ApiError ? err.message : t("saveError"))
    } finally { setBusy(false) }
  }

  // Every sign-up path (email, Google, Facebook, GitHub, email code, One Tap)
  // ends here, so this is where a new account is sent to "Create your first
  // project". The projects page fills it in from the marketing checker's
  // domain and keyword when there are any.
  const goToDashboard = () => {
    track("flow_choose_plan", { plan: "free" })
    track("onboarding_completed", { plan: "free" })
    router.push("/dashboard/projects?create=1")
  }

  // Credit tiers check out by slug — the rate card knows plans by their key,
  // and the server resolves it to a plan id. No worker count and no interval:
  // a credit plan is one flat monthly subscription.
  const startCheckout = async () => {
    if (!selectedPlan) return
    const planSlug = selectedPlan.key.replace(/^plan:/, "")
    setError(""); setBusy(true)
    track("flow_choose_plan", { plan: planSlug, credits: selectedPlan.credits })
    track("onboarding_completed", { plan: planSlug })
    try {
      const data = await api.post<{ url?: string }>("/api/billing/checkout", { planSlug })
      if (!data?.url) throw new Error(t("checkoutError"))
      window.location.href = data.url
    } catch (err) {
      // The tier exists but has no Stripe price wired up yet — say so plainly
      // rather than leaving the button spinning on a generic failure.
      if (err instanceof ApiError && (err.code === "plan_not_purchasable" || err.code === "checkout_unconfigured")) {
        setError(t("planUnavailable"))
        setBusy(false)
        return
      }
      setError(err instanceof ApiError ? err.message : t("checkoutError"))
      setBusy(false)
    }
  }

  if (!ready) return <main className="grid min-h-screen place-items-center bg-background text-sm text-muted-foreground">{t("loading")}</main>

  const showProgress = step <= 3
  const progressPct = (step / TOTAL_STEPS) * 100

  return (
    <main className="min-h-screen bg-background text-foreground">
      {/* The language picker is visible from the first question on, like on
          signup: someone who landed in the wrong language can fix it here. */}
      <div className="flex items-center justify-between px-8 py-7">
        <Image src="/logo.png" alt="FreeSERP" width={36} height={36} priority />
        <LanguageSwitcher />
      </div>

      <div className="mx-auto w-full max-w-xl px-6 pb-20">
        {showProgress && (
          <div className="mb-8">
            <p className="mb-2 text-sm text-muted-foreground">{t("progress")}</p>
            <Progress value={progressPct} className="h-1.5" />
          </div>
        )}

        {/* Step 1 — Role */}
        {step === 1 && (
          <>
            <h1 className="mb-6 text-3xl font-bold tracking-tight">{t("roleTitle")}</h1>
            <RadioGroup value={role ?? ""} onValueChange={(v) => { setRole(v); setError("") }} className="gap-3">
              {ROLE_OPTIONS.map((key) => (
                <OptionCard
                  key={key}
                  active={role === key}
                  label={t(`roles.${key}`)}
                  onClick={() => { setRole(key); setError("") }}
                  control={<RadioGroupItem value={key} />}
                />
              ))}
            </RadioGroup>
            {needsOther && (
              <Input className="mt-3" autoFocus maxLength={OTHER_MAX} placeholder={t("otherPlaceholder")} value={otherText} onChange={(e) => { setOtherText(e.target.value); setError("") }} />
            )}
            {error && <p className="mt-4 text-sm text-destructive">{error}</p>}
            <Button size="lg" className="mt-8 w-full" onClick={submitRole} disabled={busy}>{busy ? t("saving") : t("continue")}</Button>
          </>
        )}

        {/* Step 2 — Experience */}
        {step === 2 && (
          <>
            <h1 className="mb-6 text-3xl font-bold tracking-tight">{t("experienceTitle")}</h1>
            <RadioGroup value={experience ?? ""} onValueChange={(v) => { setExperience(v); setError("") }} className="gap-3">
              {EXPERIENCE_OPTIONS.map((key) => (
                <OptionCard key={key} active={experience === key} label={t(`experience.${key}`)} onClick={() => { setExperience(key); setError("") }} control={<RadioGroupItem value={key} />} />
              ))}
            </RadioGroup>
            {error && <p role="alert" className="mt-4 text-sm text-destructive">{error}</p>}
            <div className="mt-8 flex gap-3">
              <Button size="lg" variant="ghost" onClick={() => setStep(1)}>{t("back")}</Button>
              {/* Never disabled: a dead button gets clicked repeatedly with no
                  feedback, so an incomplete step says what is missing instead. */}
              <Button size="lg" className="flex-1" onClick={() => {
                if (!experience) { setError(t("experienceError")); return }
                track("flow_experience", { experience }); track("onboarding_step_completed", { step: 2, name: "experience", value: experience }); setStep(3)
              }}>{t("continue")}</Button>
            </div>
          </>
        )}

        {/* Step 3 — Focuses (multi) */}
        {step === 3 && (
          <>
            <h1 className="mb-1 text-3xl font-bold tracking-tight">{t("focusTitle")}</h1>
            <p className="mb-5 text-sm text-muted-foreground">{t("focusSubtitle")}</p>
            <div className="grid gap-3">
              {FOCUS_OPTIONS.map((key) => (
                <OptionCard
                  key={key}
                  active={focuses.includes(key)}
                  label={t(`focus.${key}`)}
                  onClick={() => { toggleFocus(key); setError("") }}
                  control={<Checkbox checked={focuses.includes(key)} />}
                />
              ))}
            </div>
            {error && <p role="alert" className="mt-4 text-sm text-destructive">{error}</p>}
            <div className="mt-8 flex gap-3">
              <Button size="lg" variant="ghost" onClick={() => setStep(2)}>{t("back")}</Button>
              <Button size="lg" className="flex-1" onClick={() => {
                if (focuses.length === 0) { setError(t("focusError", { notSure: t("focus.unsure") })); return }
                track("flow_focuses", { focuses }); track("onboarding_step_completed", { step: 3, name: "focuses", value: focuses.join(",") }); setStep(4)
              }}>{t("continue")}</Button>
            </div>
          </>
        )}

        {/* Step 4 — Plan match */}
        {step === 4 && (
          <>
            <h1 className="text-3xl font-bold tracking-tight">{t("planTitle")}</h1>
            <p className="mt-2 text-sm text-muted-foreground">{t("planSubtitle")}</p>

            {(() => {
              const cardCls = (active: boolean) => cn(
                "relative rounded-xl border p-3.5 text-left transition-all",
                active ? "border-primary bg-primary/5 ring-2 ring-primary" : "border-input hover:border-muted-foreground/40",
              )
              const tick = <Check aria-hidden className="absolute right-2.5 top-2.5 size-4 rounded-full bg-primary p-0.5 text-primary-foreground" />
              return (
                <div className="mt-5 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  <button type="button" aria-pressed={!selectedPlan} onClick={() => pickPlan(FREE_PLAN_KEY)} className={cardCls(!selectedPlan)}>
                    {!selectedPlan && tick}
                    <div className="text-sm font-semibold">{t("free")}</div>
                    <div className="mt-1 text-lg font-bold">$0<span className="text-xs font-normal text-muted-foreground">{t("perMonthShort")}</span></div>
                    <div className="mt-1 text-[11px] text-muted-foreground">{t("creditsPerMonth", { credits: formatCredits(freeMonthly) })} · {t("noCard")}</div>
                  </button>
                  {ratesLoading && plans.length === 0
                    ? [0, 1, 2].map((i) => <div key={i} className="h-[86px] animate-pulse rounded-xl border border-input bg-muted/40" />)
                    : plans.map((plan) => {
                        const copy = PLAN_COPY[plan.key]
                        const active = selectedPlan?.key === plan.key
                        return (
                          <button type="button" key={plan.key} aria-pressed={active} onClick={() => pickPlan(plan.key)} className={cardCls(active)}>
                            {copy.recommended && <span className="absolute -top-2 left-3 rounded-full bg-primary px-2 py-0.5 text-[10px] font-semibold text-primary-foreground">{t("popular")}</span>}
                            {active && tick}
                            <div className="text-sm font-semibold">{copy.name}</div>
                            <div className="mt-1 text-lg font-bold">{formatPrice(plan.priceCents, plan.currency)}<span className="text-xs font-normal text-muted-foreground">{t("perMonthShort")}</span></div>
                            <div className="mt-1 text-[11px] text-muted-foreground">{t("creditsPerMonth", { credits: formatCredits(plan.credits) })}</div>
                          </button>
                        )
                      })}
                </div>
              )
            })()}

            <ul className="mt-5 space-y-2">
              {PLAN_FEATURES.map((f) => (
                <li key={f} className="flex items-start gap-2 text-sm text-foreground"><Check className="mt-0.5 size-4 shrink-0 text-primary" />{t(f)}</li>
              ))}
            </ul>

            <p className="mt-5 text-sm font-medium">
              {selectedPlan
                ? <>{PLAN_COPY[selectedPlan.key].name} — {formatPrice(selectedPlan.priceCents, selectedPlan.currency)}<span className="font-normal text-muted-foreground">{t("paidSummaryRest", { credits: formatCredits(selectedPlan.credits) })}</span></>
                : <>{t("free")} — $0<span className="font-normal text-muted-foreground">{t("freeSummaryRest", { credits: formatCredits(freeMonthly) })}</span></>}
            </p>
            {error && <p role="alert" className="mt-3 text-sm text-destructive">{error}</p>}

            {/* One Continue, never disabled by the plan choice: Free (the default)
                goes straight to the dashboard; a paid tier says it leads to payment. */}
            <div className="mt-4 space-y-2">
              <Button size="lg" className="w-full" onClick={selectedPlan ? startCheckout : goToDashboard} disabled={busy}>
                {busy ? t("startingCheckout") : selectedPlan
                  ? t("continuePaid", { price: formatPrice(selectedPlan.priceCents, selectedPlan.currency) })
                  : t("continueFree")}
              </Button>
              {selectedPlan && (
                <Button size="lg" variant="ghost" className="w-full" onClick={goToDashboard} disabled={busy}>{t("skipFree", { credits: formatCredits(freeMonthly) })}</Button>
              )}
            </div>
            <p className="mt-3 text-center text-xs text-muted-foreground">{t("commitment")}</p>
          </>
        )}
      </div>
    </main>
  )
}
