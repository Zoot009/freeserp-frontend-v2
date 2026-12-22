"use client"

import * as React from "react"
import Image from "next/image"
import { usePathname, useSearchParams } from "next/navigation"
import { useTranslations } from "next-intl"
import { Link } from "@/i18n/navigation"
import {
  LayoutDashboard,
  LineChart,
  KeyRound,
  Zap,
  Sparkles,
  Search,
  ScanSearch,
  ChevronsUpDown,
  Youtube,
  MapPin,
  Map,
  Navigation,
  Store,
  FileSearch,
  ShoppingCart,
  ShoppingBag,
  Package,
  Tag,
  Users,
  Link2,
  Bot,
  Megaphone,
  FileStack,
  BookOpenCheck,
  BadgeCheck,
  PenLine,
  MessageSquareText,
  Lock,
} from "lucide-react"
import { UserMenu } from "@/components/dashboard/user-menu"
import { useAuth } from "@/lib/auth"
import { usePaidAccess } from "@/hooks/use-paid-access"
import { startingMonthlyPrice, useCreditRates } from "@/lib/credits"
import { PAID_TOOLS_GATE, PLANS_HREF } from "@/components/dashboard/paid-tool-gate"
import { track } from "@/lib/analytics"
import {
  ChatGptMarkIcon,
  ClaudeMarkIcon,
  GeminiMarkIcon,
  PerplexityMarkIcon,
} from "@/components/dashboard/platform-marks"
import { Badge } from "@/components/ui/badge"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar"

export type Item = { key: string; url: string; icon: React.ComponentType<{ className?: string }>; soon?: boolean }

// The only tools a free account can run while PAID_TOOLS_GATE is on. Everything
// else in the nav (bar `soon` and the in-house TEAM group) is then behind
// requirePaidTool on the server and gets a "Paid" tag. With the gate off (the
// default) there are no tags: every tool is open and credits decide.
export const FREE_KEYS = new Set(["overview", "googleTracker", "keywords"])

// Overview sits above the first group label, on its own — it is the page every
// other item is a drill-down from, so filing it under a category would put the
// root of the product inside one of its branches.
const PRIMARY: Item[] = [{ key: "overview", url: "/dashboard", icon: LayoutDashboard }]

export const SEARCH_ENGINE: Item[] = [
  // Key predates the rename. The tracker is engine-neutral now — the engine is
  // chosen per keyword in the add modal — so the LABEL is "Keyword Rank
  // Tracker". Renaming the key would mean coordinated edits across every
  // message file for no user-visible gain, and one miss is a runtime error.
  { key: "googleTracker", url: "/dashboard/projects", icon: LineChart },
  { key: "quickSerp", url: "/dashboard/serp-checker", icon: Zap },
  // Its own project list, separate from the web projects above — which is also
  // why it isn't a card on the SEO Dashboard: that page is scoped to one web
  // project at a time and a YouTube panel would have nothing to scope to.
  { key: "youtubeTracker", url: "/dashboard/youtube", icon: Youtube },
]

// Everything for a Google Business Profile (GMB): fixing it, posting to it,
// answering its reviews, then the audit that scores it and the grid that tracks
// where it ranks. The Maps Audit moved here from the audits: someone looking for
// GMB tools looks here first, and it shares its listing data with these tools.
export const GMB: Item[] = [
  { key: "gmbOptimizer", url: "/dashboard/gmb/profile-optimizer", icon: BadgeCheck },
  { key: "gmbPostCreator", url: "/dashboard/gmb/post-creator", icon: PenLine },
  { key: "gmbReviewManager", url: "/dashboard/gmb/review-manager", icon: MessageSquareText },
  { key: "mapsAudit", url: "/dashboard/google-maps-audit", icon: Store },
  { key: "mapsTracker", url: "/dashboard/google-maps-tracker", icon: MapPin },
  { key: "bingMapsTracker", url: "/dashboard/bing-maps-tracker", icon: Map, soon: true },
  { key: "appleMapsTracker", url: "/dashboard/apple-maps-tracker", icon: Navigation, soon: true },
]

// Every prompt you run on ONE platform, across every brand, with that
// platform's own aggregate numbers. These are the only LLM-tracker entries in
// the nav now — the brand-scoped AI Prompt Tracker entry was removed, though
// /dashboard/ai-prompt-tracker still exists and these pages still link into it.
//
// An earlier version of this file argued against exactly this, on the grounds
// that four menu items "would promise four views that do not exist". They exist
// now — each is a real route backed by GET /api/llm-tracker/platforms/:platform.
// Ordered by how much of the market each assistant answers for, not
// alphabetically and not in the backend's array order: a nav list is read, not
// iterated, and the one most people came to check belongs at the top of it.
export const AI_PLATFORMS: Item[] = [
  // The way back to all four at once. /dashboard/ai-prompt-tracker already
  // lists every brand with its score on each assistant -- the cross-assistant
  // view this group otherwise has no entrance to. Its nav entry was dropped
  // when the four platform pages were added, which left the hub reachable
  // only from buttons INSIDE those pages: you had to already be somewhere to
  // get to the thing that shows you everywhere.
  //
  // Named "All Assistants", not "AI Overview". AI Overview is Google's SERP
  // feature and already means that in this product -- a column on the keyword
  // table, a tab on the keyword page, a band on the maps grid. Two different
  // things under one name in one sidebar is a bug waiting to be reported.
  { key: "aiAllAssistants", url: "/dashboard/ai-prompt-tracker", icon: LayoutDashboard },
  { key: "platformChatgpt", url: "/dashboard/ai-platforms/chatgpt", icon: ChatGptMarkIcon },
  { key: "platformGemini", url: "/dashboard/ai-platforms/gemini", icon: GeminiMarkIcon },
  { key: "platformClaude", url: "/dashboard/ai-platforms/claude", icon: ClaudeMarkIcon },
  { key: "platformPerplexity", url: "/dashboard/ai-platforms/perplexity", icon: PerplexityMarkIcon },
]

export const AUDIT: Item[] = [
  // Two routes, not one page with a mode toggle. They share a crawler and a
  // report, but each is a tool someone comes here to use by name, with its own
  // URL, title and history.
  { key: "websiteAudit", url: "/dashboard/site-audit", icon: ScanSearch },
  { key: "pageAudit", url: "/dashboard/page-audit", icon: FileSearch },
  // Is this site ready to spend money on Google Ads: landing pages, tracking, speed, keywords and a budget forecast.
  { key: "adsAnalysis", url: "/dashboard/ads-analysis", icon: Megaphone },
  { key: "competitorAnalysis", url: "/dashboard/competitor-analysis", icon: Users },
  { key: "aiInternalLinking", url: "/dashboard/ai-internal-linking", icon: Link2 },
  { key: "aeoAudit", url: "/dashboard/aeo-audit", icon: Bot },
]

// The in-house team's own tools, shown only to the shared team account.
export const TEAM: Item[] = [
  { key: "reportBuilder", url: "/dashboard/report-builder", icon: FileStack },
  { key: "chatbotBuilder", url: "/dashboard/chatbot-builder", icon: Bot },
  { key: "gbpManager", url: "/dashboard/gbp-manager", icon: Store },
  { key: "caseStudies", url: "/dashboard/case-studies", icon: BookOpenCheck },
]

export const TOOLS: Item[] = [
  { key: "keywords", url: "/dashboard/keywords", icon: KeyRound },
  { key: "keywordMagic", url: "/dashboard/keyword-magic", icon: Sparkles },
  // Page Score Checker was removed: it scored a single URL from a plain fetch,
  // which the Website Audit above does properly — real browser, 63 rules, and it
  // can crawl the whole site. Two tools measuring the same thing to different
  // depths only raised the question of which number to believe.
  { key: "keywordAnalysis", url: "/dashboard/keyword-analysis", icon: Search },
]

// Nothing here routes anywhere yet. Every item is `soon`, which renders disabled
// with a badge rather than as a link into a 404.
const COMING_SOON: Item[] = [
  { key: "amazon", url: "/dashboard/amazon", icon: ShoppingCart, soon: true },
  { key: "flipkart", url: "/dashboard/flipkart", icon: ShoppingBag, soon: true },
  { key: "temu", url: "/dashboard/temu", icon: Package, soon: true },
  { key: "ebay", url: "/dashboard/ebay", icon: Tag, soon: true },
]

function isActive(url: string, pathname: string | null, search: string | null): boolean {
  if (!pathname) return false
  const p = pathname.replace(/^\/(en|es|fr|de)(?=\/)/, "")
  const [path, query] = url.split("?")
  if (path === "/dashboard") return p === "/dashboard"
  if (!(p === path || p.startsWith(path + "/"))) return false
  // An entry may pin itself to a query value; one without a query matches
  // whatever the query happens to be.
  if (!query) return true
  const [k, v] = query.split("=")
  return new URLSearchParams(search ?? "").get(k!) === v
}

type Props = React.ComponentProps<typeof Sidebar> & {
  name: string
  plan: string
  initial: string
}

export function AppSidebar({ name, plan, initial, ...props }: Props) {
  const t = useTranslations("dashboardNav")
  const tGate = useTranslations("paidGate")
  const { user } = useAuth()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const search = searchParams.toString()
  const { setOpenMobile } = useSidebar()
  // The account's real access (same answer as the server's paid-tool gate). A
  // paying account sees no tags at all — everything is open to it. Until the
  // answer arrives (null), restricted tools keep their tag.
  const { paid } = usePaidAccess(user?.id)
  const { rates } = useCreditRates()
  const fromPrice = startingMonthlyPrice(rates)

  // On phones the sidebar is a sheet over the page: close it once a link takes you somewhere.
  React.useEffect(() => setOpenMobile(false), [pathname, search, setOpenMobile])

  // Google Maps Tracker and the AI Prompt Tracker were both allowlisted once,
  // each because it spends DataForSEO money per action with no billing in front
  // of it. Credits are that billing now, so the lists are plain constants and
  // the links are simply links.

  // Hairline above every group but the first, drawn as a pseudo-element so it
  // costs no layout and the two states stay pixel-identical. On the rail the
  // label is invisible, so the line slides down into the middle of the gap it
  // leaves and becomes the only thing separating one cluster of icons from the
  // next; expanded, it sits above the label as a section rule. A transform
  // moves it, not a margin, so nothing below it shifts either way.
  const DIVIDER =
    "before:pointer-events-none before:absolute before:inset-x-2 before:top-0 before:h-px before:bg-sidebar-border before:transition-transform before:duration-200 before:ease-linear group-data-[collapsible=icon]:before:translate-y-[10px]"

  const Group = ({ labelKey, items, tags = PAID_TOOLS_GATE }: { labelKey?: string; items: Item[]; tags?: boolean }) => (
    <SidebarGroup className={labelKey ? DIVIDER : undefined}>
      {labelKey && <SidebarGroupLabel>{t(labelKey)}</SidebarGroupLabel>}
      <SidebarMenu>
        {items.map((it) => {
          const Icon = it.icon
          if (it.soon) {
            return (
              <SidebarMenuItem key={it.url}>
                <SidebarMenuButton
                  disabled
                  tooltip={`${t(it.key)} (${t("soon")})`}
                  className="cursor-not-allowed opacity-60"
                >
                  <Icon />
                  <span>{t(it.key)}</span>
                  <Badge variant="secondary" className="ml-auto text-[10px] px-1.5 py-0">
                    {t("soon")}
                  </Badge>
                </SidebarMenuButton>
              </SidebarMenuItem>
            )
          }
          const restricted = PAID_TOOLS_GATE && !FREE_KEYS.has(it.key)
          // Still a link: the page shows the demo and says what a plan costs.
          const locked = restricted && paid !== true
          return (
            <SidebarMenuItem key={it.url}>
              <SidebarMenuButton
                asChild
                isActive={isActive(it.url, pathname, search)}
                // The icon rail hides the tag, so the tooltip carries it.
                tooltip={locked ? `${t(it.key)} · ${t("paidTag")}` : t(it.key)}
              >
                <Link href={it.url} onClick={() => setOpenMobile(false)}>
                  <Icon />
                  <span>{t(it.key)}</span>
                  {tags && paid !== true && (
                    <Badge
                      variant={restricted ? "secondary" : "outline"}
                      className="ml-auto gap-0.5 text-[10px] px-1.5 py-0 group-data-[collapsible=icon]:hidden"
                    >
                      {locked && <Lock className="size-2.5" aria-hidden />}
                      {t(restricted ? "paidTag" : "freeTag")}
                    </Badge>
                  )}
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
          )
        })}
      </SidebarMenu>
    </SidebarGroup>
  )

  return (
    <Sidebar variant="inset" collapsible="icon" {...props}>
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" asChild>
              <Link href="/dashboard">
                <Image src="/logo.png" alt="FreeSERP" width={32} height={32} className="size-8 rounded-lg object-contain" priority />
                <div className="flex flex-col gap-0.5 leading-none">
                  <span className="font-semibold">FreeSERP</span>
                  <span className="text-xs text-muted-foreground">Rank Tracker</span>
                </div>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>

      <SidebarContent className="scrollbar-thin overflow-y-auto" data-lenis-prevent>
        {user?.inhouse && <Group labelKey="teamTools" items={TEAM} tags={false} />}
        <Group items={PRIMARY} />
        <Group labelKey="searchEngine" items={SEARCH_ENGINE} />
        <Group labelKey="gmb" items={GMB} />
        <Group labelKey="aiPlatforms" items={AI_PLATFORMS} />
        <Group labelKey="auditAnalysis" items={AUDIT} />
        <Group labelKey="tools" items={TOOLS} />
        {/*<Group labelKey="comingSoon" items={COMING_SOON} />*/}
      </SidebarContent>

      <SidebarFooter>
        {/* What the locks cost to open, said once, where every locked tool can see it. */}
        {PAID_TOOLS_GATE && paid === false && fromPrice && (
          <a
            href={PLANS_HREF}
            target="_blank"
            rel="noopener"
            onClick={() => track("upgrade_cta_clicked", { placement: "sidebar" })}
            className="mx-2 flex items-center gap-2 rounded-lg border border-brand/25 bg-brand/6 px-3 py-2 text-xs group-data-[collapsible=icon]:hidden"
          >
            <Lock className="size-3.5 shrink-0 text-brand" aria-hidden />
            <span className="min-w-0 flex-1 leading-snug">
              <span className="font-semibold">{tGate("sidebarFrom", { price: fromPrice })}</span>
              <span className="block text-muted-foreground">{tGate("sidebarUnlock")}</span>
            </span>
          </a>
        )}
        <SidebarMenu>
          <SidebarMenuItem>
            {/* Opens UPWARD, aligned to the row's left edge, so it stays inside
                the sidebar column instead of spilling rightward across the
                content panel. The menu is narrower than the expanded sidebar, so
                it fits; on the icon rail Radix flips it away from the edge. */}
            <UserMenu side="top" align="start">
              <SidebarMenuButton
                size="lg"
                // Neutral while the menu is open, NOT sidebar-accent: that pair
                // is the blue "active nav item" treatment, so the trigger lit up
                // brand blue against an otherwise neutral menu and read as
                // selected rather than open.
                className="data-[state=open]:bg-muted data-[state=open]:text-foreground"
              >
                <div className="flex aspect-square size-8 items-center justify-center rounded-full bg-brand text-sm font-bold text-white">
                  {initial}
                </div>
                <div className="flex min-w-0 flex-col leading-none">
                  <span data-private className="truncate text-sm font-medium capitalize">{name}</span>
                  <span className="text-xs text-muted-foreground">{plan}</span>
                </div>
                <ChevronsUpDown className="ml-auto size-4 shrink-0" />
              </SidebarMenuButton>
            </UserMenu>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  )
}
