"use client"

import { useEffect, type ReactNode } from "react"
import { track, trackOnce } from "@/lib/analytics"
import { useTranslations } from "next-intl"
import { Coins, ExternalLink, Lock } from "lucide-react"
import { useAuth } from "@/lib/auth"
import { usePaidAccess } from "@/hooks/use-paid-access"
import { BUY_CREDITS_HREF, startingMonthlyPrice, useCreditRates, useCredits } from "@/lib/credits"
import { useIsDemoView } from "@/components/dashboard/demo-banner"

// The paid tools. A free account sees the tool's own page, like everyone else:
// its list with the Nike demo pinned first, ready to open. A notice on top says
// — before anything is typed — that running it needs a plan, and what one
// costs. Running anything is refused by the server (requirePaidPlan), and
// lib/api.ts turns that refusal into the upgrade dialog, so this is the
// friendly face of a real lock, not the lock.
//
// Plans open in a NEW TAB: what the user already typed into the tool stays on
// this page, and usePaidAccess re-checks when they come back, so the notice
// clears and the same form can run.

export type PaidTool =
  | "mapsAudit"
  | "adsAnalysis"
  | "competitorAnalysis"
  | "internalLinks"
  | "aeoAudit"
  | "keywordMagic"
  | "keywordScore"
  | "youtubeTracker"
  | "mapsTracker"
  | "aiPromptTracker"
  | "siteAudit"
  | "pageAudit"
  | "serpChecker"
  | "competitorSpy"
  | "searchConsole"
  | "gmbOptimizer"
  | "gmbPostCreator"
  | "gmbReviewManager"

const TOOL_NAMES: Record<PaidTool, string> = {
  mapsAudit: "Google Maps Audit",
  adsAnalysis: "Google Ads Analysis",
  competitorAnalysis: "Competitor Analysis",
  internalLinks: "Internal Links Analysis",
  aeoAudit: "AEO & GEO Audit",
  keywordMagic: "Keyword Magic Tool",
  keywordScore: "Keyword Score Checker",
  youtubeTracker: "YouTube Rank Tracker",
  mapsTracker: "Google Maps Rank Tracker",
  aiPromptTracker: "AI Prompt Tracker",
  siteAudit: "Site Audit",
  pageAudit: "Page Audit",
  serpChecker: "Quick SERP Checker",
  competitorSpy: "Competitor Tracking",
  searchConsole: "Search Console",
  gmbOptimizer: "GMB Profile Optimizer",
  gmbPostCreator: "GMB Post Creator",
  gmbReviewManager: "GMB Review Manager",
}

export const PLANS_HREF = "/dashboard/billing"

// Plan lock on the tools. Off (default): every tool is open, no Paid tags, and
// the credit balance decides. "true" brings back the tags, the plan notice and
// the locks. Flip PAID_TOOLS_GATE on the backend with it.
export const PAID_TOOLS_GATE = process.env.NEXT_PUBLIC_PAID_TOOLS_GATE === "true"

export function PaidToolGate({ tool, demoHref, children }: { tool: PaidTool; demoHref?: string; children: ReactNode }) {
  const { user } = useAuth()
  const { paid } = usePaidAccess(user?.id)
  const { credits } = useCredits()
  // The demo has its own banner; null means the URL isn't read yet.
  const demo = useIsDemoView()
  const name = TOOL_NAMES[tool]
  const planLocked = PAID_TOOLS_GATE && paid === false
  // Allowed in, but nothing left to spend: the plan is not the problem, the balance is.
  const outOfCredits = (paid === true || !PAID_TOOLS_GATE) && credits?.mode === "credits" && credits.balance <= 0
  // Funnel: a free account opened a paid tool (once per tool per session).
  useEffect(() => {
    if (planLocked && demo === false) trackOnce("restricted_tool_accessed", { tool }, `restricted:${tool}`)
  }, [planLocked, demo, tool])
  return (
    <>
      {demo === false && planLocked && <PlanNotice name={name} demoHref={demoHref} />}
      {demo === false && outOfCredits && <CreditsNotice name={name} />}
      {children}
    </>
  )
}

/** A plan / top-up link that keeps this tab (and its half-filled form) intact. */
export function NewTabCta({ href, children, placement }: { href: string; children: ReactNode; placement: string }) {
  const t = useTranslations("paidGate")
  return (
    <a
      href={href}
      onClick={() => track("upgrade_cta_clicked", { placement })}
      target="_blank"
      rel="noopener"
      className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-brand px-3.5 text-[12.5px] font-semibold text-white transition-colors hover:bg-brand-deep"
    >
      {children}
      <ExternalLink className="size-3.5 opacity-80" aria-hidden />
      <span className="sr-only">{t("newTab")}</span>
    </a>
  )
}

function Notice({ icon, children, cta }: { icon: ReactNode; children: ReactNode; cta: ReactNode }) {
  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-brand/25 bg-brand/6 px-[var(--page-pad)] py-3 text-[13px]"
    >
      <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-brand/15 text-brand">{icon}</span>
      <p className="min-w-0 flex-1 leading-snug">{children}</p>
      {cta}
    </div>
  )
}

/**
 * The demo link is a plain <a>, not <Link>: the demo can live on this same path
 * behind a query (Keyword Magic's ?view=demo), and useIsDemoView only re-reads
 * the query when the path changes — a client-side hop would keep this strip.
 */
function PlanNotice({ name, demoHref }: { name: string; demoHref?: string }) {
  const t = useTranslations("paidGate")
  const { rates } = useCreditRates()
  const from = startingMonthlyPrice(rates)
  return (
    <Notice icon={<Lock className="size-3.5" aria-hidden />} cta={<NewTabCta href={PLANS_HREF} placement={`tool_banner:${name}`}>{t("viewPlans")}</NewTabCta>}>
      <span className="font-semibold">{t("needsPlan", { name })}</span>{" "}
      {from && <span className="font-medium">{t("plansFrom", { price: from })} </span>}
      <span className="text-muted-foreground">
        {demoHref
          ? t.rich("browseDemo", {
              demo: (chunks) => (
                <a href={demoHref} className="font-medium text-brand hover:underline">
                  {chunks}
                </a>
              ),
            })
          : t("browse")}{" "}
        {t("newTabNote")}
      </span>
    </Notice>
  )
}

function CreditsNotice({ name }: { name: string }) {
  const t = useTranslations("paidGate")
  return (
    <Notice icon={<Coins className="size-3.5" aria-hidden />} cta={<NewTabCta href={BUY_CREDITS_HREF} placement={`credits_banner:${name}`}>{t("topUp")}</NewTabCta>}>
      <span className="font-semibold">{t("outOfCredits")}</span>{" "}
      <span className="text-muted-foreground">{t("creditsBody", { name })}</span>
    </Notice>
  )
}
