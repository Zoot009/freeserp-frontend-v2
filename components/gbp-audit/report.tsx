"use client"

// The Google Business Profile audit report, section by section. It is built
// from the dashboard's own parts: StatCard for the headline figures, plain
// bordered panels with an InfoHint in the header, and brand blue for the one
// primary action. The grade colours are the AEO / Page Audit ones
// (components/page-audit/audit-ui.tsx) and the rank grid is Maps Tracker's, so
// it reads as one product.
import { createContext, Fragment, useContext, useEffect, useState, type FormEvent, type ReactNode } from "react"
import { flushSync } from "react-dom"
import Link from "next/link"
import { AlertCircle, AlertTriangle, BadgeCheck, Camera, CheckCircle2, ChevronRight, CircleDashed, ExternalLink, Globe, Link2, MapPin, MessageSquare, Phone, Search, Sparkles, Star, Store, XCircle, type LucideIcon } from "lucide-react"
import { Pitch } from "@/components/report-builder/pitch"
import { CopyButton } from "@/components/gmb/business-form"
import { gradeStroke, sectionScoreToGrade } from "@/components/page-audit/audit-ui"
import { formatDistance, rankColor, type DistanceUnit } from "@/components/maps-tracker/grid"
import { useCompetitors } from "@/components/maps-tracker/use-competitors"
import type { Scan } from "@/components/maps-tracker/types"
import { PointDetail, RankGridView, RankLegend, gridPointKey } from "@/components/gbp-audit/rank-grid"
import { api } from "@/lib/api"
import { CREDIT_ACTION_KEYS, quoteCredits, useCreditRates } from "@/lib/credits"
import { StatCard } from "@/components/dashboard/stat-card"
import { Hint, InfoHint } from "@/components/dashboard/widget"
import { EngineMark } from "@/components/dashboard/engine-marks"
import {
  CACHE_DAYS,
  DAY_LABEL,
  PRIORITY_LABEL,
  minutesOf,
  STATUS_LABEL,
  STEPS,
  fmtDay,
  hostOf,
  initials,
  pointPlace,
  findLeaderboardRow,
  rivalGrid,
  bestOf,
  contenders,
  gaps,
  mapsResults,
  type Contender,
  type AiPlan,
  type AiPlanTask,
  type AiSuggestions,
  type AuditStep,
  type CategoryKey,
  type Business,
  type Check,
  type CheckStatus,
  type CompetitorRow,
  type Facts,
  type GbpAuditResponse,
  type Grid,
  type PlanPhase,
  type Priority,
  type Report,
  type Review,
} from "@/lib/gbp-audit"

// ── Colour and type ──────────────────────────────────────────────────────────

/** Text colour for a 0–100 score, on the shared grade bands. */
const scoreText = (score: number) => {
  const g = sectionScoreToGrade(score)
  return g === "A" ? "text-green-600 dark:text-green-400" : g === "B" ? "text-lime-600 dark:text-lime-400" : g === "C" ? "text-yellow-600 dark:text-yellow-400" : g === "D" ? "text-orange-500" : "text-red-500"
}
/** Fill colour for a 0–100 score, on the same bands. */
/** Profile health colours: red under 50, yellow 50–79, green 80 and up. */
const HEALTH_BAND = (score: number) =>
  score >= 80
    ? { ring: "stroke-green-500", text: "text-green-600 dark:text-green-400", box: "bg-green-500/10 ring-green-500/30" }
    : score >= 50
      ? { ring: "stroke-amber-400", text: "text-amber-600 dark:text-amber-400", box: "bg-amber-400/10 ring-amber-400/40" }
      : { ring: "stroke-red-500", text: "text-red-600 dark:text-red-400", box: "bg-red-500/10 ring-red-500/30" }

const scoreFill = (score: number) => gradeStroke(sectionScoreToGrade(score)).replaceAll("stroke-", "bg-")

const STATUS_STYLE: Record<CheckStatus, { Icon: typeof CheckCircle2; tone: string }> = {
  pass: { Icon: CheckCircle2, tone: "text-green-600 dark:text-green-400" },
  warn: { Icon: AlertTriangle, tone: "text-amber-500" },
  fail: { Icon: XCircle, tone: "text-red-500" },
  unknown: { Icon: CircleDashed, tone: "text-muted-foreground" },
}

const PRIORITY_STYLE: Record<Priority, string> = {
  high: "bg-red-500/10 text-red-600 dark:text-red-400",
  medium: "bg-amber-500/10 text-amber-700 dark:text-amber-400",
  low: "bg-muted text-muted-foreground",
}

/** Distance in the business's own units: miles in the US and UK, km elsewhere. */
export const unitFor = (b: Business): DistanceUnit => (b.countryCode && ["US", "GB", "LR", "MM"].includes(b.countryCode) ? "IMPERIAL" : "METRIC")

const LINK = "text-[13px] font-medium text-brand hover:underline print:hidden"

/**
 * Set on the public share page. Owner-only links (Maps Tracker, which needs an
 * account) are left out, and the competitors' grids come with the report
 * instead of being asked for.
 */
export const SharedReportContext = createContext<{ leaderboard: GbpAuditResponse["leaderboard"] } | null>(null)

// ── Building blocks ──────────────────────────────────────────────────────────

/** A report section: a bordered card with a title, an explanation behind the "i", and a right-hand slot. */
export function Panel({
  title,
  hint,
  meta,
  flush = false,
  className = "",
  children,
}: {
  title: ReactNode
  hint?: ReactNode
  meta?: ReactNode
  /** Body without padding, for rows and tables that run edge to edge. */
  flush?: boolean
  className?: string
  children: ReactNode
}) {
  return (
    <section className={`flex min-w-0 flex-col rounded-[10px] border border-border bg-card shadow-sm print:block print:shadow-none ${className}`}>
      <header className="flex min-h-[47px] flex-wrap items-center gap-1.5 border-b border-border px-4 py-3 print:break-inside-avoid print:break-after-avoid">
        <h2 className="text-[15px] font-semibold leading-tight">{title}</h2>
        {hint && <InfoHint>{hint}</InfoHint>}
        {meta && <div className="ml-auto flex items-center gap-4 text-[13px] text-muted-foreground">{meta}</div>}
      </header>
      <div className={`min-w-0 flex-1 ${flush ? "" : "p-4"}`}>{children}</div>
    </section>
  )
}

/** Something wrong, said plainly: a failed audit. */
export function Alarm({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="flex items-start gap-2 rounded-[10px] border border-red-500/30 bg-red-500/5 px-4 py-3 text-sm text-foreground">
      <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-500" />
      <span>{children}</span>
    </p>
  )
}

/** A heads-up that isn't a failure of the audit: a step that didn't run. */
export function Notice({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-start gap-2 rounded-[10px] border border-amber-500/30 bg-amber-500/5 px-4 py-3 text-xs text-foreground">
      <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" />
      <span>{children}</span>
    </p>
  )
}

function Bar({ value, fill }: { value: number; fill: string }) {
  return (
    <span className="block h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
      <span className={`block h-full rounded-full transition-all duration-700 ${fill}`} style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
    </span>
  )
}

/** Label / value rows with hairlines between them. */
function KeyValues({ rows }: { rows: [ReactNode, ReactNode][] }) {
  return (
    <dl className="m-0 divide-y divide-border">
      {rows.map(([k, v], i) => (
        <div key={i} className="flex items-baseline justify-between gap-4 py-2 text-[13px] first:pt-0 last:pb-0">
          <dt className="text-muted-foreground">{k}</dt>
          <dd className="m-0 text-right font-medium tabular-nums">{v}</dd>
        </div>
      ))}
    </dl>
  )
}

/** A score out of 100 as a ring. */
export function ScoreRing({
  score,
  size = 64,
  stroke = 6,
  ringClass,
  showMax = false,
  numberClass = "",
}: {
  score: number
  size?: number
  stroke?: number
  /** Overrides the grade colour. */
  ringClass?: string
  /** "/100" under the number. */
  showMax?: boolean
  /** Colour for the number itself. */
  numberClass?: string
}) {
  const [filled, setFilled] = useState(false)
  useEffect(() => {
    const t = setTimeout(() => setFilled(true), 60)
    return () => clearTimeout(t)
  }, [])
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }} role="img" aria-label={`Score ${score} out of 100`}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} className="stroke-muted" strokeWidth={stroke} fill="none" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          strokeWidth={stroke}
          fill="none"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c - ((filled ? score : 0) / 100) * c}
          className={`transition-all duration-1000 ease-out ${ringClass ?? gradeStroke(sectionScoreToGrade(score))}`}
        />
      </svg>
      <span className="absolute inset-0 flex flex-col items-center justify-center leading-none">
        <span className={`font-semibold tabular-nums ${numberClass}`} style={{ fontSize: Math.round(size * 0.3) }}>
          {score}
        </span>
        {showMax && <span className="mt-1 text-[10px] font-medium text-muted-foreground">/100</span>}
      </span>
    </div>
  )
}

export function Stars({ value, size = "h-3.5 w-3.5" }: { value: number; size?: string }) {
  return (
    <span className="inline-flex items-center gap-0.5" role="img" aria-label={`${value.toFixed(1)} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <Star
          key={i}
          aria-hidden
          className={`${size} ${value >= i - 0.25 ? "fill-amber-400 text-amber-400" : value >= i - 0.75 ? "fill-amber-400/50 text-amber-400" : "fill-muted text-muted-foreground/30"}`}
        />
      ))}
    </span>
  )
}

function PriorityBadge({ priority }: { priority: Priority }) {
  return <span className={`shrink-0 whitespace-nowrap rounded px-1.5 py-px text-[11px] font-medium ${PRIORITY_STYLE[priority]}`}>{PRIORITY_LABEL[priority]}</span>
}

function StatusIcon({ status }: { status: CheckStatus }) {
  const { Icon, tone } = STATUS_STYLE[status]
  return <Icon className={`mt-0.5 h-[15px] w-[15px] shrink-0 ${tone}`} aria-label={STATUS_LABEL[status]} />
}

/** One check: what it is, what we found, why it matters and the fix. */
export function CheckRow({ check: c, showPriority = true }: { check: Check; showPriority?: boolean }) {
  return (
    <div className="flex items-start gap-3 px-4 py-3">
      <StatusIcon status={c.status} />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-3">
          <b className="text-[13px] font-medium">
            {c.label}
            {c.manual && <span className="ml-2 rounded-[5px] bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">Check yourself</span>}
          </b>
          <span className="flex shrink-0 items-center gap-2">
            <span className="max-w-[220px] truncate text-xs text-muted-foreground">{c.value}</span>
            {showPriority && (c.status === "fail" || c.status === "warn") && <PriorityBadge priority={c.priority} />}
          </span>
        </div>
        <p className="mt-0.5 text-[13px] leading-relaxed text-muted-foreground">{c.detail}</p>
        {c.fix && <p className="mt-1 text-[13px] leading-relaxed text-foreground">→ {c.fix}</p>}
      </div>
    </div>
  )
}

/** The listing's photo, or its initials when Google has none (or it fails to load). */
function BusinessTile({ business, size = 56 }: { business: Business; size?: number }) {
  const [broken, setBroken] = useState(false)
  const src = business.logo ?? business.mainImage
  if (src && !broken) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- Google-hosted photo, not ours to optimise
      <img src={src} alt="" referrerPolicy="no-referrer" onError={() => setBroken(true)} className="shrink-0 rounded-[10px] object-cover ring-1 ring-border" style={{ width: size, height: size }} />
    )
  }
  return (
    <div className="grid shrink-0 place-items-center rounded-[10px] bg-muted text-lg font-semibold text-muted-foreground" style={{ width: size, height: size }} aria-hidden>
      {initials(business.name)}
    </div>
  )
}

const ExtLink = ({ href, children, className = "" }: { href: string; children: ReactNode; className?: string }) => (
  <a href={href} target="_blank" rel="noopener noreferrer" className={`hover:underline ${className}`}>
    {children}
  </a>
)

// ── Header and progress ──────────────────────────────────────────────────────

/** The top of the report: who was audited, the score, and how to reach them. */
export function ReportHero({ data, onOpenPlan }: { data: GbpAuditResponse; /** Opens the Action plan tab. */ onOpenPlan?: () => void }) {
  const { audit, facts, report } = data
  const b = facts?.business
  // Only a keyword the user typed. Left blank, the audit uses the primary
  // category, which the line already shows.
  const customKeyword = audit.keyword
  return (
    <section className="flex flex-col gap-4 rounded-[10px] border border-border bg-card p-4 shadow-sm md:flex-row md:items-center md:gap-6">
      <div className="flex min-w-0 flex-1 items-center gap-4">
        {b ? (
          <BusinessTile business={b} size={112} />
        ) : (
          <div className="grid h-28 w-28 shrink-0 place-items-center rounded-[10px] bg-muted text-muted-foreground" aria-hidden>
            <MapPin className="h-7 w-7" />
          </div>
        )}
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h1 className="text-lg font-semibold leading-snug tracking-[-0.01em]">{b?.name ?? audit.name ?? "Reading the profile…"}</h1>
            {b?.isClaimed === true && (
              <Hint text="The owner has verified this business on Google Business Profile. Only they can edit its details, post updates and reply to reviews.">
                <button type="button" className="inline-flex cursor-help items-center gap-1 rounded-full bg-green-500/10 px-2 py-0.5 text-xs font-medium text-green-700 dark:text-green-400">
                  <BadgeCheck className="h-3 w-3" /> Claimed
                </button>
              </Hint>
            )}
            {b?.isClaimed === false && (
              <Hint text="No one has verified ownership of this business on Google. Anyone can suggest changes to its details, and nobody can reply to reviews as the owner. Claim it at business.google.com.">
                <button type="button" className="inline-flex cursor-help items-center gap-1 rounded-full bg-red-500/10 px-2 py-0.5 text-xs font-medium text-red-600 dark:text-red-400">
                  <AlertTriangle className="h-3 w-3" /> Unclaimed
                </button>
              </Hint>
            )}
          </div>
          {b && (
            <>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-muted-foreground">
                {b.category && <span>{b.category}</span>}
                {customKeyword && (
                  <span>
                    Keyword: <span className="font-medium text-foreground">{customKeyword}</span>
                  </span>
                )}
              </div>
              <div className="mt-2 flex flex-col gap-1 text-[13px] text-foreground/80">
                {b.address && (
                  <span className="flex min-w-0 items-start gap-1.5">
                    <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" /> <span className="leading-snug">{b.address}</span>
                  </span>
                )}
                <span className="flex items-center gap-1.5">
                  <Phone className="h-3.5 w-3.5 shrink-0 text-muted-foreground" /> {b.phone ? <span className="tabular-nums">{b.phone}</span> : <span className="text-red-500">No phone</span>}
                </span>
                <span className="flex items-center gap-1.5">
                  <Globe className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  {b.website ? (
                    <ExtLink href={b.website} className="text-brand">
                      {hostOf(b.website)}
                    </ExtLink>
                  ) : (
                    <span className="text-red-500">No website</span>
                  )}
                </span>
              </div>
            </>
          )}
        </div>
      </div>
      {b?.rating != null && (
        <div className="flex shrink-0 flex-col gap-1.5 md:items-end">
          <div className="flex items-center gap-2">
            <b className="text-3xl font-semibold leading-none tracking-tight tabular-nums">{b.rating.toFixed(1)}</b>
            <Stars value={b.rating} size="h-[18px] w-[18px]" />
          </div>
          <span className="inline-flex items-center gap-2 text-base text-muted-foreground">
            <EngineMark id="google" label="Google" size={18} />
            Reviews <span className="font-medium text-foreground tabular-nums">({b.reviewCount?.toLocaleString() ?? 0})</span>
          </span>
        </div>
      )}
      {report?.score != null && (
        // Coloured by the score itself: red under 50, yellow to 79, green from 80.
        <div className={`flex shrink-0 items-center gap-5 rounded-xl py-3.5 pl-3.5 pr-6 ring-1 ${HEALTH_BAND(report.score).box}`}>
          <ScoreRing score={report.score} size={120} stroke={10} ringClass={HEALTH_BAND(report.score).ring} numberClass={HEALTH_BAND(report.score).text} showMax />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-[17px] font-semibold leading-tight">
              Profile health
              <InfoHint>
                FreeSERP&apos;s weighted checklist of {report.checks.length} checks across the profile, reviews, keywords, photos, website, posts,
                local rankings and citations, out of 100. Red is under 50, yellow 50 to 79, green 80 and up. It isn&apos;t a score Google publishes.
              </InfoHint>
            </div>
            {data.previous?.score != null && data.previous.score !== report.score && (
              <div className="mt-0.5 text-xs text-muted-foreground">
                {report.score > data.previous.score ? "Up" : "Down"} {Math.abs(report.score - data.previous.score)} since {fmtDay(data.previous.createdAt)}
              </div>
            )}
            {report.findings.length > 0 &&
              (onOpenPlan ? (
                <button type="button" onClick={onOpenPlan} className="mt-1.5 text-[13px] font-medium text-brand hover:underline print:no-underline">
                  {report.findings.length} {report.findings.length === 1 ? "thing" : "things"} to improve →
                </button>
              ) : (
                <div className="mt-1.5 text-[13px] text-muted-foreground">
                  {report.findings.length} {report.findings.length === 1 ? "thing" : "things"} to improve
                </div>
              ))}
          </div>
        </div>
      )}
    </section>
  )
}

/** The header's buttons: a quiet outline, and one brand-blue primary. */
export const heroButton =
  "inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-[7px] border border-border bg-card px-3 text-[13px] font-medium text-foreground transition-colors hover:bg-muted disabled:opacity-60"
export const heroButtonPrimary =
  "inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-[7px] border border-brand bg-brand px-3 text-[13px] font-medium text-white transition-colors hover:bg-brand-deep disabled:opacity-60"

/** While the audit runs: the three steps, with the current one spinning. */
export function Progress({ step }: { step: AuditStep | null }) {
  const at = step ? STEPS.findIndex((s) => s.key === step) : 0
  return (
    <Panel title="Auditing this profile" hint="This page updates by itself. Most audits finish in under a minute.">
      <ol className="grid gap-3 sm:grid-cols-3">
        {STEPS.map((s, i) => {
          const done = i < at
          const current = i === at
          return (
            <li key={s.key} className={`rounded-lg border p-3.5 ${current ? "border-brand/40 bg-brand-soft/50" : "border-border"}`}>
              <div className="flex items-center gap-2">
                {done ? (
                  <CheckCircle2 className="h-4 w-4 text-green-600" />
                ) : current ? (
                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-brand/25 border-t-brand" />
                ) : (
                  <CircleDashed className="h-4 w-4 text-muted-foreground/50" />
                )}
                <span className="text-xs text-muted-foreground">Step {i + 1}</span>
              </div>
              <div className={`mt-2 text-[13px] font-medium ${done || current ? "" : "text-muted-foreground"}`}>{s.label}</div>
              <div className="mt-0.5 text-xs text-muted-foreground">{s.hint}</div>
            </li>
          )
        })}
      </ol>
    </Panel>
  )
}

// ── Tabs ─────────────────────────────────────────────────────────────────────

export type TabKey = "overview" | "profile" | "reviews" | "rankings" | "website" | "citations" | "plan" | "ai-plan"
export const TABS: { key: TabKey; label: string }[] = [
  { key: "overview", label: "Overview" },
  { key: "profile", label: "Profile audit" },
  { key: "reviews", label: "Reviews" },
  { key: "rankings", label: "Rankings" },
  { key: "website", label: "Website" },
  { key: "citations", label: "Local citations" },
  { key: "plan", label: "Action plan" },
  { key: "ai-plan", label: "AI plan" },
]

export function Tabs({
  active,
  onChange,
  counts,
  hidden = [],
}: {
  active: TabKey
  onChange: (t: TabKey) => void
  counts: Partial<Record<TabKey, number>>
  hidden?: TabKey[]
}) {
  return (
    <nav className="flex gap-6 overflow-x-auto overflow-y-hidden border-b border-border [scrollbar-width:none] print:hidden [&::-webkit-scrollbar]:hidden" role="tablist">
      {TABS.filter((t) => !hidden.includes(t.key)).map(({ key, label }) => (
        <button
          key={key}
          type="button"
          role="tab"
          aria-selected={active === key}
          onClick={() => onChange(key)}
          className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 py-2.5 text-sm font-medium transition-colors ${
            active === key ? "border-brand text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"
          }`}
        >
          {label}
          {counts[key] ? <span className="rounded-[5px] bg-muted px-1.5 text-[11px] font-medium tabular-nums text-muted-foreground">{counts[key]}</span> : null}
        </button>
      ))}
    </nav>
  )
}

// ── Overview ─────────────────────────────────────────────────────────────────

const rankLabel = (vis: NonNullable<Facts["visibility"]>) => (vis.rank !== null ? `#${vis.rank}` : `${vis.depth}+`)

export function Overview({ data, report, onOpen, printing = false }: { data: GbpAuditResponse; report: Report; onOpen: (t: TabKey) => void; printing?: boolean }) {
  const facts = data.facts!
  const b = facts.business
  const vis = facts.visibility
  const grid = facts.grid
  const m = grid?.metrics
  const rs = report.reviewStats
  const by = (p: Priority) => report.findings.filter((f) => f.priority === p).length
  const issues = [by("high") > 0 && <span key="h" className="text-red-500">{by("high")} high</span>, by("medium") > 0 && `${by("medium")} medium`, by("low") > 0 && `${by("low")} low`].filter(Boolean)
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          compact
          label="Owner replies"
          hint={`Of the ${rs.sampled} newest reviews, how many the owner has replied to. Replies show searchers, and Google, that the business is active.`}
          value={rs.responseRate !== null ? `${Math.round(rs.responseRate * 100)}%` : "—"}
          tone="text-foreground"
          caption={rs.sampled ? `${rs.replied} of ${rs.sampled} newest reviews` : "No reviews to read"}
          fill={rs.responseRate !== null ? rs.responseRate * 100 : null}
          fillClass={rs.responseRate !== null ? scoreFill(rs.responseRate * 100) : undefined}
        />
        <StatCard
          compact
          label={vis ? `Rank for “${vis.keyword}”` : "Local rank"}
          hint="Where the business ranks on Google Maps for the keyword, searched from its own location. 20+ means it isn't in the top 20."
          value={vis ? rankLabel(vis) : "—"}
          tone={vis?.rank != null && vis.rank <= 3 ? "text-green-600 dark:text-green-400" : "text-foreground"}
          caption={vis ? "At the business’s location" : "Ranking check didn't run"}
        />
        <StatCard
          compact
          label="Grid visibility"
          hint={`How visible the business is across the ${grid?.points.length ?? 9} grid points: top-3 spots count fully, lower ranks less.`}
          value={m?.visibility != null ? `${Math.round(m.visibility)}%` : "—"}
          tone="text-foreground"
          caption={m ? `Top 3 at ${m.top3Points} of ${m.scoredPoints} points` : "No grid for this audit"}
          fill={m?.visibility ?? null}
          fillClass={m?.visibility != null ? scoreFill(m.visibility) : undefined}
        />
        <StatCard
          compact
          label="Issues found"
          hint="Checks that failed or need attention, by how much they matter."
          value={report.findings.length}
          tone="text-foreground"
          caption={issues.length ? issues.map((x, i) => [i > 0 && " · ", x]) : "Nothing to fix"}
        />
      </div>

      {/* Full width: the grid is the report's one picture, and squeezed beside
          another panel its nine points sat on top of each other. */}
      {grid ? (
        <>
          <GridPanel facts={facts} grid={grid} onOpen={() => onOpen("rankings")} />
          <RivalGrids facts={facts} />
        </>
      ) : (
        <Panel title="Local rank grid">
          <p className="text-[13px] text-muted-foreground">This audit was run before the rank grid existed, or the grid couldn&apos;t run. Run it again to add one.</p>
        </Panel>
      )}

      <div className="grid gap-5 xl:grid-cols-3">
        <Panel
          title="Priority findings"
          hint="The issues that matter most, highest priority first."
          meta={
            <button type="button" className={LINK} onClick={() => onOpen("profile")}>
              All {report.checks.length} checks
            </button>
          }
          flush
          className="xl:col-span-2"
        >
          {report.findings.length === 0 ? (
            <p className="p-4 text-[13px] text-muted-foreground">Nothing to fix — every check we could run passed.</p>
          ) : (
            <div className="divide-y divide-border">
              {report.findings.slice(0, 5).map((f) => (
                <CheckRow key={f.id} check={f} />
              ))}
            </div>
          )}
        </Panel>
        <div className="space-y-5">
          <CategoryHealth report={report} />
          <ProfileFacts facts={facts} />
          <Strengths report={report} />
        </div>
      </div>

      <HeadToHead facts={facts} onOpenAll={() => onOpen("rankings")} />

      {!printing && <Plan plan={report.plan} />}
    </div>
  )
}

function CategoryHealth({ report }: { report: Report }) {
  return (
    <Panel title="Health by category" hint="Each category's checks, weighted. Anything we couldn't verify is left out rather than counted against you.">
      <ul className="space-y-4">
        {report.categories.map((c) => {
          const toFix = c.failed + c.warned
          return (
            <li key={c.key}>
              <div className="mb-1.5 flex items-baseline justify-between gap-3 text-[13px]">
                <span className="font-medium">{c.label}</span>
                <span className="flex items-baseline gap-2">
                  <span className="text-xs text-muted-foreground">{toFix ? `${toFix} to fix` : "All clear"}</span>
                  <span className={`w-7 text-right font-semibold tabular-nums ${c.score !== null ? scoreText(c.score) : "text-muted-foreground"}`}>{c.score ?? "—"}</span>
                </span>
              </div>
              {c.score !== null ? <Bar value={c.score} fill={scoreFill(c.score)} /> : <span className="block h-1.5 rounded-full bg-muted" />}
            </li>
          )
        })}
      </ul>
    </Panel>
  )
}

function Strengths({ report }: { report: Report }) {
  if (report.strengths.length === 0) return null
  return (
    <Panel title="Strengths" hint="The checks this profile already passes that count the most.">
      <ul className="space-y-2 text-[13px]">
        {report.strengths.slice(0, 5).map((s) => (
          <li key={s.id} className="flex items-start gap-2">
            <CheckCircle2 className="mt-0.5 h-[13px] w-[13px] shrink-0 text-green-600 dark:text-green-400" />
            <span>
              {s.label} <span className="text-muted-foreground">· {s.value}</span>
            </span>
          </li>
        ))}
      </ul>
    </Panel>
  )
}

function ProfileFacts({ facts }: { facts: Facts }) {
  const b = facts.business
  const today = b.hours?.[(new Date(facts.fetchedAt).getDay() + 6) % 7]
  const short = (d: string) => DAY_LABEL[d as keyof typeof DAY_LABEL].slice(0, 3)
  const missing = (text: string) => <span className="text-red-500">{text}</span>
  return (
    <Panel
      title="Profile"
      meta={
        b.mapsUrl && (
          <ExtLink href={b.mapsUrl} className="text-[13px] font-medium text-brand print:hidden">
            Open on Maps
          </ExtLink>
        )
      }
    >
      <KeyValues
        rows={[
          ["Categories", b.category ? 1 + b.additionalCategories.length : missing("None")],
          ["Photos", (b.totalPhotos ?? 0) >= 50 ? (b.totalPhotos ?? 0) : missing(String(b.totalPhotos ?? 0))],
          ["Attributes", b.attributes.reduce((n, g) => n + g.items.length, 0)],
          ["Hours", !b.hours ? missing("Not set") : today ? (today.open.length ? `${short(today.day)} ${today.open.join(", ")}` : `Closed ${short(today.day)}`) : "Set"],
          ["Description", b.description ? `${b.description.length} chars` : missing("None")],
        ]}
      />
    </Panel>
  )
}

// ── The rank grid ────────────────────────────────────────────────────────────

/**
 * The grid with its headline numbers beside it. `large` is the Rankings tab's
 * version, with every point listed. `forClient` (the client report) leaves out
 * the link into the team's own Maps Tracker.
 */
export function GridPanel({
  facts,
  grid,
  onOpen,
  large = false,
  className = "",
  forClient = false,
}: {
  facts: Facts
  grid: Grid
  onOpen?: () => void
  large?: boolean
  className?: string
  forClient?: boolean
}) {
  const [selected, setSelected] = useState<string | null>(null)
  const shared = useContext(SharedReportContext) || forClient
  const m = grid.metrics
  return (
    <Panel
      title={`Your business · “${grid.keyword}”`}
      hint={`A ${grid.gridSize}×${grid.gridSize} Google Maps Tracker scan: the keyword searched on Google Maps from ${grid.points.length} points around the business. Click a pin to see who ranks there.`}
      meta={
        <>
          {grid.scanId && !shared && (
            <Link href={`/dashboard/google-maps-tracker/${grid.scanId}`} className={LINK}>
              Open in Maps Tracker
            </Link>
          )}
          {onOpen && (
            <button type="button" className={LINK} onClick={onOpen}>
              Details
            </button>
          )}
        </>
      }
      className={className}
    >
      <div className={`grid gap-5 ${large ? "lg:grid-cols-[minmax(0,1fr)_320px]" : "md:grid-cols-[minmax(0,1fr)_300px]"}`}>
        <RankGridView grid={grid} unit={unitFor(facts.business)} selected={selected} onSelect={setSelected} size={large ? "lg" : "md"} />
        <div className="min-w-0 space-y-4">
          <KeyValues
            rows={[
              ["Visibility", m.visibility !== null ? `${Math.round(m.visibility)}%` : "—"],
              ["Top 3 at", `${m.top3Points} of ${m.scoredPoints} points`],
              ["Found at", `${m.foundPoints} of ${m.scoredPoints} points`],
              ["Avg. rank where found", m.arp !== null ? m.arp.toFixed(1) : "—"],
            ]}
          />
          <PointDetail grid={grid} pointKey={selected} />
          {large && <PointList grid={grid} selected={selected} onSelect={setSelected} />}
        </div>
      </div>
    </Panel>
  )
}

/** The Maps Tracker keyword the audit's grid is, so its competitor leaderboard can be read. */
function useScanKeywordId(scanId: string | null | undefined, keyword: string | undefined) {
  const [id, setId] = useState<string | null>(null)
  useEffect(() => {
    if (!scanId) return
    let cancelled = false
    api
      .get<{ scan: Scan }>(`/api/maps-tracker/scans/${scanId}`)
      .then(({ scan }) => {
        if (cancelled) return
        const k = scan.keywords.find((x) => x.normalizedKeyword === keyword) ?? scan.keywords[0]
        setId(k?.id ?? null)
      })
      .catch(() => {
        // Non-fatal: the report reads fine without the competitors' grids.
      })
    return () => {
      cancelled = true
    }
  }, [scanId, keyword])
  return id
}

/**
 * The three nearest competitors, each on their own 3×3 from the same nine
 * points as the business's grid. Read from the grid's Maps Tracker scan, which
 * already holds every point's full result list, so nothing new is searched.
 */
export function RivalGrids({ facts }: { facts: Facts }) {
  const grid = facts.grid
  // On the public page the grids arrive with the report: a visitor can't ask Maps Tracker.
  const shared = useContext(SharedReportContext)
  const keywordId = useScanKeywordId(shared ? null : grid?.scanId, grid?.keyword)
  const fetched = useCompetitors(shared ? null : (grid?.scanId ?? null), keywordId, !shared && !!grid?.scanId)
  const leaderboard = shared ? (shared.leaderboard ?? null) : fetched.leaderboard
  const loading = shared ? false : fetched.loading
  if (!grid?.scanId) return null

  const unit = unitFor(facts.business)
  const rivals = mapsResults(facts)
    .filter((r) => !r.isTarget)
    .slice(0, 3)
    .map((r) => {
      const row = leaderboard ? findLeaderboardRow(leaderboard.rows, r) : null
      return { result: r, grid: row && leaderboard ? rivalGrid(grid, leaderboard.points, row) : null }
    })
  if (rivals.length === 0 || (!loading && !leaderboard)) return null

  return (
    <Panel
      title="Your top 3 competitors on the grid"
      hint={`Where each of your three nearest competitors ranks for “${grid.keyword}” from the same ${grid.points.length} points as your grid. Read from the grid’s Maps Tracker scan, so nothing new is searched.`}
      meta={
        !shared && (
          <Link href={`/dashboard/google-maps-tracker/${grid.scanId}`} className={LINK}>
            Compare in Maps Tracker
          </Link>
        )
      }
    >
      <div className="grid gap-5 lg:grid-cols-3">
        {rivals.map(({ result: r, grid: g }) => (
          <div key={`${r.rank}-${r.title}`} className="min-w-0">
            <div className="mb-2 flex items-baseline justify-between gap-3">
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold text-foreground" title={r.title}>
                  {r.title}
                </div>
                <div className="text-xs text-muted-foreground">#{r.rank} at your location</div>
              </div>
              {g && g.metrics.visibility !== null && (
                <div className="shrink-0 text-right">
                  <div className="text-[15px] font-semibold tabular-nums">{Math.round(g.metrics.visibility)}%</div>
                  <div className="text-[11px] text-muted-foreground">visibility</div>
                </div>
              )}
            </div>
            {g ? (
              <>
                <RankGridView grid={g} unit={unit} selected={null} onSelect={() => {}} size="sm" legend={false} />
                <div className="mt-2 flex justify-between gap-3 text-xs text-muted-foreground">
                  <span>
                    Top 3 at <b className="font-medium text-foreground">{g.metrics.top3Points}</b> of {g.metrics.scoredPoints}
                  </span>
                  <span>
                    Avg. rank <b className="font-medium text-foreground">{g.metrics.arp !== null ? g.metrics.arp.toFixed(1) : "—"}</b>
                  </span>
                </div>
              </>
            ) : loading ? (
              <div className="h-[250px] animate-pulse rounded-xl bg-muted" aria-label="Loading" />
            ) : (
              <p className="grid h-[250px] place-items-center rounded-xl border border-dashed border-border px-6 text-center text-xs text-muted-foreground">
                Not found in this grid&apos;s results.
              </p>
            )}
          </div>
        ))}
      </div>
      <div className="mt-4">
        <RankLegend spacing={formatDistance(grid.spacingMeters, unit)} />
      </div>
    </Panel>
  )
}

function PointList({ grid, selected, onSelect }: { grid: Grid; selected: string | null; onSelect: (k: string) => void }) {
  const ordered = [...grid.points].sort((a, b) => a.row - b.row || a.col - b.col)
  return (
    <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border">
      {ordered.map((p) => {
        const c = rankColor(p.rank, p.status)
        const k = gridPointKey(p)
        const leader = p.top[0]
        return (
          <li key={k}>
            <button type="button" onClick={() => onSelect(k)} className={`flex w-full items-center gap-3 px-3 py-[7px] text-left text-[13px] transition-colors hover:bg-muted ${selected === k ? "bg-muted" : ""}`}>
              <span className="flex h-5 w-8 shrink-0 items-center justify-center rounded text-[11px] font-semibold" style={{ background: c.bg, color: c.fg }}>
                {c.label}
              </span>
              <span className="w-24 shrink-0">{pointPlace(p.row, p.col, grid.gridSize)}</span>
              <span className="min-w-0 flex-1 truncate text-muted-foreground">{leader ? (leader.isTarget ? "You lead here" : `#1 ${leader.title}`) : "—"}</span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}

// ── Profile audit ────────────────────────────────────────────────────────────

export function ProfileAudit({ facts, report }: { facts: Facts; report: Report }) {
  const b = facts.business
  const count = (s: CheckStatus) => report.checks.filter((c) => c.status === s && !c.manual).length
  return (
    <div className="grid items-start gap-5 xl:grid-cols-3">
      <div className="space-y-5 xl:col-span-2">
        {report.categories
          .filter((cat) => cat.key !== "website" && cat.key !== "citations")
          .map((cat) => (
          <Panel
            key={cat.key}
            title={cat.label}
            meta={
              <>
                <span>
                  {cat.passed} passed · {cat.warned + cat.failed} to fix
                </span>
                <span className={`text-[15px] font-semibold tabular-nums ${cat.score !== null ? scoreText(cat.score) : ""}`}>{cat.score ?? "—"}</span>
              </>
            }
            flush
          >
            <div className="divide-y divide-border">
              {report.checks
                .filter((c) => c.category === cat.key)
                .map((c) => (
                  <CheckRow key={c.id} check={c} showPriority={false} />
                ))}
            </div>
          </Panel>
        ))}
      </div>

      <div className="space-y-5">
        <Panel
          title="Score"
          hint="Each check counts by its weight: passed in full, needs attention as half, failed as nothing. Categories weigh Local citations 30, Profile 14, Reviews 14, Local visibility 11, Keywords 11, Website 9, Engagement 6, Photos 5. Items marked “Check yourself” are things Google doesn't share and aren't scored. FreeSERP's checklist, not a score Google publishes."
        >
          <div className="flex items-center gap-5">
            {report.score !== null && <ScoreRing score={report.score} size={76} stroke={7} />}
            <div className="flex-1">
              <KeyValues rows={(["pass", "warn", "fail", "unknown"] as const).map((s) => [<span key={s} className={STATUS_STYLE[s].tone}>{STATUS_LABEL[s]}</span>, count(s)])} />
            </div>
          </div>
        </Panel>

        <LatestPosts facts={facts} />

        <Panel title="Opening hours">
          {b.hours ? (
            <KeyValues rows={b.hours.map((d) => [DAY_LABEL[d.day], d.open.length ? d.open.join(", ") : <span className="text-red-500">Closed</span>])} />
          ) : (
            <p className="text-[13px] text-muted-foreground">No opening hours on the profile.</p>
          )}
        </Panel>

        <Panel title="Categories & attributes">
          <div className="space-y-3.5 text-[13px]">
            <div className="flex flex-wrap gap-1.5">
              {b.category ? <Tag primary>{b.category}</Tag> : <span className="text-muted-foreground">No category set</span>}
              {b.additionalCategories.map((c) => (
                <Tag key={c}>{c}</Tag>
              ))}
            </div>
            {b.attributes.map((g) => (
              <div key={g.group}>
                <div className="mb-1.5 text-xs text-muted-foreground">{g.group}</div>
                <div className="flex flex-wrap gap-1.5">
                  {g.items.map((i) => (
                    <Tag key={i}>{i}</Tag>
                  ))}
                </div>
              </div>
            ))}
            {b.description && <p className="leading-relaxed text-muted-foreground">{b.description}</p>}
          </div>
        </Panel>
      </div>
    </div>
  )
}

function Tag({ children, primary = false, missing = false }: { children: ReactNode; primary?: boolean; missing?: boolean }) {
  const tone = missing ? "bg-amber-100 text-amber-900 dark:bg-amber-500/15 dark:text-amber-300" : primary ? "bg-brand-soft text-brand" : "bg-muted"
  return (
    <span className={`rounded-[5px] px-2 py-0.5 text-xs ${tone} ${primary ? "font-medium" : ""}`} title={missing ? "Not on your profile" : undefined}>
      {children}
    </span>
  )
}

/** A profile's categories as tags, primary first. With `own`, the ones not on the audited profile are marked. */
function CategoryTags({ primary, secondary, own }: { primary: string | null; secondary: string[]; own?: Set<string> }) {
  const missing = (c: string) => !!own && !own.has(c.toLowerCase())
  return (
    <span className="flex flex-wrap items-center gap-1">
      {primary && (
        <Tag primary missing={missing(primary)}>
          {primary}
        </Tag>
      )}
      {secondary.map((c) => (
        <Tag key={c} missing={missing(c)}>
          {c}
        </Tag>
      ))}
      {!secondary.length && <span className="text-xs text-muted-foreground">No secondary categories</span>}
    </span>
  )
}

const ownCategories = (b: Business) => new Set([b.category, ...b.additionalCategories].filter((c): c is string => !!c).map((c) => c.toLowerCase()))

// ── Reviews ──────────────────────────────────────────────────────────────────

export function Reviews({ facts, report }: { facts: Facts; report: Report }) {
  const b = facts.business
  const s = report.reviewStats
  const dist = b.ratingDistribution
  const total = dist ? Object.values(dist).reduce((n, v) => n + v, 0) : 0
  const reviews = facts.reviews?.items ?? []
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Rating"
          hint="The average star rating Google shows."
          value={b.rating?.toFixed(1) ?? "—"}
          tone="text-foreground"
          caption={`${b.reviewCount?.toLocaleString() ?? 0} reviews`}
          fill={b.rating !== null ? (b.rating / 5) * 100 : null}
          fillClass="bg-amber-400"
        />
        <StatCard
          label="Owner replies"
          hint={`Of the ${s.sampled} newest reviews, how many have a reply from the owner.`}
          value={s.responseRate !== null ? `${Math.round(s.responseRate * 100)}%` : "—"}
          tone="text-foreground"
          caption={`${s.replied} of ${s.sampled} newest`}
          fill={s.responseRate !== null ? s.responseRate * 100 : null}
        />
        <StatCard
          label="Newest review"
          hint="How long ago the most recent review was left."
          value={s.daysSinceNewest !== null ? (s.daysSinceNewest === 0 ? "Today" : `${s.daysSinceNewest}d`) : "—"}
          tone="text-foreground"
          caption={s.newestAt ? fmtDay(s.newestAt) : "—"}
        />
        <StatCard
          label="Low ratings"
          hint={`Reviews of 3★ or lower among the ${s.sampled} newest, and how many have no reply.`}
          value={s.negative}
          tone={s.negativeUnanswered > 0 ? "text-red-500" : "text-foreground"}
          caption={`${s.negativeUnanswered} without a reply`}
        />
      </div>

      <ReviewQuality report={report} />

      <div className="grid items-start gap-5 xl:grid-cols-3">
        <Panel title="Rating breakdown" hint="How the stars are spread, as Google shows it.">
          {dist && total > 0 ? (
            <div className="space-y-2.5">
              {(["5", "4", "3", "2", "1"] as const).map((k) => (
                <div key={k} className="flex items-center gap-3 text-[13px]">
                  <span className="w-6 text-muted-foreground">{k}★</span>
                  <span className="flex-1">
                    <Bar value={(dist[k] / total) * 100} fill="bg-amber-400" />
                  </span>
                  <span className="w-10 text-right tabular-nums text-muted-foreground">{dist[k]}</span>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-[13px] text-muted-foreground">Google didn&apos;t return the rating breakdown for this profile.</p>
          )}
          {b.placeTopics.length > 0 && (
            <div className="mt-5 border-t border-border pt-4">
              <div className="mb-2 text-xs text-muted-foreground">What reviewers mention</div>
              <div className="flex flex-wrap gap-1.5">
                {b.placeTopics.slice(0, 12).map((t) => (
                  <Tag key={t.topic}>
                    {t.topic} <span className="text-muted-foreground">{t.count}</span>
                  </Tag>
                ))}
              </div>
            </div>
          )}
        </Panel>

        <Panel title="Newest reviews" hint="Low ratings without a reply are marked." flush className="xl:col-span-2">
          {reviews.length === 0 ? (
            <p className="p-4 text-[13px] text-muted-foreground">No reviews were returned for this profile.</p>
          ) : (
            <div className="divide-y divide-border">
              {reviews.map((r, i) => (
                <ReviewRow key={i} review={r} />
              ))}
            </div>
          )}
        </Panel>
      </div>
    </div>
  )
}

function ReviewRow({ review: r }: { review: Review }) {
  const needsReply = r.rating !== null && r.rating <= 3 && !r.ownerAnswer
  return (
    <div className="px-4 py-3">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px]">
        <b className="font-medium">{r.author ?? "A Google user"}</b>
        {r.rating !== null && <Stars value={r.rating} />}
        <span className="text-xs text-muted-foreground">{r.timeAgo ?? (r.publishedAt ? fmtDay(r.publishedAt) : "")}</span>
        <span className={`ml-auto text-xs ${r.ownerAnswer ? "text-green-600 dark:text-green-400" : needsReply ? "font-medium text-red-500" : "text-muted-foreground"}`}>
          {r.ownerAnswer ? "Replied" : needsReply ? "Needs a reply" : "No reply"}
        </span>
      </div>
      {r.text && <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">{r.text}</p>}
      {r.ownerAnswer && (
        <p className="mt-1.5 border-l-2 border-border pl-3 text-[13px] leading-relaxed text-muted-foreground">
          <b className="font-medium text-foreground">Owner: </b>
          {r.ownerAnswer}
        </p>
      )}
    </div>
  )
}

// ── Rankings & competitors ───────────────────────────────────────────────────

// ── You vs your top three ────────────────────────────────────────────────────

export function HeadToHead({ facts, onOpenAll }: { facts: Facts; onOpenAll?: () => void }) {
  const { you, rivals, scored } = contenders(facts)
  if (rivals.length === 0) return null
  const all = [you, ...rivals]
  const keyword = facts.visibility?.keyword
  const rows: { label: string; hint?: string; values: (c: Contender) => ReactNode; best?: number | null; num?: (c: Contender) => number | null }[] = [
    {
      label: "Rank here",
      hint: keyword ? `Position on Google Maps for “${keyword}”, searched from your business’s location.` : undefined,
      num: (c) => c.rank,
      best: bestOf(all.map((c) => c.rank), true),
      values: (c) => (c.rank !== null ? `#${c.rank}` : `${facts.visibility?.depth ?? 20}+`),
    },
    ...(scored
      ? [
          {
            label: "Top 3 across the area",
            hint: `In how many of the ${scored} grid points around you they show in the top 3.`,
            num: (c: Contender) => c.top3,
            best: bestOf(all.map((c) => c.top3)),
            values: (c: Contender) => (c.top3 !== null ? `${c.top3} of ${scored}` : "—"),
          },
        ]
      : []),
    {
      label: "Rating",
      num: (c) => c.rating,
      best: bestOf(all.map((c) => c.rating)),
      values: (c) =>
        c.rating !== null ? (
          <span className="inline-flex items-center gap-1">
            <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" aria-hidden />
            {c.rating.toFixed(1)}
          </span>
        ) : (
          "—"
        ),
    },
    {
      label: "Reviews",
      num: (c) => c.reviews,
      best: bestOf(all.map((c) => c.reviews)),
      values: (c) => c.reviews?.toLocaleString() ?? "—",
    },
    { label: "Category", values: (c) => <span className="text-muted-foreground">{c.category ?? "—"}</span> },
    {
      label: "Website",
      values: (c) =>
        c.website ? (
          <ExtLink href={c.website} className="text-brand">
            {hostOf(c.website)}
          </ExtLink>
        ) : (
          <span className="text-red-500">None</span>
        ),
    },
  ]
  return (
    <Panel
      title="You vs your top 3 competitors"
      hint={keyword ? `The three businesses closest to you for “${keyword}” on Google Maps, side by side. The best in each row is marked.` : undefined}
      meta={
        onOpenAll && (
          <button type="button" className={LINK} onClick={onOpenAll}>
            All results
          </button>
        )
      }
      flush
    >
      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] table-fixed border-collapse text-[13px]">
          <colgroup>
            <col className="w-44" />
            {all.map((c) => (
              <col key={c.name} />
            ))}
          </colgroup>
          <thead>
            <tr>
              <th className="border-b border-border px-4 py-3" />
              {all.map((c) => (
                <th key={c.name} className={`border-b border-border px-3 py-3 text-left align-bottom font-normal ${c.you ? "bg-brand/5" : ""}`}>
                  <div className="flex min-w-0 items-center gap-2">
                    {c.photo ? (
                      // eslint-disable-next-line @next/next/no-img-element -- Google-hosted photo
                      <img src={c.photo} alt="" referrerPolicy="no-referrer" className="h-8 w-8 shrink-0 rounded-md object-cover ring-1 ring-border" />
                    ) : (
                      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-md bg-muted text-[11px] font-semibold text-muted-foreground" aria-hidden>
                        {initials(c.name)}
                      </span>
                    )}
                    <div className="min-w-0">
                      <div className="truncate font-medium" title={c.name}>
                        {c.name}
                      </div>
                      <div className="text-xs text-muted-foreground">{c.you ? <span className="font-medium text-brand">You</span> : c.rank !== null ? `#${c.rank} here` : "Competitor"}</div>
                    </div>
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map((row) => (
              <tr key={row.label}>
                <th scope="row" className="px-4 py-2.5 text-left font-normal text-muted-foreground">
                  <span className="inline-flex items-center gap-1">
                    {row.label}
                    {row.hint && <InfoHint>{row.hint}</InfoHint>}
                  </span>
                </th>
                {all.map((c) => {
                  const lead = row.num && row.best != null && row.num(c) === row.best
                  return (
                    <td key={c.name} className={`truncate px-3 py-2.5 tabular-nums ${c.you ? "bg-brand/5" : ""} ${lead ? "font-semibold text-green-700 dark:text-green-400" : ""}`}>
                      {row.values(c)}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="space-y-1.5 border-t border-border px-4 py-3 text-[13px]">
        {gaps(you, rivals, scored).map((g) => (
          <li key={g} className="flex gap-2 text-muted-foreground">
            <span className="mt-[9px] h-1 w-1 shrink-0 rounded-full bg-muted-foreground" aria-hidden />
            <span>{g}</span>
          </li>
        ))}
      </ul>
    </Panel>
  )
}

const TH = "whitespace-nowrap border-b border-border px-2 py-2.5 text-left text-xs font-medium text-muted-foreground first:pl-4 last:pr-4"
const TD = "px-2 py-2.5 align-middle first:pl-4 last:pr-4"

function CompetitorTable({ rows, business }: { rows: CompetitorRow[]; business: Business }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] border-collapse text-[13px]">
        <thead>
          <tr>
            <th className={`${TH} w-14`}>Rank</th>
            <th className={TH}>Business</th>
            <th className={`${TH} w-[72px] text-right`}>Rating</th>
            <th className={`${TH} w-[88px] text-right`}>Reviews</th>
            <th className={TH}>Category</th>
            <th className={TH}>Website</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {rows.map((r) => {
            const c = rankColor(r.rank, "SUCCEEDED")
            const more = r.reviewCount !== null && business.reviewCount !== null && !r.isTarget && r.reviewCount > business.reviewCount
            return (
              <tr key={`${r.rank}-${r.title}`} className={r.isTarget ? "bg-brand/5" : "hover:bg-muted/60"}>
                <td className={TD}>
                  <span className="inline-flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-semibold" style={{ background: c.bg, color: c.fg }}>
                    {r.rank}
                  </span>
                </td>
                <td className={`${TD} max-w-[320px]`}>
                  <div className="truncate font-medium">
                    {r.title}
                    {r.isTarget && <span className="ml-1.5 rounded bg-brand px-1.5 align-[1px] text-[10px] font-semibold text-white">You</span>}
                  </div>
                  {r.address && <div className="truncate text-xs text-muted-foreground">{r.address}</div>}
                </td>
                <td className={`${TD} text-right tabular-nums`}>{r.rating !== null ? r.rating.toFixed(1) : "—"}</td>
                <td className={`${TD} text-right tabular-nums ${more ? "text-red-500" : ""}`}>{r.reviewCount?.toLocaleString() ?? "—"}</td>
                <td className={`${TD} text-muted-foreground`}>{r.category ?? "—"}</td>
                <td className={TD}>
                  {r.website ? (
                    <ExtLink href={r.website} className="text-brand">
                      {hostOf(r.website)}
                    </ExtLink>
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

/** Every business in the Google Maps results at the business's location, in rank order. */
export function MapsResults({ facts }: { facts: Facts }) {
  const vis = facts.visibility
  const rows = mapsResults(facts)
  return (
    <Panel title="Google Maps results" hint={vis ? `The top ${rows.length} results for “${vis.keyword}” at the business’s location. Ads are left out.` : undefined} flush>
      {rows.length ? <CompetitorTable rows={rows} business={facts.business} /> : <p className="p-4 text-[13px] text-muted-foreground">No results to show.</p>}
    </Panel>
  )
}

export function Rankings({
  facts,
  report,
  onCheckKeyword,
  checking,
  printing = false,
}: {
  facts: Facts
  report: Report
  onCheckKeyword?: (keyword: string) => void
  checking?: boolean
  /** In the full-report print the grids and the comparison are already in the Overview. */
  printing?: boolean
}) {
  const vis = facts.visibility
  const b = facts.business
  const c = report.competitors
  const shared = useContext(SharedReportContext)
  const fewerReviews = c.medianReviews !== null && b.reviewCount !== null && b.reviewCount < c.medianReviews
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label={vis ? `Rank for “${vis.keyword}”` : "Local rank"}
          hint="Searched on Google Maps from the business's own location."
          value={vis ? rankLabel(vis) : "—"}
          tone="text-foreground"
          caption="At the business"
        />
        <StatCard
          label="Reviews"
          hint="This profile's reviews against the median of the businesses ranking around it."
          value={b.reviewCount?.toLocaleString() ?? "—"}
          tone={fewerReviews ? "text-red-500" : "text-foreground"}
          caption={`Median nearby: ${c.medianReviews?.toLocaleString() ?? "—"}`}
        />
        <StatCard
          label="Rating"
          hint="This profile's rating against the average of the businesses ranking around it."
          value={b.rating?.toFixed(1) ?? "—"}
          tone="text-foreground"
          caption={`Average nearby: ${c.avgRating?.toFixed(1) ?? "—"}`}
        />
        <StatCard
          label="Top category nearby"
          hint="The category most of the businesses ranking around it use."
          value={<span className="text-[22px]">{c.topCategory?.name ?? "—"}</span>}
          tone="text-foreground"
          caption={c.topCategory ? `${c.topCategory.count} of ${c.rows.length} competitors` : "Not enough data"}
        />
      </div>

      {printing ? null : facts.grid ? (
        <>
          <GridPanel facts={facts} grid={facts.grid} large />
          <RivalGrids facts={facts} />
        </>
      ) : (
        <Notice>The rank grid didn&apos;t run for this audit. Run it again to add one.</Notice>
      )}

      {onCheckKeyword && <KeywordForm current={facts.grid?.keyword ?? vis?.keyword ?? ""} onSubmit={onCheckKeyword} busy={!!checking} />}

      {!printing && <HeadToHead facts={facts} />}

      <RivalProfiles facts={facts} />
      <BuyingIntent facts={facts} />

      <MapsResults facts={facts} />

      <div className="grid gap-5 lg:grid-cols-2">
        {!shared && (
        <Panel
          title="See the whole area"
          meta={
            <Link href="/dashboard/google-maps-tracker/new" className={LINK}>
              Open Maps Tracker
            </Link>
          }
        >
          <p className="text-[13px] leading-relaxed text-muted-foreground">
            This audit runs a 3×3 grid 1 km apart. Google Maps Tracker scans up to 21×21, tracks it over time, and compares you with each competitor point by point.
          </p>
        </Panel>
        )}
        {b.peopleAlsoSearch.length > 0 && (
          <Panel title="People also search for" hint="Google's own list of related businesses." flush>
            <div className="divide-y divide-border">
              {b.peopleAlsoSearch.slice(0, 6).map((p) => (
                <div key={`${p.cid}-${p.title}`} className="flex items-baseline justify-between gap-4 px-4 py-2.5 text-[13px]">
                  <span className="truncate">{p.title}</span>
                  <span className="shrink-0 tabular-nums text-muted-foreground">
                    {p.rating !== null ? `${p.rating.toFixed(1)}★` : ""}
                    {p.reviewCount !== null ? ` · ${p.reviewCount.toLocaleString()}` : ""}
                  </span>
                </div>
              ))}
            </div>
          </Panel>
        )}
      </div>
    </div>
  )
}

/** Re-run the grid for another keyword. The listing and reviews come from the cache, so only the grid is charged. */
function KeywordForm({ current, onSubmit, busy }: { current: string; onSubmit: (keyword: string) => void; busy: boolean }) {
  const [value, setValue] = useState("")
  // From the rate card, not a literal: a hardcoded "(3 credits)" outlived a repricing.
  const { rates } = useCreditRates()
  const scanCredits = quoteCredits(rates, CREDIT_ACTION_KEYS.mapsScanPoint, 3 * 3)
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const v = value.trim()
    if (v && v.toLowerCase() !== current.toLowerCase()) onSubmit(v)
  }
  return (
    <form onSubmit={submit} className="flex flex-col gap-3 rounded-[10px] border border-border bg-card px-4 py-3 shadow-sm sm:flex-row sm:items-center print:hidden">
      <div className="min-w-0 flex-1 text-[13px]">
        <b className="font-medium">Check another keyword</b>
        <span className="text-muted-foreground">
          {" "}
          · the profile and reviews are reused from the {CACHE_DAYS}-day cache; the new keyword runs as a 3×3 Maps Tracker scan{scanCredits != null && ` (${scanCredits} credits)`}
        </span>
      </div>
      <div className="flex gap-2">
        <input
          className="h-8 w-full rounded-[7px] border border-border bg-background px-2.5 text-[13px] outline-none focus:border-brand sm:w-56"
          placeholder={current ? `Instead of “${current}”` : "e.g. helmet shop"}
          aria-label="Another keyword to check"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          maxLength={80}
        />
        <button type="submit" disabled={busy || !value.trim()} className={heroButtonPrimary}>
          {busy ? "Starting…" : "Check"}
        </button>
      </div>
    </form>
  )
}

// ── Action plan ──────────────────────────────────────────────────────────────

export function Plan({ plan }: { plan: PlanPhase[] }) {
  return (
    <div className="grid gap-5 lg:grid-cols-3">
      {plan.map((p, i) => (
        <Panel
          key={p.window}
          title={
            <span className="inline-flex items-center">
              <span className="mr-2 inline-grid h-5 w-5 place-items-center rounded-full bg-brand text-[11px] font-semibold text-white">{i + 1}</span>
              {p.title}
            </span>
          }
          meta={p.window}
        >
          <ul className="space-y-2">
            {p.items.map((item) => (
              <li key={item} className="flex gap-2.5 text-[13px] leading-relaxed text-muted-foreground">
                <span className="mt-[9px] h-1 w-1 shrink-0 rounded-full bg-muted-foreground" aria-hidden />
                {item}
              </li>
            ))}
          </ul>
        </Panel>
      ))}
    </div>
  )
}

/**
 * True while the whole report is laid out for printing. Print / PDF turns it on
 * and waits for the maps that mount to draw; the browser's own print (Ctrl+P)
 * turns it on in beforeprint, synchronously, so the dialog sees every section.
 */
export function usePrintAll() {
  const [printAll, setPrintAll] = useState(false)
  useEffect(() => {
    const before = () => flushSync(() => setPrintAll(true))
    const after = () => setPrintAll(false)
    window.addEventListener("beforeprint", before)
    window.addEventListener("afterprint", after)
    return () => {
      window.removeEventListener("beforeprint", before)
      window.removeEventListener("afterprint", after)
    }
  }, [])
  const print = () => {
    setPrintAll(true)
    // Time for the maps that just mounted to load their tiles.
    setTimeout(() => window.print(), 1500)
  }
  return { printAll, print }
}

/**
 * The report body: the open tab on screen, every section in order when
 * printing, so a PDF is the whole report rather than whichever tab was open.
 */
export function ReportSections({
  data,
  tab,
  printAll,
  onOpen,
  onCheckKeyword,
  checking,
  aiPlan,
}: {
  data: GbpAuditResponse
  tab: TabKey
  printAll: boolean
  onOpen: (t: TabKey) => void
  onCheckKeyword?: (keyword: string) => void
  checking?: boolean
  /** The owner's controls for the AI plan; without them (the shared link) it is read-only. */
  aiPlan?: AiPlanActions
}) {
  const facts = data.facts!
  const report = data.report!
  const keys = printAll ? TABS.map((t) => t.key).filter((k) => k !== "ai-plan" || aiPlanOf(data)) : [tab]
  return (
    <>
      {keys.map((k, i) => (
        <section key={k} className={`space-y-5 ${printAll && i > 0 ? "print:break-before-page" : ""}`}>
          {printAll && <h2 className="hidden border-b border-border pb-2 text-xl font-semibold print:block">{TABS.find((t) => t.key === k)!.label}</h2>}
          {k === "overview" && <Overview data={data} report={report} onOpen={onOpen} printing={printAll} />}
          {k === "profile" && <ProfileAudit facts={facts} report={report} />}
          {k === "reviews" && <Reviews facts={facts} report={report} />}
          {k === "rankings" && <Rankings facts={facts} report={report} onCheckKeyword={onCheckKeyword} checking={checking} printing={printAll} />}
          {k === "website" && <WebsiteHealth facts={facts} report={report} />}
          {k === "citations" && (
            <>
              <LocalCitations facts={facts} report={report} />
              <h3 className="pt-2 text-[15px] font-semibold tracking-tight">Free citations we&apos;ve created for you</h3>
              <CitationsSection data={data} />
            </>
          )}
          {k === "plan" && <ProfilePlan report={report} />}
          {k === "ai-plan" && <AiPlanSection data={data} actions={aiPlan} onOpen={onOpen} />}
        </section>
      ))}
    </>
  )
}

const CATEGORY_ICON: Record<CategoryKey, LucideIcon> = {
  profile: Store,
  reviews: Star,
  keywords: Search,
  content: Camera,
  website: Globe,
  engagement: MessageSquare,
  visibility: MapPin,
  citations: Link2,
}

/**
 * The plan, the overall recommendation and every fix. `planAtEnd` (the client
 * report) leads with the recommendation and the fixes and closes on the plan in
 * brief: each step's fixes by name, each a link to its full fix. The client
 * report also passes `notes`, the team's word at the foot of a category, and
 * `bodies`, a category shown its own way first (always, even with nothing to
 * fix), followed by its fixes save those listed in `covered`, which it shows.
 */
export function ActionPlan({
  report,
  planAtEnd = false,
  notes,
  bodies,
  covered = [],
}: {
  report: Report
  planAtEnd?: boolean
  notes?: Partial<Record<CategoryKey, ReactNode>>
  bodies?: Partial<Record<CategoryKey, ReactNode>>
  covered?: string[]
}) {
  const by = (p: Priority) => report.findings.filter((f) => f.priority === p).length
  const weakest = report.categories
    .filter((c) => c.score !== null && c.failed + c.warned > 0)
    .sort((a, z) => a.score! - z.score!)
    .slice(0, 3)
  const first = report.findings.slice(0, 3)
  const groups = report.categories
    .map((cat) => ({ cat, items: report.findings.filter((f) => f.category === cat.key) }))
    .filter((g) => g.items.length > 0 || bodies?.[g.cat.key])
    .sort((a, z) => (a.cat.score ?? 101) - (z.cat.score ?? 101))
  const manual = report.checks.filter((c) => c.manual && c.fix)
  return (
    <div className="space-y-5">
      <Panel title="Overall recommendation" hint="What to fix, in what order, to grow this profile's visibility on Google Maps.">
        {report.findings.length === 0 ? (
          <p className="text-[13px] text-muted-foreground">Nothing to fix: every check we could run passed. Keep posting, replying to reviews and adding photos, and re-run the audit monthly.</p>
        ) : (
          <div className="grid gap-6 lg:grid-cols-2 print:grid-cols-2">
            <div className="min-w-0 space-y-3 text-[13px] leading-relaxed">
              <p>
                {report.score !== null && (
                  <>
                    This profile scores <b className={scoreText(report.score)}>{report.score}/100</b>.{" "}
                  </>
                )}
                We found <b>{report.findings.length}</b> {report.findings.length === 1 ? "issue" : "issues"}:{" "}
                <span className="text-red-500">{by("high")} high</span>, {by("medium")} medium and {by("low")} low priority. Fix the high-priority ones first: they
                hold the profile back the most.
              </p>
              {weakest.length > 0 && (
                <div>
                  <div className="mb-1.5 text-xs font-medium text-muted-foreground">Weakest areas</div>
                  <ul className="space-y-1.5">
                    {weakest.map((c) => (
                      <li key={c.key} className="flex items-center gap-3">
                        <span className="w-44 shrink-0 truncate">{c.label}</span>
                        <span className="flex-1">
                          <Bar value={c.score!} fill={scoreFill(c.score!)} />
                        </span>
                        <span className={`w-14 shrink-0 text-right font-semibold tabular-nums ${scoreText(c.score!)}`}>{c.score}/100</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <p className="text-muted-foreground">Work through the 30-day plan below in order, then run the audit again to measure the progress.</p>
            </div>
            <div className="min-w-0">
              <div className="mb-2 text-xs font-medium text-muted-foreground">Start with these</div>
              <ol className="space-y-3">
                {first.map((f, i) => (
                  <li key={f.id} className="flex gap-3 text-[13px]">
                    <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-brand text-[11px] font-semibold text-white">{i + 1}</span>
                    <span className="min-w-0">
                      <span className="flex flex-wrap items-center gap-2">
                        <b className="font-medium">{f.label}</b>
                        <PriorityBadge priority={f.priority} />
                      </span>
                      <span className="mt-0.5 block leading-relaxed text-muted-foreground">{f.fix}</span>
                    </span>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        )}
      </Panel>

      {!planAtEnd && <Plan plan={report.plan} />}

      {groups.length > 0 && (
        <div className="space-y-5">
          <h2 className="text-[15px] font-semibold tracking-tight">All issues and how to fix them</h2>
          {groups.map(({ cat, items }) => (
            <Panel
              key={cat.key}
              title={<CategoryTitle category={cat.key} label={cat.label} />}
              meta={
                <>
                  {!bodies?.[cat.key] && (
                    <span>
                      {items.length} {items.length === 1 ? "issue" : "issues"}
                    </span>
                  )}
                  {cat.score !== null && <span className={`text-[15px] font-semibold tabular-nums ${scoreText(cat.score)}`}>{cat.score}</span>}
                </>
              }
              flush
            >
              {bodies?.[cat.key]}
              {items.some((f) => !covered.includes(f.id)) && (
              <div className={`divide-y divide-border ${bodies?.[cat.key] ? "border-t border-border" : ""}`}>
                {items.filter((f) => !covered.includes(f.id)).map((f) => (
                  <div key={f.id} id={`fix-${f.id}`} className="grid scroll-mt-24 gap-x-6 gap-y-1.5 px-4 py-3 text-[13px] md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] print:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] print:break-inside-avoid">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <StatusIcon status={f.status} />
                        <b className="font-medium">{f.label}</b>
                        <PriorityBadge priority={f.priority} />
                      </div>
                      <div className="mt-1 text-xs text-muted-foreground">
                        Found: <span className="text-foreground">{f.value}</span>
                      </div>
                      <p className="mt-1 leading-relaxed text-muted-foreground">{f.detail}</p>
                    </div>
                    <div className="min-w-0 rounded-lg bg-muted/50 px-3 py-2 leading-relaxed">
                      <div className="mb-0.5 text-xs font-medium text-muted-foreground">How to fix it</div>
                      {f.fix}
                    </div>
                    {f.id === "partner_citations" && <DirectoryLinks rows={report.directories ?? []} />}
                    {f.id === "competitor_directories" && <DirectoryLinks rows={(report.directories ?? []).filter((d) => d.competitors.length > 0)} />}
                  </div>
                ))}
              </div>
              )}
              {notes?.[cat.key] && <div className="border-t border-border p-3 print:break-before-avoid">{notes[cat.key]}</div>}
            </Panel>
          ))}
        </div>
      )}

      {manual.length > 0 && (
        <Panel title="Check these yourself" hint="Google doesn't share these, so we can't check them automatically. They aren't part of the score." flush>
          <div className="divide-y divide-border">
            {manual.map((c) => (
              <div key={c.id} className="grid gap-x-6 gap-y-1 px-4 py-3 text-[13px] md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] print:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] print:break-inside-avoid">
                <div className="min-w-0">
                  <b className="font-medium">{c.label}</b>
                  <p className="mt-0.5 leading-relaxed text-muted-foreground">{c.detail}</p>
                </div>
                <div className="min-w-0 leading-relaxed">{c.fix}</div>
              </div>
            ))}
          </div>
        </Panel>
      )}

      {planAtEnd && <PlanSummary report={report} />}
    </div>
  )
}

// ── Shared with the client report (components/report-builder/sections.tsx) ──

const citationCard = "rounded-[10px] border border-border bg-card shadow-sm print:shadow-none"

/**
 * The 3 free citations: the directories to list the business on first, with the exact details to enter. Shown in the client report and the Maps audit.
 * `created`: the pages the business was published on from the report builder, shown in their place.
 */
export function CitationsSection({ data, created }: { data: GbpAuditResponse; created?: string[] | null }) {
  const facts = data.facts!
  const b = facts.business
  const rows = data.report?.directories ?? []
  // Missing directories, the ones competitors use first; else straight from the business's own check.
  const fromRows = rows.filter((r) => r.you === "missing").map((r) => ({ name: r.name, url: r.url, addUrl: r.addUrl, rivals: r.competitors.length }))
  const fromOwn = (facts.citations?.sites ?? []).filter((s) => s.status === "missing").map((s) => ({ name: s.name, url: s.url, addUrl: s.addUrl, rivals: 0 }))
  const made = created?.map((url) => {
    const row = rows.find((r) => hostOf(r.url) === hostOf(url))
    return { name: row?.name ?? hostOf(url)!, url, addUrl: url, rivals: row?.competitors.length ?? 0 }
  })
  const picks = made?.length ? made : (fromRows.length ? fromRows : fromOwn).slice(0, 3)
  const listed = (facts.citations?.sites ?? []).filter((s) => s.status === "listed").length
  const nap: [string, ReactNode][] = [
    ["Business name", b.name],
    ["Address", b.address ?? "—"],
    ["Phone", b.phone ?? "—"],
    ["Website", b.website ?? "—"],
    ["Category", [b.category, ...b.additionalCategories].filter(Boolean).join(", ") || "—"],
  ]
  if (picks.length === 0) {
    return (
      <div className={`${citationCard} p-4 text-[13px] text-muted-foreground`}>
        {facts.citations
          ? `${b.name} is already listed on every directory we checked (${listed}). We'll keep these listings accurate.`
          : "The local directories couldn't be checked for this business. Run the report again to include them."}
      </div>
    )
  }
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <StatCard compact label="Listed now" hint="Local directories where the business already has a listing." value={listed} caption={`of ${facts.citations?.sites.length ?? 25} checked`} tone="text-foreground" />
        <StatCard compact label="Free citations" hint="The citations we've created for the business, free." value={picks.length} caption="created for you" tone="text-brand" />
        <StatCard
          compact
          label="Competitors use"
          hint="How many of these the top competitors are already listed on."
          value={fromRows.length ? picks.filter((p) => p.rivals > 0).length : "—"}
          caption={picks.length === 3 ? "of the three" : `of the ${picks.length}`}
          tone="text-foreground"
        />
      </div>
      <Pitch>
        <p>
          We have created <b>{picks.length} free {picks.length === 1 ? "citation" : "citations"}</b> for your business; you can check {picks.length === 1 ? "it" : "them"} from the{" "}
          {picks.length === 1 ? "link" : "links"} below. Each listing uses exactly the same name, address and phone as your Google Business Profile, so Google can match them.
        </p>
      </Pitch>
      <div className="grid gap-4 lg:grid-cols-3 print:grid-cols-3 print:gap-3">
        {picks.map((p, i) => (
          <div key={p.name} className={`${citationCard} flex flex-col p-4 print:break-inside-avoid`}>
            <div className="text-xs text-muted-foreground">Citation {i + 1}</div>
            <a href={p.url} target="_blank" rel="noopener noreferrer" className="text-[14px] font-semibold hover:underline">
              {p.name}
            </a>
            {made?.length ? (
              <a href={p.url} target="_blank" rel="noopener noreferrer" className="mt-0.5 break-all text-xs text-brand hover:underline">
                {p.url}
              </a>
            ) : null}
            {p.rivals > 0 && <div className="mt-0.5 text-xs text-muted-foreground">{p.rivals} of your top competitors are listed here</div>}
            <dl className="mt-3 space-y-1.5 text-[13px]">
              {nap.map(([k, v]) => (
                <div key={k} className="grid grid-cols-[96px_minmax(0,1fr)] gap-2 print:block!">
                  <dt className="text-muted-foreground print:text-xs">{k}</dt>
                  <dd className="break-words">{v}</dd>
                </div>
              ))}
            </dl>
            <a
              href={p.addUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-auto inline-flex items-center gap-1 pt-3 text-[13px] font-medium text-brand hover:underline print:hidden"
            >
              {made?.length ? "View the listing" : "Submission page"} <ExternalLink className="h-3 w-3" aria-hidden />
            </a>
          </div>
        ))}
      </div>
    </div>
  )
}


/** The profile's Google Posts, in a line: none lately, or how long ago the last one went up. */
export function PostsActivity({ report }: { report: Report }) {
  const last = report.checks.find((c) => c.id === "recent_posts")
  const pace = report.checks.find((c) => c.id === "posting_frequency")
  const known = !!last && last.status !== "unknown"
  const since = known && /^last post /i.test(last.value) ? last.value.replace(/^last post /i, "") : null
  const Icon = !known ? CircleDashed : last.status === "pass" ? CheckCircle2 : last.status === "warn" ? AlertTriangle : XCircle
  const tone = !known ? "text-muted-foreground" : last.status === "pass" ? "text-green-600 dark:text-green-400" : last.status === "warn" ? "text-amber-500" : "text-red-500"
  return (
    <div id="fix-recent_posts" className="flex scroll-mt-24 items-start gap-3 px-4 py-3 text-[13px] print:break-inside-avoid">
      <span id="fix-posting_frequency" className="sr-only" />
      <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${tone}`} aria-hidden />
      <div className="min-w-0">
        <b className="font-medium">
          {!known
            ? "We couldn't read the posts on your profile this time."
            : since
              ? `Your last Google Business Profile post was ${since}.`
              : "There are no recent Google Business Profile posts on your profile."}
        </b>
        {known && pace && pace.status !== "unknown" && <div className="mt-1 text-xs text-muted-foreground">Posting frequency: {pace.value}</div>}
      </div>
    </div>
  )
}


/**
 * The plan as the client report shows it: the recommendation, every fix by area (the
 * Google Posts line heading engagement), what to check by hand, and the 30-day plan
 * in brief. `notes` are the team's words in the client report.
 */
export function ProfilePlan({ report, notes }: { report: Report; notes?: Partial<Record<CategoryKey, ReactNode>> }) {
  return (
    <ActionPlan
      report={{ ...report, findings: report.findings.map((f) => (f.id === "booking_contact" ? { ...f, category: "profile" as CategoryKey } : f)) }}
      planAtEnd
      notes={notes}
      bodies={{ engagement: <PostsActivity report={report} /> }}
      covered={["recent_posts", "posting_frequency"]}
    />
  )
}

function CategoryTitle({ category, label }: { category: CategoryKey; label: string }) {
  const Icon = CATEGORY_ICON[category] ?? CircleDashed
  return (
    <span className="inline-flex items-center gap-2">
      <span className="grid h-6 w-6 place-items-center rounded-md bg-brand/10 text-brand">
        <Icon className="h-3.5 w-3.5" aria-hidden />
      </span>
      {label}
    </span>
  )
}

const PRIORITY_DOT: Record<Priority, string> = { high: "bg-red-500", medium: "bg-amber-500", low: "bg-muted-foreground/50" }

/** The 30-day plan in brief. Each step lists its fixes by name; the full fix is in the list above, one click away. */
function PlanSummary({ report }: { report: Report }) {
  const byFix = new Map(report.findings.filter((f) => f.fix).map((f) => [f.fix!, f]))
  const jump = (id: string) => {
    const el = document.getElementById(`fix-${id}`)
    if (!el) return
    el.scrollIntoView({ behavior: "smooth", block: "center" })
    el.animate([{ backgroundColor: "rgba(37, 99, 235, 0.14)" }, { backgroundColor: "transparent" }], { duration: 1800, easing: "ease-out" })
  }
  return (
    <Panel title="30-day plan" hint="The fixes above in the order to do them. Click one to see how to fix it.">
      <ol className="space-y-4">
        {report.plan.map((p, i) => {
          const named = p.items.flatMap((t) => (byFix.has(t) ? [byFix.get(t)!] : []))
          const notes = p.items.filter((t) => !byFix.has(t))
          return (
            <li key={p.window} className="grid gap-x-5 gap-y-2 border-b border-border pb-4 last:border-0 last:pb-0 sm:grid-cols-[210px_minmax(0,1fr)] print:break-inside-avoid">
              <div className="flex items-start gap-2.5">
                <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-brand text-[12px] font-semibold text-white">{i + 1}</span>
                <div>
                  <div className="text-[13px] font-semibold">{p.title}</div>
                  <div className="text-xs text-muted-foreground">
                    {p.window}
                    {named.length > 0 && ` · ${named.length} ${named.length === 1 ? "fix" : "fixes"}`}
                  </div>
                </div>
              </div>
              <div className="min-w-0">
                {named.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {named.map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => jump(f.id)}
                        title={f.fix ?? undefined}
                        className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-1 text-xs font-medium transition-colors hover:border-brand hover:text-brand"
                      >
                        <span className={`h-1.5 w-1.5 rounded-full ${PRIORITY_DOT[f.priority]}`} aria-hidden />
                        {f.label}
                      </button>
                    ))}
                  </div>
                )}
                {notes.map((n) => (
                  <p key={n} className={`text-xs leading-relaxed text-muted-foreground ${named.length ? "mt-2" : ""}`}>
                    {n}
                  </p>
                ))}
              </div>
            </li>
          )
        })}
      </ol>
    </Panel>
  )
}

// ── AI plan ──────────────────────────────────────────────────────────────────

export type AiPlanActions = { generate: () => void; pending: boolean; error: string }

const IMPACT_LABEL: Record<Priority, string> = { high: "High impact", medium: "Medium impact", low: "Low impact" }

/** A task's solution as plain text, to paste into an email, a doc or a task list. */
const taskText = (t: AiPlanTask) =>
  t.solution
    ? [
        `${t.title} (${PRIORITY_LABEL[t.solution.priority].toLowerCase()} priority, ${t.solution.effort})`,
        t.solution.why,
        ...t.solution.steps.map((step, i) => `${i + 1}. ${step}`),
        ...t.solution.paste.flatMap((p) => ["", `${p.label}:`, p.text]),
      ].join("\n")
    : ""

/** The plan, when it is the checklist shape (an early, unreleased shape is treated as none). */
const aiPlanOf = (data: GbpAuditResponse): AiPlan | null => (data.aiPlan?.version === 2 ? data.aiPlan : null)

/**
 * The AI Optimization Plan: the team's Google Business Profile checklist
 * (backend gbp-audit/aiPlan.ts), each task's status from the audit and, for the
 * open ones, the AI's solution for this business, by priority. A few done tasks
 * (description, attributes, keyword strategy) still get a suggestion.
 * The owner generates it on request (charged, again on regenerate); the shared
 * link shows it read-only.
 */
export function AiPlanSection({ data, actions, onOpen }: { data: GbpAuditResponse; actions?: AiPlanActions; onOpen?: (t: TabKey) => void }) {
  const plan = aiPlanOf(data)
  const { rates } = useCreditRates()
  const [openId, setOpenId] = useState<string | null | undefined>(undefined)
  const [quick, setQuick] = useState(false)
  const [showDone, setShowDone] = useState(false)
  const credits = quoteCredits(rates, CREDIT_ACTION_KEYS.gbpAiPlan)
  const cost = credits != null ? ` · ${credits} credits` : ""
  const checks = new Map((data.report?.checks ?? []).map((c) => [c.id, c]))
  // A check's full fix is on the Action plan tab.
  const jump = onOpen
    ? (id: string) => {
        onOpen("plan")
        setTimeout(() => document.getElementById(`fix-${id}`)?.scrollIntoView({ behavior: "smooth", block: "center" }), 50)
      }
    : undefined
  const button = actions && (
    <button type="button" className={`${plan ? heroButton : heroButtonPrimary} print:hidden`} onClick={actions.generate} disabled={actions.pending}>
      <Sparkles className={`h-3.5 w-3.5 ${actions.pending ? "animate-pulse" : ""}`} />
      {actions.pending ? "Writing your plan…" : plan ? `Regenerate${cost}` : `Generate AI plan${cost}`}
    </button>
  )
  const hint = "Each task's status comes from this audit; the solutions are written by AI for this business. Read them through before you publish anything."
  const status = (
    <>
      {actions?.error && <Alarm>{actions.error}</Alarm>}
      {actions?.pending && <p className="text-xs text-muted-foreground print:hidden">This can take a minute or two. You can look at other tabs meanwhile.</p>}
    </>
  )

  if (!plan) {
    return (
      <Panel title="AI Optimization Plan" hint={hint}>
        <div className="space-y-3 text-[13px] leading-relaxed">
          {actions ? (
            <p className="text-muted-foreground">
              An AI works through the Google Business Profile checklist for {data.facts?.business.name ?? "this business"}: for every task still open, why it
              matters (with this audit&apos;s numbers), the steps, how much it matters, and text ready to paste into your profile.
            </p>
          ) : (
            <p className="text-muted-foreground">No AI plan has been written for this audit.</p>
          )}
          {button}
          {status}
        </div>
      </Panel>
    )
  }

  const open = plan.tasks.filter((t) => t.status !== "pass")
  const done = plan.tasks.filter((t) => t.status === "pass")
  const doneOnly = done.filter((t) => !t.solution)
  const listed = plan.tasks.filter((t) => t.status !== "pass" || t.solution)
  const shown = quick ? listed.filter((t) => (minutesOf(t.solution?.effort) ?? Infinity) <= QUICK_MINUTES) : listed
  const groups = AI_PLAN_GROUPS.map((g) => ({ ...g, tasks: shown.filter((t) => planGroup(t) === g.key) })).filter((g) => g.tasks.length > 0)
  const current = openId === undefined ? (groups[0]?.tasks[0]?.id ?? null) : openId
  const minutes = open.reduce((n, t) => n + (minutesOf(t.solution?.effort) ?? 0), 0)
  const segment = (on: boolean) =>
    `rounded-[7px] px-3 py-1.5 text-[13px] font-medium transition-colors ${on ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="max-w-3xl space-y-2.5">
          <h2 className="flex items-center gap-1.5 text-xl font-semibold tracking-tight">
            AI Optimization Plan <InfoHint>{hint}</InfoHint>
          </h2>
          <p className="text-[15px] leading-relaxed text-foreground/85">{plan.summary}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 text-[13px] text-muted-foreground">
          <span>Written {new Date(plan.generatedAt).toLocaleDateString("en-US", { dateStyle: "medium" })}</span>
          <span className="print:hidden">
            <CopyButton label="Copy plan" text={[plan.summary, ...listed.map(taskText).filter(Boolean)].join("\n\n")} />
          </span>
          {button}
        </div>
      </div>
      {status}

      {plan.suggestions && <ReadyToPaste s={plan.suggestions} />}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          <b className="text-foreground">{open.length}</b> to do · <b className="text-foreground">{done.length}</b> done
          {minutes > 0 && <> · about {hoursLabel(minutes)} of work in all</>}
        </p>
        <div className="flex gap-0.5 rounded-[9px] bg-muted p-[3px] print:hidden" role="group" aria-label="Which tasks to show">
          <button type="button" aria-pressed={!quick} className={segment(!quick)} onClick={() => setQuick(false)}>
            All tasks
          </button>
          <button type="button" aria-pressed={quick} className={segment(quick)} onClick={() => setQuick(true)}>
            Quick wins · {QUICK_MINUTES} min or less
          </button>
        </div>
      </div>

      <div className="overflow-hidden rounded-[10px] border border-border bg-card shadow-sm print:shadow-none">
        {groups.length === 0 && <p className="px-4 py-4 text-[13px] text-muted-foreground">No task here takes {QUICK_MINUTES} minutes or less.</p>}
        {groups.map((g, i) => (
          <section key={g.key}>
            <h3 className={`flex flex-wrap items-baseline gap-x-2.5 border-b border-border bg-muted/40 px-4 py-2.5 ${i > 0 ? "border-t" : ""}`}>
              <span className="text-xs font-semibold uppercase tracking-wide">{g.name}</span>
              <span className="text-xs font-normal text-muted-foreground">{g.hint}</span>
            </h3>
            <ol>
              {g.tasks.map((t) => (
                <AiPlanRow
                  key={t.id}
                  task={t}
                  checks={checks}
                  onJump={jump}
                  open={current === t.id}
                  onToggle={() => setOpenId(current === t.id ? null : t.id)}
                  extra={aiPlanExtra(t, data.facts, !!actions)}
                />
              ))}
            </ol>
          </section>
        ))}
        {doneOnly.length > 0 && (
          <div className="border-t border-border">
            <button
              type="button"
              aria-expanded={showDone}
              onClick={() => setShowDone(!showDone)}
              className="flex w-full items-center gap-3.5 px-4 py-3.5 text-left transition-colors hover:bg-muted/40"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0 text-green-600 dark:text-green-400" aria-hidden />
              <span className="min-w-0 flex-1 text-sm">
                <b className="font-semibold">{doneOnly.length} already done</b>
                <span className="text-muted-foreground">
                  {" "}
                  · {doneOnly.slice(0, 4).map((t) => shortTitle(t).toLowerCase()).join(", ")}
                  {doneOnly.length > 4 && ` and ${doneOnly.length - 4} more`}
                </span>
              </span>
              <ChevronRight className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform print:hidden ${showDone ? "rotate-90" : ""}`} aria-hidden />
            </button>
            <ul className={`${showDone ? "flex" : "hidden"} flex-wrap gap-1.5 px-4 pb-4 pl-[46px] print:flex`}>
              {doneOnly.map((t) => (
                <li key={t.id} title={t.found ?? undefined} className="rounded-full bg-muted px-2.5 py-0.5 text-xs">
                  {t.title}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  )
}

const PLACE_LABEL: Record<NonNullable<AiSuggestions["keywordStrategy"]>["placements"][number]["where"], string> = {
  description: "Description",
  services: "Services",
  posts: "Google Posts",
  website: "Website",
}

/** One part of the "Ready to paste" section: a heading, a note and a copy button for the whole part. */
function PasteBlock({ title, note, copy, children }: { title: string; note?: string; copy?: string; children: ReactNode }) {
  return (
    <section className="space-y-3 px-4 py-4 print:break-inside-avoid">
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
        <h3 className="text-xs font-semibold uppercase tracking-wide">{title}</h3>
        {note && <span className="text-xs text-muted-foreground">{note}</span>}
        {copy && (
          <span className="ml-auto print:hidden">
            <CopyButton text={copy} />
          </span>
        )}
      </div>
      {children}
    </section>
  )
}

/**
 * Above the checklist: a new description, a keyword strategy, attributes to add
 * and a reply to every unanswered review, written from the audit's facts
 * (backend: parseSuggestions in gbp-audit/aiPlan.ts) and ready to copy.
 */
function ReadyToPaste({ s }: { s: AiSuggestions }) {
  const k = s.keywordStrategy
  const placed = k && (Object.keys(PLACE_LABEL) as (keyof typeof PLACE_LABEL)[])
    .map((where) => ({ where, keywords: k.placements.filter((p) => p.where === where).map((p) => p.keyword) }))
    .filter((p) => p.keywords.length > 0)
  return (
    <Panel title="Ready to paste" hint="Written by AI from this audit's facts only. Read each one through before you publish it." flush>
      <div className="divide-y divide-border">
        {s.description && (
          <PasteBlock title="Business description" note={`${s.description.text.length} / 750 characters`} copy={s.description.text}>
            <p className="whitespace-pre-wrap text-sm leading-relaxed">{s.description.text}</p>
            <p className="text-xs text-muted-foreground">{s.description.why}</p>
          </PasteBlock>
        )}
        {k && (
          <PasteBlock title="Keyword strategy" copy={[k.main, ...k.related].join("\n")}>
            <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[130px_1fr]">
              <dt className="text-muted-foreground">Main keyword</dt>
              <dd>
                <Tag primary>{k.main}</Tag>
              </dd>
              {k.related.length > 0 && (
                <>
                  <dt className="text-muted-foreground">Related</dt>
                  <dd className="flex flex-wrap gap-1.5">
                    {k.related.map((r) => (
                      <Tag key={r}>{r}</Tag>
                    ))}
                  </dd>
                </>
              )}
              {k.areas.length > 0 && (
                <>
                  <dt className="text-muted-foreground">Areas to target</dt>
                  <dd className="flex flex-wrap gap-1.5">
                    {k.areas.map((a) => (
                      <Tag key={a}>{a}</Tag>
                    ))}
                  </dd>
                </>
              )}
              {placed?.map((p) => (
                <Fragment key={p.where}>
                  <dt className="text-muted-foreground">Use in {PLACE_LABEL[p.where]}</dt>
                  <dd>{p.keywords.join(", ")}</dd>
                </Fragment>
              ))}
            </dl>
          </PasteBlock>
        )}
        {s.attributes.length > 0 && (
          <PasteBlock title="Attributes to add" note={`${s.attributes.length} not on your profile yet`} copy={s.attributes.map((a) => a.name).join("\n")}>
            <ul className="space-y-2 text-sm">
              {s.attributes.map((a) => (
                <li key={a.name}>
                  <span className="text-xs text-muted-foreground">{a.group} · </span>
                  <b className="font-semibold">{a.name}</b>
                  <span className="text-muted-foreground"> — {a.why}</span>
                </li>
              ))}
            </ul>
          </PasteBlock>
        )}
        {s.reviewReplies.length > 0 && (
          <PasteBlock title="Review replies" note={`${s.reviewReplies.length} ${s.reviewReplies.length === 1 ? "review" : "reviews"} with no reply`}>
            <ul className="space-y-3">
              {s.reviewReplies.map((r, i) => (
                <li key={i} className="rounded-lg border border-border print:break-inside-avoid">
                  <div className="flex items-center justify-between gap-3 border-b border-border px-3 py-2">
                    <span className="flex min-w-0 items-center gap-2 text-xs font-semibold">
                      <span className="truncate">{r.author}</span>
                      {r.rating != null && <Stars value={r.rating} size="h-3 w-3" />}
                    </span>
                    <span className="print:hidden">
                      <CopyButton text={r.reply} />
                    </span>
                  </div>
                  {r.review && <p className="line-clamp-2 px-3 pt-2.5 text-xs italic text-muted-foreground">“{r.review}”</p>}
                  <p className="whitespace-pre-wrap px-3 py-2.5 text-sm leading-relaxed">{r.reply}</p>
                </li>
              ))}
            </ul>
          </PasteBlock>
        )}
      </div>
    </Panel>
  )
}

/** The plan's list, in reading order: the AI's priorities, the open tasks it wrote nothing for, then the suggestions on done ones. */
const AI_PLAN_GROUPS = [
  { key: "high", name: "Do first", hint: "the biggest effect on your ranking" },
  { key: "medium", name: "Then", hint: "the rest of the profile work" },
  { key: "low", name: "When you can", hint: "polish and habits" },
  { key: "fix", name: "Also to do", hint: "the audit's own fix, the AI wrote none" },
  { key: "suggest", name: "Suggestions", hint: "already passing, ideas to go further" },
] as const

const planGroup = (t: AiPlanTask): (typeof AI_PLAN_GROUPS)[number]["key"] => (t.status === "pass" ? "suggest" : t.solution ? t.solution.priority : "fix")

/** "45 minutes", "3 hours": the plan's total time, rounded to the half hour past the first. */
const hoursLabel = (minutes: number) => {
  if (minutes < 60) return `${Math.round(minutes)} minutes`
  const h = Math.round(minutes / 30) / 2
  return `${h} hour${h === 1 ? "" : "s"}`
}

/** What "Quick wins" keeps. */
const QUICK_MINUTES = 15

const DOT_STYLE: Record<AiPlanTask["status"], string> = {
  fail: "bg-red-500",
  warn: "bg-amber-500",
  pass: "bg-green-600",
  unknown: "ring-2 ring-inset ring-muted-foreground/60",
  manual: "ring-2 ring-inset ring-muted-foreground/60",
}

/** "Logo check", "Team photos check (manual)" as a list reads them: "Logo", "Team photos". */
const shortTitle = (t: AiPlanTask) => t.title.replace(/( check)?( \(manual\))?$/i, "")

/** A step with its first word, the verb, in bold. */
const withVerb = (step: string) => {
  const at = step.indexOf(" ")
  return at < 0 ? <b className="font-semibold">{step}</b> : (
    <>
      <b className="font-semibold">{step.slice(0, at)}</b>
      {step.slice(at)}
    </>
  )
}

/**
 * One task as one line (what the audit found, the time, the impact), opening
 * on the why and the steps beside the text to paste. Shut rows still print open.
 */
function AiPlanRow({
  task,
  checks,
  onJump,
  open,
  onToggle,
  extra,
}: {
  task: AiPlanTask
  checks: Map<string, Check>
  onJump?: (id: string) => void
  open: boolean
  onToggle: () => void
  /** What the audit adds beside the paste text. */
  extra: ReactNode
}) {
  const s = task.solution
  const linked = task.checks.map((id) => checks.get(id)).filter((c): c is Check => !!c && !c.manual && c.status !== "pass")
  const fixes = [...new Set(task.checks.map((id) => checks.get(id)?.fix).filter((f): f is string => !!f))]
  const side = !!s?.paste.length || !!extra
  return (
    <li className={`border-b border-border last:border-b-0 print:break-inside-avoid ${open ? "bg-brand-soft/30" : ""}`}>
      <button type="button" aria-expanded={open} onClick={onToggle} className="flex w-full items-center gap-3.5 px-4 py-3.5 text-left transition-colors hover:bg-muted/40">
        <span role="img" aria-label={task.status === "manual" ? "Check by hand" : STATUS_LABEL[task.status]} className={`h-2.5 w-2.5 shrink-0 rounded-full ${DOT_STYLE[task.status]}`} />
        <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-3 gap-y-0.5">
          <span className="text-sm font-semibold">{shortTitle(task)}</span>
          <span className="text-[13px] text-muted-foreground">{task.status === "manual" ? "Check this in your profile" : task.found}</span>
        </span>
        {s && <span className="hidden whitespace-nowrap text-[13px] text-muted-foreground sm:inline">{s.effort}</span>}
        {s && <span className={`shrink-0 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${PRIORITY_STYLE[s.impact]}`}>{IMPACT_LABEL[s.impact]}</span>}
        <ChevronRight className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform print:hidden ${open ? "rotate-90" : ""}`} aria-hidden />
      </button>
      <div className={`${open ? "grid" : "hidden"} gap-6 px-4 pb-5 pt-1 print:grid sm:pl-[42px] ${side ? "md:grid-cols-2" : ""}`}>
        <div className="space-y-3.5">
          {s ? (
            <>
              <p className="text-sm leading-relaxed text-foreground/80">{s.why}</p>
              <ol className="space-y-2">
                {s.steps.map((step, i) => (
                  <li key={i} className="flex gap-2.5 text-sm leading-normal">
                    <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-brand-soft text-xs font-semibold text-brand" aria-hidden>
                      {i + 1}
                    </span>
                    <span>{withVerb(step)}</span>
                  </li>
                ))}
              </ol>
              <p className="text-xs leading-relaxed text-muted-foreground">
                <span className="font-medium text-foreground">Expected impact:</span> {s.impactNote}
              </p>
            </>
          ) : fixes.length ? (
            <ul className="list-disc space-y-1 pl-5 text-sm leading-relaxed">
              {fixes.map((fix) => (
                <li key={fix}>{fix}</li>
              ))}
            </ul>
          ) : (
            <p className="text-sm leading-relaxed">{task.what}.</p>
          )}
          {linked.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
              In the audit:
              {linked.map((c) =>
                onJump ? (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => onJump(c.id)}
                    className="rounded-full border border-border bg-card px-2.5 py-0.5 font-medium transition-colors hover:border-brand hover:text-brand"
                  >
                    {c.label}
                  </button>
                ) : (
                  <span key={c.id} className="rounded-full border border-border px-2.5 py-0.5">
                    {c.label}
                  </span>
                ),
              )}
            </div>
          )}
        </div>
        {side && (
          <div className="min-w-0 space-y-3">
            {s?.paste.map((p, i) => (
              <div key={i} className="rounded-lg border border-border bg-card">
                <div className="flex items-center justify-between gap-3 border-b border-border px-3 py-2">
                  <span className="text-xs font-semibold text-muted-foreground">{p.label}</span>
                  <span className="print:hidden">
                    <CopyButton text={p.text} />
                  </span>
                </div>
                <p className="whitespace-pre-wrap px-3 py-2.5 text-sm leading-relaxed">{p.text}</p>
              </div>
            ))}
            {extra}
          </div>
        )}
      </div>
    </li>
  )
}

/** What the audit adds beside an AI plan task: the competitors' categories, or the Post Creator for the keyword (owner only). */
function aiPlanExtra(task: AiPlanTask, facts: Facts | null, owner: boolean): ReactNode {
  if (!facts) return null
  const rivals = facts.competitorProfiles
  if ((task.id === "competitor_keyword_gaps" || task.id === "additional_categories") && rivals?.length) {
    const own = ownCategories(facts.business)
    return (
      <div className="space-y-2 text-xs">
        <div className="font-semibold text-muted-foreground">
          What your top competitors use, primary first · <span className="rounded bg-amber-100 px-1.5 text-amber-900 dark:bg-amber-500/15 dark:text-amber-300">marked</span> = not on yours
        </div>
        {rivals.map((r) => (
          <div key={`${r.rank}-${r.title}`} className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-medium">
              #{r.rank} {r.title}
            </span>
            <CategoryTags primary={r.category} secondary={r.additionalCategories} own={own} />
          </div>
        ))}
      </div>
    )
  }
  const keyword = facts.keyword ?? facts.visibility?.keyword
  if (task.id === "keyword_relevance" && owner && keyword) {
    const url = facts.business.mapsUrl
    return (
      <Link href={`/dashboard/gmb/post-creator?${new URLSearchParams({ keyword, ...(url && { url }) })}`} className={`${LINK} inline-flex items-center gap-1.5`}>
        <Sparkles className="h-3.5 w-3.5" />
        Write more Google Posts for “{keyword}” with the Post Creator
      </Link>
    )
  }
  return null
}

/** Earlier audits of the same listing, to step back through. */
export function OtherAudits({ audits }: { audits: GbpAuditResponse["others"] }) {
  if (audits.length === 0) return null
  return (
    <Panel title="Earlier audits of this profile" flush>
      <div className="divide-y divide-border">
        {audits.map((a) => (
          <Link key={a.id} href={`/dashboard/google-maps-audit/${a.id}`} className="flex items-center justify-between gap-4 px-4 py-2.5 text-[13px] transition-colors hover:bg-muted">
            <span>{fmtDay(a.createdAt)}</span>
            <b className={`tabular-nums ${a.score !== null ? scoreText(a.score) : "text-muted-foreground"}`}>{a.score ?? "—"}</b>
          </Link>
        ))}
      </div>
    </Panel>
  )
}

// ── Website SEO health ───────────────────────────────────────────────────────

const secs = (ms: number) => `${(Math.ceil(ms / 100) / 10).toFixed(1)}s`
const pathOf = (url: string) => {
  try {
    const u = new URL(url)
    return u.pathname === "/" ? u.hostname.replace(/^www\./, "") : u.pathname
  } catch {
    return url
  }
}

function CategoryChecks({ report, category, className = "" }: { report: Report; category: Check["category"]; className?: string }) {
  const cat = report.categories.find((c) => c.key === category)
  const checks = report.checks.filter((c) => c.category === category)
  if (!cat || checks.length === 0) return null
  return (
    <Panel
      title={cat.label}
      meta={
        <>
          <span>
            {cat.passed} passed · {cat.warned + cat.failed} to fix
          </span>
          <span className={`text-[15px] font-semibold tabular-nums ${cat.score !== null ? scoreText(cat.score) : ""}`}>{cat.score ?? "—"}</span>
        </>
      }
      flush
      className={className}
    >
      <div className="divide-y divide-border">
        {checks.map((c) => (
          <CheckRow key={c.id} check={c} showPriority={false} />
        ))}
      </div>
    </Panel>
  )
}

export function WebsiteHealth({ facts, report }: { facts: Facts; report: Report }) {
  const w = facts.website
  const found = w?.servicePages.filter((p) => p.url).length ?? 0
  return (
    <div className="space-y-5">
      {!facts.business.website ? (
        <Notice>This profile has no website, so there is nothing to crawl. Adding one is the first fix.</Notice>
      ) : !w ? (
        <Notice>
          {facts.website === undefined
            ? "The website wasn't crawled in this audit. Run the audit again to add the website checks."
            : "The website couldn't be crawled this time. The checks below are marked not verified."}
        </Notice>
      ) : (
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard
            label="Mobile speed"
            hint="Google PageSpeed (mobile) for the homepage, and how long the main content takes to appear (LCP; good is 2.5s or less)."
            value={w.psi ? w.psi.score : "—"}
            tone={w.psi ? scoreText(w.psi.score) : "text-foreground"}
            caption={w.psi ? `LCP ${secs(w.psi.lcpMs)}` : "Not measured"}
            fill={w.psi?.score ?? null}
            fillClass={w.psi ? scoreFill(w.psi.score) : undefined}
          />
          <StatCard
            label="Service pages"
            hint="Services from the profile (the keyword and categories) that have a page on the site."
            value={`${found}/${w.servicePages.length}`}
            tone={found < w.servicePages.length ? "text-amber-600 dark:text-amber-400" : "text-foreground"}
            caption={w.locationPages.length ? `${w.locationPages.length} location page${w.locationPages.length === 1 ? "" : "s"}` : "No location pages"}
          />
          <StatCard
            label="Broken links"
            hint="Links on the homepage and service pages that lead to an error."
            value={w.brokenLinks.length}
            tone={w.brokenLinks.length ? "text-red-500" : "text-foreground"}
            caption={`of ${w.linksChecked} checked`}
          />
          <StatCard label="Pages found" hint="Pages on the site found in its links and sitemap." value={w.pagesFound} tone="text-foreground" caption={hostOf(w.finalUrl) ?? w.url} />
        </div>
      )}

      <div className="grid items-start gap-5 xl:grid-cols-3">
        <CategoryChecks report={report} category="website" className="xl:col-span-2" />
        {w && (
          <div className="space-y-5">
            <Panel title="Homepage" meta={<ExtLink href={w.finalUrl} className={LINK}>Open</ExtLink>}>
              <KeyValues
                rows={[
                  ["Title", w.title ? <span className="line-clamp-2">{w.title}</span> : <span className="text-red-500">Missing</span>],
                  ["Description", w.metaDescription ? `${w.metaDescription.length} chars` : <span className="text-red-500">Missing</span>],
                  ["Main heading", w.h1 ? <span className="line-clamp-2">{w.h1}</span> : <span className="text-muted-foreground">None</span>],
                  ["Schema", w.schemaTypes.length ? w.schemaTypes.slice(0, 3).join(", ") : <span className="text-muted-foreground">None</span>],
                  ["SSL", w.ssl ? (w.ssl.valid ? (w.ssl.daysLeft != null ? `Valid, ${w.ssl.daysLeft} days left` : "Valid") : <span className="text-red-500">Invalid</span>) : "—"],
                ]}
              />
            </Panel>
            <Panel title="Pages for your services" hint="The page that covers each service best, from its address, title and main heading." flush>
              <div className="divide-y divide-border">
                {w.servicePages.map((p) => (
                  <div key={p.term} className="flex items-baseline justify-between gap-4 px-4 py-2.5 text-[13px]">
                    <span className="truncate first-letter:uppercase">{p.term}</span>
                    {p.url ? (
                      <ExtLink href={p.url} className="max-w-[55%] shrink-0 truncate text-brand">
                        {pathOf(p.url)}
                      </ExtLink>
                    ) : (
                      <span className="shrink-0 text-red-500">No page</span>
                    )}
                  </div>
                ))}
              </div>
            </Panel>
            {w.locationPages.length > 0 && (
              <Panel title="Location pages" flush>
                <div className="divide-y divide-border">
                  {w.locationPages.map((u) => (
                    <ExtLink key={u} href={u} className="block truncate px-4 py-2.5 text-[13px] text-brand">
                      {pathOf(u)}
                    </ExtLink>
                  ))}
                </div>
              </Panel>
            )}
            {w.brokenLinks.length > 0 && (
              <Panel title="Broken links" flush>
                <div className="divide-y divide-border">
                  {w.brokenLinks.slice(0, 15).map((l) => (
                    <div key={`${l.page}-${l.url}`} className="px-4 py-2.5 text-[13px]">
                      <div className="flex items-baseline gap-2">
                        <span className="shrink-0 font-medium tabular-nums text-red-500">{l.status ?? "Error"}</span>
                        <span className="truncate">{l.url}</span>
                      </div>
                      <div className="truncate text-xs text-muted-foreground">on {pathOf(l.page)}</div>
                    </div>
                  ))}
                </div>
              </Panel>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

// ── Local citations ──────────────────────────────────────────────────────────

const CITATION_STYLE = {
  listed: { label: "Listed", tone: "text-green-600 dark:text-green-400" },
  missing: { label: "Missing", tone: "text-red-500" },
  unreachable: { label: "Couldn't check", tone: "text-muted-foreground" },
} as const

/** The directories behind a citations issue, each a link: the listing if found, else where to add the business. */
function DirectoryLinks({ rows }: { rows: NonNullable<Report["directories"]> }) {
  if (rows.length === 0) return null
  return (
    <div className="min-w-0 md:col-span-2 print:col-span-2">
      <div className="mb-1.5 text-xs font-medium text-muted-foreground">
        The {rows.length} {rows.length === 1 ? "directory" : "directories"}: click one to {rows.some((d) => d.you === "missing") ? "add the business" : "open it"}
      </div>
      <div className="flex flex-wrap gap-1.5">
        {rows.map((d) => {
          const s = d.you ? CITATION_STYLE[d.you] : null
          const href = d.you === "listed" ? (d.yourListing ?? d.url) : d.you === "missing" ? d.addUrl : d.url
          return (
            <ExtLink key={d.name} href={href} className="inline-flex items-center gap-1.5 rounded-[5px] border border-border bg-card px-2 py-1 text-xs hover:bg-muted">
              <span className="font-medium">{d.name}</span>
              {s && <span className={s.tone}>{s.label}</span>}
            </ExtLink>
          )
        })}
      </div>
    </div>
  )
}

export function LocalCitations({ facts, report }: { facts: Facts; report: Report }) {
  const c = facts.citations
  const b = facts.business
  if (!c) {
    return (
      <Notice>
        {c === undefined
          ? "Local directories weren't checked in this audit. Run the audit again to see where the business is listed."
          : "The local directories couldn't be reached this time. Run the audit again to check them."}
      </Notice>
    )
  }
  const count = (s: keyof typeof CITATION_STYLE) => c.sites.filter((x) => x.status === s).length
  const rows = report.directories ?? []
  const rivals = facts.competitorCitations ?? []
  const used = rows.filter((r) => r.competitors.length > 0)
  const gaps = used.filter((r) => r.you === "missing")
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="You're listed on" hint="Directories where the business already has a live listing." value={count("listed")} tone="text-green-600 dark:text-green-400" caption={`of ${c.sites.length} directories`} />
        <StatCard label="Missing" hint="Directories where the business has no listing yet." value={count("missing")} tone={count("missing") ? "text-red-500" : "text-foreground"} caption="Get listed below" />
        <StatCard
          label="Competitors are on"
          hint="Directories where at least one of the top 3 competitors has a live listing, and how many of those the business is missing from."
          value={rivals.length ? used.length : "—"}
          tone="text-foreground"
          caption={rivals.length ? `You're missing ${gaps.length} of them` : "Not checked in this audit"}
        />
        <StatCard label="Couldn't check" hint="Directories that didn't answer this time. They aren't counted against the business." value={count("unreachable")} tone="text-foreground" caption={`Checked ${fmtDay(c.checkedAt)}`} />
      </div>

      <CategoryChecks report={report} category="citations" />

      {rivals.length > 0 && (
        <Panel title="Your top 3 competitors' citations" hint="Live listings the top competitors already have on these directories. Each link opens the published listing.">
          <div className="grid gap-4 lg:grid-cols-3">
            {rivals.map((r) => (
              <RivalCitationCard key={`${r.rank}-${r.title}`} rival={r} profile={facts.competitorProfiles?.find((p) => p.rank === r.rank) ?? null} rows={rows} />
            ))}
          </div>
        </Panel>
      )}

      <Panel
        title="Local citation directories"
        hint="Each listing repeats the business's name, address and phone, which Google checks against the profile, and links to its website. Directories competitors use come first."
        flush
      >
        <p className="border-b border-border px-4 py-3 text-[13px] leading-relaxed text-muted-foreground">
          List {b.name} on every directory marked <span className="font-medium text-red-500">Missing</span>, starting with the ones your competitors use, with exactly the same name, address and phone as
          the Google profile.
        </p>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] border-collapse text-[13px]">
            <thead>
              <tr>
                <th className={TH}>Directory</th>
                <th className={`${TH} w-28`}>You</th>
                {rivals.length > 0 && <th className={TH}>Competitors listed</th>}
                <th className={`${TH} text-right`}>Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map((d) => (
                <tr key={d.name}>
                  <td className={TD}>
                    <ExtLink href={d.url} className="font-medium">
                      {d.name}
                    </ExtLink>
                  </td>
                  <td className={`${TD} ${d.you ? CITATION_STYLE[d.you].tone : "text-muted-foreground"}`}>{d.you ? CITATION_STYLE[d.you].label : "—"}</td>
                  {rivals.length > 0 && (
                    <td className={TD}>
                      {d.competitors.length ? (
                        <span className="flex flex-wrap gap-1.5">
                          {d.competitors.map((x) => (
                            <ExtLink key={x.rank} href={x.listingUrl} className="rounded-[5px] bg-muted px-1.5 py-0.5 text-xs">
                              #{x.rank} {x.title}
                            </ExtLink>
                          ))}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">None</span>
                      )}
                    </td>
                  )}
                  <td className={`${TD} text-right`}>
                    <span className="inline-flex flex-wrap justify-end gap-x-3 gap-y-1">
                      {d.you === "listed" && d.yourListing && (
                        <ExtLink href={d.yourListing} className="text-brand">
                          View listing
                        </ExtLink>
                      )}
                      {d.you === "missing" && (
                        <ExtLink href={d.addUrl} className="font-medium text-brand">
                          Get listed
                        </ExtLink>
                      )}
                      {d.categoryUrl && d.you !== "unreachable" && (
                        <ExtLink href={d.categoryUrl} className="text-muted-foreground">
                          {b.category ?? "Category"} listings
                        </ExtLink>
                      )}
                      {d.you === "unreachable" && (
                        <ExtLink href={d.url} className="text-muted-foreground">
                          Open
                        </ExtLink>
                      )}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  )
}

/** One competitor: who they are, and up to five of their live listings, the most shared directories first. */
function RivalCitationCard({
  rival,
  profile,
  rows,
}: {
  rival: NonNullable<Facts["competitorCitations"]>[number]
  profile: NonNullable<Facts["competitorProfiles"]>[number] | null
  rows: NonNullable<Report["directories"]>
}) {
  const live = rows.flatMap((d) => {
    const hit = d.competitors.find((x) => x.rank === rival.rank)
    return hit ? [{ name: d.name, url: hit.listingUrl, shared: d.competitors.length }] : []
  })
  const shown = live.slice(0, 5)
  return (
    <div className="flex min-w-0 flex-col gap-3 rounded-[10px] border border-border p-4">
      <div className="min-w-0">
        <div className="text-xs text-muted-foreground">#{rival.rank} for the keyword</div>
        <div className="truncate text-[14px] font-semibold">{rival.title}</div>
        <div className="mt-1 space-y-0.5 text-xs text-muted-foreground">
          {profile && (
            <div>
              {profile.rating != null ? `${profile.rating.toFixed(1)}★` : "No rating"}
              {profile.reviewCount != null ? ` · ${profile.reviewCount.toLocaleString()} reviews` : ""}
              {profile.category ? ` · ${profile.category}` : ""}
            </div>
          )}
          {profile?.address && <div className="truncate">{profile.address}</div>}
          {profile?.phone && <div>{profile.phone}</div>}
          {profile?.website && (
            <ExtLink href={profile.website} className="block truncate text-brand">
              {hostOf(profile.website) ?? profile.website}
            </ExtLink>
          )}
        </div>
      </div>
      <div className="border-t border-border pt-3">
        <div className="mb-1.5 text-xs font-medium">
          Live citations: {live.length} of {rival.citations.sites.length}
        </div>
        {shown.length === 0 ? (
          <p className="text-xs text-muted-foreground">No listings found on these directories.</p>
        ) : (
          <ul className="space-y-1">
            {shown.map((l) => (
              <li key={l.name} className="flex items-baseline justify-between gap-2 text-[13px]">
                <ExtLink href={l.url} className="truncate text-brand">
                  {l.name}
                </ExtLink>
                {l.shared > 1 && <span className="shrink-0 text-[11px] text-muted-foreground">{l.shared} competitors here</span>}
              </li>
            ))}
          </ul>
        )}
        {live.length > shown.length && <div className="mt-1 text-xs text-muted-foreground">and {live.length - shown.length} more in the table below</div>}
      </div>
    </div>
  )
}

// ── Posts, buying-intent searches, competitors' profiles ─────────────────────

function LatestPosts({ facts }: { facts: Facts }) {
  const posts = facts.posts
  if (posts === undefined) return null
  return (
    <Panel title="Latest Google Posts" hint="The newest posts on the profile: offers, news and events." flush>
      {!posts ? (
        <p className="p-4 text-[13px] text-muted-foreground">Posts couldn&apos;t be fetched this time.</p>
      ) : posts.items.length === 0 ? (
        <p className="p-4 text-[13px] text-muted-foreground">No posts on this profile.</p>
      ) : (
        <div className="divide-y divide-border">
          {posts.items.slice(0, 5).map((p, i) => (
            <div key={i} className="px-4 py-2.5 text-[13px]">
              <div className="text-xs text-muted-foreground">{p.publishedAt ? fmtDay(p.publishedAt) : "Undated"}</div>
              {p.text && <p className="mt-0.5 line-clamp-3 leading-relaxed">{p.text}</p>}
            </div>
          ))}
        </div>
      )}
    </Panel>
  )
}

function BuyingIntent({ facts }: { facts: Facts }) {
  const ranks = facts.commercialRanks
  if (!ranks?.length) return null
  return (
    <Panel title="Buying-intent searches" hint="What customers ready to call search for, searched from the business's own location." flush>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[520px] border-collapse text-[13px]">
          <thead>
            <tr>
              <th className={TH}>Search</th>
              <th className={`${TH} w-24`}>Your rank</th>
              <th className={TH}>Top 3</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {ranks.map((r) => (
              <tr key={r.keyword}>
                <td className={`${TD} font-medium`}>{r.keyword}</td>
                <td className={`${TD} tabular-nums ${r.rank != null && r.rank <= 3 ? "text-green-600 dark:text-green-400" : r.rank != null && r.rank <= 10 ? "text-amber-600 dark:text-amber-400" : "text-red-500"}`}>
                  {r.rank != null ? `#${r.rank}` : `${r.depth}+`}
                </td>
                <td className={`${TD} text-muted-foreground`}>{r.top.join(" · ") || "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  )
}

function RivalProfiles({ facts }: { facts: Facts }) {
  const rivals = facts.competitorProfiles
  if (!rivals?.length) return null
  const b = facts.business
  const ref = Date.parse(facts.sources?.reviews?.fetchedAt ?? facts.fetchedAt)
  const in90 = (dates: string[] | null, requested: number) => {
    if (!dates) return "—"
    const n = dates.filter((d) => ref - Date.parse(d) <= 90 * 86_400_000).length
    return `${n}${n === requested ? "+" : ""}`
  }
  const yours = ownCategories(b)
  const own = facts.reviews ? in90(facts.reviews.items.map((r) => r.publishedAt).filter((d): d is string => !!d), facts.reviews.requested) : "—"
  const rows = [
    { key: "you", title: `${b.name} (you)`, rating: b.rating, reviews: b.reviewCount, recent: own, photos: b.totalPhotos, primary: b.category, secondary: b.additionalCategories, own: undefined },
    ...rivals.map((r) => ({
      key: `${r.rank}-${r.title}`,
      title: `#${r.rank} ${r.title}`,
      rating: r.rating,
      reviews: r.reviewCount,
      recent: in90(r.reviewDates, r.reviewsRequested),
      photos: r.totalPhotos,
      primary: r.category,
      secondary: r.additionalCategories,
      own: yours,
    })),
  ]
  return (
    <Panel
      title="Competitors' profiles"
      hint="The top three businesses for the keyword, from their own listings: reviews gained in the last 90 days, photos, and every category they use, primary first. Categories marked are ones your profile doesn't have."
      flush
    >
      <div className="overflow-x-auto">
        <table className="w-full min-w-[680px] border-collapse text-[13px]">
          <thead>
            <tr>
              <th className={TH}>Business</th>
              <th className={`${TH} w-16 text-right`}>Rating</th>
              <th className={`${TH} w-20 text-right`}>Reviews</th>
              <th className={`${TH} w-24 text-right`}>New, 90d</th>
              <th className={`${TH} w-16 text-right`}>Photos</th>
              <th className={TH}>Primary &amp; secondary categories</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map((r, i) => (
              <tr key={r.key} className={i === 0 ? "bg-brand-soft/40" : ""}>
                <td className={`${TD} font-medium`}>{r.title}</td>
                <td className={`${TD} text-right tabular-nums`}>{r.rating?.toFixed(1) ?? "—"}</td>
                <td className={`${TD} text-right tabular-nums`}>{r.reviews?.toLocaleString() ?? "—"}</td>
                <td className={`${TD} text-right tabular-nums`}>{r.recent}</td>
                <td className={`${TD} text-right tabular-nums`}>{r.photos?.toLocaleString() ?? "—"}</td>
                <td className={TD}>
                  <CategoryTags primary={r.primary} secondary={r.secondary} own={r.own} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  )
}

/** The second row of review figures: pace, reply time, negative share, and whether reviews name the service. */
function ReviewQuality({ report }: { report: Report }) {
  const s = report.reviewStats
  if (s.last30 === undefined) return null
  const n = (c: { count: number; atLeast: boolean } | null | undefined) => (c ? `${c.count}${c.atLeast ? "+" : ""}` : "—")
  const hours = s.medianReplyHours
  return (
    <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
      <StatCard label="New reviews" hint="Reviews received in the last 30 and 90 days." value={n(s.last30)} tone="text-foreground" caption={`in 30 days · ${n(s.last90)} in 90`} />
      <StatCard
        label="Reply time"
        hint="Typical (median) time from a review to the owner's reply. Good is under two days."
        value={hours == null ? "—" : hours < 48 ? `${Math.max(1, Math.round(hours))}h` : `${Math.round(hours / 24)}d`}
        tone={hours != null && hours > 168 ? "text-red-500" : "text-foreground"}
        caption={hours == null ? "No replies to measure" : "median"}
      />
      <StatCard
        label="Negative reviews"
        hint="Share of all reviews that are 1 or 2 stars."
        value={s.negativeShare != null ? `${Math.round(s.negativeShare * 100)}%` : "—"}
        tone={s.negativeShare != null && s.negativeShare > 0.15 ? "text-red-500" : "text-foreground"}
        caption="1–2★ of all reviews"
      />
      <StatCard
        label="Mention the service"
        hint="Recent reviews that name the keyword or category: they help the profile rank for it."
        value={s.keywordMentions ? `${s.keywordMentions.count}/${s.sampled}` : "—"}
        tone="text-foreground"
        caption={s.keywordMentions ? `name “${s.keywordMentions.term}”` : "—"}
      />
    </div>
  )
}

/** The number beside each tab: what there is to fix there. */
export function tabCounts(data: GbpAuditResponse): Partial<Record<TabKey, number>> {
  const findings = data.report?.findings ?? []
  return {
    profile: findings.filter((f) => f.category !== "website" && f.category !== "citations").length,
    website: findings.filter((f) => f.category === "website").length,
    citations: data.facts?.citations?.sites.filter((s) => s.status === "missing").length ?? 0,
    "ai-plan": aiPlanOf(data)?.tasks.filter((t) => t.status !== "pass").length ?? 0,
  }
}
