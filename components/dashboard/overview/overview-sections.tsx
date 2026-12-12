"use client"

/**
 * The Overview's launcher: Quick Actions, the full tool catalogue and the tools
 * this browser opened last. The numbers above and the cards below are the
 * project's; this part is about getting to a tool in one click.
 */

import { useEffect, useMemo, useState } from "react"
import { useLocale, useTranslations } from "next-intl"
import { ArrowRight, ChevronRight, Clock, Lock, MapPin, Bot, LineChart, ScanSearch, Search } from "lucide-react"
import { Link } from "@/i18n/navigation"
import { Badge } from "@/components/ui/badge"
import { cn } from "@/lib/utils"
import { FREE_KEYS } from "@/components/dashboard/app-sidebar"
import { PAID_TOOLS_GATE } from "@/components/dashboard/paid-tool-gate"
import { RECENT_TOOLS_EVENT, TOOL_GROUPS, findTool, readRecentTools, type RecentTool, type ToolGroup } from "./tool-catalog"

const CARD = "rounded-xl border bg-card shadow-sm"

export function QuickActions({ projectId, domain }: { projectId: string | null; domain: string }) {
  const t = useTranslations("dashOverview.explore")
  const actions = [
    {
      label: t("trackKeywords"),
      href: projectId ? `/dashboard/project/${projectId}/keywords?add=1` : "/dashboard/projects?create=1",
      icon: LineChart,
      tint: "bg-blue-500/10 text-blue-600 dark:text-blue-400",
    },
    {
      label: t("auditWebsite"),
      href: domain ? `/dashboard/site-audit?url=${encodeURIComponent(domain)}` : "/dashboard/site-audit",
      icon: ScanSearch,
      tint: "bg-orange-500/10 text-orange-600 dark:text-orange-400",
    },
    { label: t("trackLocal"), href: "/dashboard/google-maps-tracker", icon: MapPin, tint: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400" },
    { label: t("trackAi"), href: "/dashboard/ai-prompt-tracker", icon: Bot, tint: "bg-violet-500/10 text-violet-600 dark:text-violet-400" },
  ]
  return (
    <section className={cn(CARD, "p-4")}>
      <h2 className="mb-3 text-[15px] font-semibold">{t("quickActions")}</h2>
      <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
        {actions.map((a) => (
          <Link
            key={a.label}
            href={a.href}
            className="group flex items-center gap-3 rounded-lg border border-transparent bg-muted/50 px-3.5 py-3 text-sm font-medium transition-colors hover:border-border hover:bg-muted"
          >
            <span className={cn("grid size-8 shrink-0 place-items-center rounded-lg", a.tint)}>
              <a.icon className="size-4" />
            </span>
            <span className="min-w-0 flex-1 truncate">{a.label}</span>
            <ChevronRight className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
          </Link>
        ))}
      </div>
    </section>
  )
}

const VISIBLE = 5

function GroupCard({ group, items, paid, forceOpen }: { group: ToolGroup; items: ToolGroup["items"]; paid: boolean | null; forceOpen: boolean }) {
  const t = useTranslations("dashOverview.explore")
  const tNav = useTranslations("dashboardNav")
  const [open, setOpen] = useState(false)
  const shown = open || forceOpen ? items : items.slice(0, VISIBLE)
  return (
    <div className={cn(CARD, "flex flex-col p-3.5")}>
      <div className="mb-2.5 flex items-center gap-2.5">
        <span className={cn("grid size-9 shrink-0 place-items-center rounded-lg", group.tint)}>
          <group.icon className="size-[18px]" />
        </span>
        <div className="min-w-0">
          <div className="truncate text-[13.5px] font-semibold leading-tight">{t(`group.${group.id}`)}</div>
          <div className="text-xs text-muted-foreground">{t("toolsCount", { count: group.items.length })}</div>
        </div>
      </div>
      <ul className="flex-1 space-y-0.5">
        {shown.map((it) => {
          const Icon = it.icon
          const locked = PAID_TOOLS_GATE && paid !== true && !FREE_KEYS.has(it.key) && group.id !== "team"
          const row = (
            <>
              <Icon className="size-4 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1 truncate">{tNav(it.key)}</span>
              {it.soon ? (
                <Badge variant="secondary" className="px-1.5 py-0 text-[10px]">{tNav("soon")}</Badge>
              ) : locked ? (
                <Lock className="size-3.5 text-muted-foreground/70" aria-label={t("paidPlan")} />
              ) : (
                <ChevronRight className="size-3.5 text-muted-foreground/70 transition-transform group-hover:translate-x-0.5" />
              )}
            </>
          )
          return (
            <li key={it.key}>
              {it.soon ? (
                <span className="flex cursor-not-allowed items-center gap-2 rounded-md px-1.5 py-1.5 text-[13px] opacity-55">{row}</span>
              ) : (
                <Link href={it.url} className="group flex items-center gap-2 rounded-md px-1.5 py-1.5 text-[13px] transition-colors hover:bg-muted">
                  {row}
                </Link>
              )}
            </li>
          )
        })}
      </ul>
      {items.length > VISIBLE && !forceOpen && (
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          className="mt-2 inline-flex items-center gap-1 self-start px-1.5 text-xs font-medium text-primary hover:underline"
        >
          {open ? t("showFewer") : t("viewAll", { count: items.length })}
          {!open && <ArrowRight className="size-3.5" />}
        </button>
      )}
    </div>
  )
}

export function ExploreTools({ paid, inhouse }: { paid: boolean | null; inhouse: boolean }) {
  const t = useTranslations("dashOverview.explore")
  const tNav = useTranslations("dashboardNav")
  const [tab, setTab] = useState<ToolGroup["id"] | "all">("all")
  const [q, setQ] = useState("")
  const groups = TOOL_GROUPS.filter((g) => !g.inhouseOnly || inhouse)
  const total = groups.reduce((n, g) => n + g.items.length, 0)
  const needle = q.trim().toLowerCase()

  const visible = useMemo(
    () =>
      groups
        .filter((g) => tab === "all" || g.id === tab)
        .map((g) => ({ group: g, items: needle ? g.items.filter((i) => tNav(i.key).toLowerCase().includes(needle)) : g.items }))
        .filter((g) => g.items.length),
    // groups is derived from inhouse; tNav is stable per locale.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tab, needle, inhouse, tNav],
  )

  return (
    <section className={cn(CARD, "@container p-4")}>
      <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2">
        <h2 className="text-[15px] font-semibold">{t("title")}</h2>
        <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">{t("toolsCount", { count: total })}</span>
        <label className="relative ml-auto w-full sm:w-56">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t("find")}
            aria-label={t("find")}
            className="h-8 w-full rounded-lg border bg-background pl-8 pr-2.5 text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
          />
        </label>
      </div>
      <div className="mb-3.5 flex gap-1.5 overflow-x-auto pb-0.5" role="tablist">
        {[{ id: "all" as const, label: t("allTools") }, ...groups.map((g) => ({ id: g.id, label: `${t(`group.${g.id}`)} (${g.items.length})` }))].map((x) => (
          <button
            key={x.id}
            type="button"
            role="tab"
            aria-selected={tab === x.id}
            onClick={() => setTab(x.id)}
            className={cn(
              "shrink-0 rounded-full border px-3 py-1 text-xs font-medium transition-colors",
              tab === x.id ? "border-primary bg-primary text-primary-foreground" : "bg-background text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            {x.label}
          </button>
        ))}
      </div>
      {visible.length ? (
        // As many columns as fit, stretched to fill the row: five categories (no
        // team tools) leave no hole, and names stay readable at every width.
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,13rem),1fr))] gap-3">
          {visible.map(({ group, items }) => (
            <GroupCard key={group.id} group={group} items={items} paid={paid} forceOpen={!!needle || tab !== "all"} />
          ))}
        </div>
      ) : (
        <p className="py-6 text-center text-sm text-muted-foreground">{t("noMatch", { q: q.trim() })}</p>
      )}
    </section>
  )
}

export function RecentlyUsed() {
  const t = useTranslations("dashOverview.explore")
  const tNav = useTranslations("dashboardNav")
  const locale = useLocale()
  const [recent, setRecent] = useState<RecentTool[]>([])
  useEffect(() => {
    const load = () => setRecent(readRecentTools())
    load()
    window.addEventListener(RECENT_TOOLS_EVENT, load)
    return () => window.removeEventListener(RECENT_TOOLS_EVENT, load)
  }, [])

  const rows = recent.map((r) => ({ ...r, tool: findTool(r.key) })).filter((r) => r.tool).slice(0, 4)
  if (!rows.length) return null
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: "auto", style: "narrow" })
  const ago = (at: number) => {
    const m = Math.round((Date.now() - at) / 60_000)
    if (m < 60) return rtf.format(-Math.max(1, m), "minute")
    if (m < 60 * 24) return rtf.format(-Math.round(m / 60), "hour")
    return rtf.format(-Math.round(m / 1440), "day")
  }

  return (
    <section className={cn(CARD, "flex flex-wrap items-center gap-3 px-4 py-3")}>
      <h2 className="flex items-center gap-2 text-[15px] font-semibold">
        <Clock className="size-4 text-muted-foreground" />
        {t("recentlyUsed")}
      </h2>
      <div className="grid flex-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
        {rows.map(({ key, at, tool }) => {
          const Icon = tool!.item.icon
          return (
            <Link key={key} href={tool!.item.url} className="flex min-w-0 items-center gap-2.5 rounded-lg border px-3 py-2 text-[13px] transition-colors hover:bg-muted">
              <span className={cn("grid size-7 shrink-0 place-items-center rounded-md", tool!.group.tint)}>
                <Icon className="size-3.5" />
              </span>
              <span className="min-w-0 flex-1 truncate font-medium">{tNav(key)}</span>
              <span className="shrink-0 text-xs text-muted-foreground">{ago(at)}</span>
            </Link>
          )
        })}
      </div>
    </section>
  )
}
