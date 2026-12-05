import { Bot, KeyRound, LineChart, MapPin, ScanSearch, Users } from "lucide-react"
import { AI_PLATFORMS, AUDIT, GMB, SEARCH_ENGINE, TEAM, TOOLS, type Item } from "@/components/dashboard/app-sidebar"

/**
 * The Overview's tool catalogue, built from the sidebar's own lists so a tool
 * added there shows up here too. Only the grouping names and colours are the
 * Overview's own.
 */
export type ToolGroup = {
  id: "search" | "ai" | "local" | "audit" | "keywords" | "team"
  items: Item[]
  icon: React.ComponentType<{ className?: string }>
  /** Icon tile tint, light and dark. */
  tint: string
  /** The in-house team's tools: shown only to that account, as in the sidebar. */
  inhouseOnly?: boolean
}

export const TOOL_GROUPS: ToolGroup[] = [
  { id: "search", items: SEARCH_ENGINE, icon: LineChart, tint: "bg-blue-500/10 text-blue-600 dark:text-blue-400" },
  { id: "ai", items: AI_PLATFORMS, icon: Bot, tint: "bg-violet-500/10 text-violet-600 dark:text-violet-400" },
  { id: "local", items: GMB, icon: MapPin, tint: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400" },
  { id: "audit", items: AUDIT, icon: ScanSearch, tint: "bg-orange-500/10 text-orange-600 dark:text-orange-400" },
  { id: "keywords", items: TOOLS, icon: KeyRound, tint: "bg-cyan-500/10 text-cyan-600 dark:text-cyan-400" },
  { id: "team", items: TEAM, icon: Users, tint: "bg-pink-500/10 text-pink-600 dark:text-pink-400", inhouseOnly: true },
]

const ALL = TOOL_GROUPS.flatMap((g) => g.items.filter((i) => !i.soon).map((item) => ({ item, group: g })))

/** The tool a dashboard path belongs to, if any (the longest matching URL wins). */
export function toolForPath(pathname: string): { item: Item; group: ToolGroup } | null {
  const p = pathname.replace(/^\/(en|es|fr|de)(?=\/|$)/, "") || "/"
  // A project's pages are the rank tracker's output.
  if (p.startsWith("/dashboard/project/")) return ALL.find((t) => t.item.key === "googleTracker") ?? null
  let best: (typeof ALL)[number] | null = null
  for (const t of ALL) {
    const path = t.item.url.split("?")[0]!
    if ((p === path || p.startsWith(path + "/")) && (!best || path.length > best.item.url.length)) best = t
  }
  return best
}

// ── Recently used: per browser, a convenience only ─────────────────────────
const KEY = "fs_recent_tools"
const EVENT = "fs:recent-tools"
export type RecentTool = { key: string; at: number }

export function readRecentTools(): RecentTool[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "[]") as unknown
    return Array.isArray(v) ? v.filter((r): r is RecentTool => typeof r?.key === "string" && typeof r?.at === "number") : []
  } catch {
    return []
  }
}

export function recordToolVisit(pathname: string): void {
  const hit = toolForPath(pathname)
  if (!hit) return
  try {
    const next = [{ key: hit.item.key, at: Date.now() }, ...readRecentTools().filter((r) => r.key !== hit.item.key)].slice(0, 8)
    localStorage.setItem(KEY, JSON.stringify(next))
    window.dispatchEvent(new Event(EVENT))
  } catch {
    // Storage blocked: the Overview just shows no recents.
  }
}

export const RECENT_TOOLS_EVENT = EVENT

export function findTool(key: string): { item: Item; group: ToolGroup } | null {
  return ALL.find((t) => t.item.key === key) ?? null
}
