"use client"

import { Component, useEffect, useState, type ReactNode } from "react"
import Image from "next/image"
import { CheckCircle2, Loader2, RefreshCw, XCircle } from "lucide-react"
import { def, type AdjustedScores, type Deliverable, type GbpPost, type Inputs, type RunKey, type ScoreAdjust, type ScoreKey } from "@/lib/report-builder"
import { domainOf } from "@/components/report-builder/runs"
import { AeoSection, AiPostSection, CitationsSection, DirectionsSection, GbpPlanSection, Pending, Section, SiteAuditSection } from "@/components/report-builder/sections"
import { DownloadAll, type PostActions } from "@/components/report-builder/post-card"
import { CitationsBlock } from "@/components/report-builder/citations"
import {
  AdsSection,
  AiPromptsSection,
  CompetitorSection,
  KeywordMagicSection,
  KeywordScoreSection,
  LinksSection,
  MapsTrackerSection,
  RankSection,
  SerpSection,
  YoutubeSection,
} from "@/components/report-builder/tool-sections"

// The client report itself: the cover and every section, as the team sees it
// while it builds (with tick boxes) and as a client opens it from a shared link.

/** `since`: when this page started following the run, for the time limit on a run that never finishes. */
export type RunState = { id?: string; state: "waiting" | "running" | "done" | "failed"; data?: any; error?: string; since?: number }

const PENDING_TEXT: Record<RunKey, string> = {
  gbp: "Auditing the Google Business Profile",
  site: "Crawling the website",
  page: "Auditing the homepage",
  aeo: "Asking the AI assistants about the site",
  serp: "Searching Google",
  rank: "Checking Google rankings",
  maps: "Scanning the grid on Google Maps",
  llm: "Asking ChatGPT, Gemini, Claude and Perplexity",
  ads: "Analysing the site for Google Ads",
  comp: "Comparing with the pages ranking above",
  links: "Mapping the site's internal links",
  magic: "Researching keywords",
  score: "Scoring the homepage for the keyword",
  yt: "Checking YouTube",
}

/** A section that couldn't be built or shown: why, and a way to try again. */
function FailedNote({ what, reason, onRetry }: { what: string; reason?: string; onRetry?: () => void }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-red-500/25 bg-red-500/5 px-4 py-3 text-[13px]">
      <span className="flex min-w-0 items-start gap-2">
        <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-500" aria-hidden />
        <span>
          <b className="font-medium">{what}</b> {reason}
        </span>
      </span>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-border bg-card px-3 font-medium transition-colors hover:bg-muted print:hidden"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden /> Try again
        </button>
      )}
    </div>
  )
}

/**
 * One section that throws while drawing (a tool's data in a shape its view
 * didn't expect) shows a note in its place. Uncaught, it took the whole report
 * down to the dashboard's error page.
 */
class SectionBoundary extends Component<{ children: ReactNode; onRetry?: () => void }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch(error: unknown) {
    console.error("[report-builder] a section failed to draw:", error)
  }
  render() {
    if (!this.state.failed) return this.props.children
    return <FailedNote what="This section couldn't be shown." reason="Its results came back in a form the report didn't expect. Running the check again usually fixes it." onRetry={this.props.onRetry} />
  }
}

const SCORE_NAMES: Record<ScoreKey, string> = { site: "Website score", page: "Website score", aeo: "AEO score", geo: "GEO score", score: "Keyword score" }

/** The overall scores a finished section shows, as its audit gave them. */
function auditScores(d: Deliverable, data: any): Partial<Record<ScoreKey, number>> {
  const n = (v: unknown) => (typeof v === "number" ? Math.round(v) : undefined)
  const found: Partial<Record<ScoreKey, number | undefined>> =
    d === "siteAudit"
      ? { site: n(data?.report?.overallScore) }
      : d === "pageAudit"
        ? { page: n(data?.report?.overallScore) }
        : d === "aeo"
          ? { aeo: n(data?.breakdown?.aeo), geo: n(data?.breakdown?.geo) }
          : d === "keywordScore"
            ? { score: n(data?.overallScore) }
            : {}
  return Object.fromEntries(Object.entries(found).filter(([, v]) => v !== undefined))
}

/**
 * A section's adjusted scores, marked for whoever reads the report (on screen, the
 * shared link and the PDF) with the audit's own score beside each; and for the
 * team, a field per score to adjust it or put the audit's back.
 */
function ScoreNote({ found, scores, onScore }: { found: Partial<Record<ScoreKey, number>>; scores: AdjustedScores; onScore?: (k: ScoreKey, v: ScoreAdjust | null) => void }) {
  const keys = Object.keys(found) as ScoreKey[]
  const adjusted = keys.filter((k) => scores[k])
  if (!keys.length || (!onScore && !adjusted.length)) return null
  return (
    <div className="mb-4 space-y-2 print:break-inside-avoid">
      {adjusted.length > 0 && (
        <p className="rounded-[10px] border border-amber-500/30 bg-amber-500/5 px-4 py-2.5 text-xs leading-relaxed">
          <b className="font-semibold">Score adjusted by the FreeSERP team.</b>{" "}
          {adjusted.map((k) => `${SCORE_NAMES[k]} ${scores[k]!.score}/100 (the audit scored ${scores[k]!.original}/100)`).join("; ")}.
          {adjusted.some((k) => k === "aeo" || k === "geo") && " The category grades are scaled to match."}
        </p>
      )}
      {onScore && (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-[10px] border border-dashed border-border px-4 py-2.5 text-xs print:hidden">
          <span className="font-medium text-muted-foreground">Adjust the overall score before sending:</span>
          {keys.map((k) => (
            <ScoreField key={k} k={k} audit={found[k]!} adj={scores[k]} onScore={onScore} />
          ))}
        </div>
      )}
    </div>
  )
}

function ScoreField({ k, audit, adj, onScore }: { k: ScoreKey; audit: number; adj?: ScoreAdjust; onScore: (k: ScoreKey, v: ScoreAdjust | null) => void }) {
  const current = adj?.score ?? audit
  const [v, setV] = useState(String(current))
  useEffect(() => setV(String(current)), [current])
  const n = Number(v)
  const valid = v.trim() !== "" && Number.isInteger(n) && n >= 0 && n <= 100
  const apply = () => valid && n !== current && onScore(k, n === audit ? null : { score: n, original: audit })
  return (
    <span className="flex items-center gap-1.5">
      <label htmlFor={`score-${k}`}>{SCORE_NAMES[k]}</label>
      <input
        id={`score-${k}`}
        type="number"
        min={0}
        max={100}
        step={1}
        value={v}
        onChange={(e) => setV(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && apply()}
        aria-invalid={!valid}
        className="h-7 w-16 rounded-md border border-border bg-card px-2 tabular-nums aria-invalid:border-red-500"
      />
      <button type="button" onClick={apply} disabled={!valid || n === current} className="h-7 rounded-md bg-brand px-2.5 font-medium text-white disabled:opacity-40">
        Apply
      </button>
      {adj && (
        <button type="button" onClick={() => onScore(k, null)} className="h-7 rounded-md px-2 font-medium text-brand hover:underline">
          Reset to audit&apos;s {adj.original}
        </button>
      )}
    </span>
  )
}

export const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { day: "numeric", month: "long", year: "numeric" })

/** The section's place on the page, for the cover's links. */
const anchor = (d: Deliverable) => `section-${d}`

export function ReportDocument({
  id,
  createdAt,
  sel,
  inputs,
  business,
  runOf,
  posts,
  off = [],
  onToggle,
  postActions,
  onRetry,
  shared = false,
  citations,
  scores = {},
  onScore,
}: {
  id: string
  createdAt: string
  sel: Deliverable[]
  inputs: Inputs
  business: string
  runOf: (d: Deliverable) => RunState | undefined
  posts: GbpPost[]
  /** Sections ticked off: folded on screen, left out of the print. */
  off?: Deliverable[]
  /** The team's view: a tick box on every section. */
  onToggle?: (d: Deliverable) => void
  /** The team's view: what can be done with the sample posts. */
  postActions?: PostActions
  /** Start a failed section's check again. */
  onRetry?: (d: Deliverable) => void
  /** Opened from a shared link, by someone with no account. */
  shared?: boolean
  /** On a shared link: the directory pages the business was published on. The team's view reads them itself. */
  citations?: string[] | null
  /** Overall scores the team adjusted: shown in place of the audit's, and marked as adjusted. */
  scores?: AdjustedScores
  /** The team's view: adjust a score, or (null) put the audit's back. */
  onScore?: (k: ScoreKey, v: ScoreAdjust | null) => void
}) {
  // The PDF's file name: the business and the report, not the app's page title.
  useEffect(() => {
    const before = document.title
    document.title = `${business} · Local growth report`
    return () => {
      document.title = before
    }
  }, [business])

  // A PDF can't be clicked: rows that fold away (the AEO fixes) print open.
  useEffect(() => {
    let opened: HTMLDetailsElement[] = []
    const open = () => {
      // Added to, not replaced: Chrome can fire beforeprint twice for one print.
      const shut = [...document.querySelectorAll<HTMLDetailsElement>("details:not([open])")].filter((d) => !d.parentElement?.closest("details"))
      shut.forEach((d) => (d.open = true))
      opened = [...opened, ...shut]
    }
    const close = () => {
      opened.forEach((d) => (d.open = false))
      opened = []
    }
    window.addEventListener("beforeprint", open)
    window.addEventListener("afterprint", close)
    return () => {
      window.removeEventListener("beforeprint", open)
      window.removeEventListener("afterprint", close)
    }
  }, [])

  const grid = Number(inputs.grid) || 3
  const titleOf = (d: Deliverable) => (d === "mapsTracker" ? `${def(d).title} (${grid}×${grid} grid)` : def(d).title)
  const allDone = sel.every((d) => runOf(d)?.state === "done" || runOf(d)?.state === "failed")
  const shown = sel.filter((d) => !off.includes(d))
  const numberOf = (d: Deliverable) => (shown.includes(d) ? shown.indexOf(d) + 1 : null)
  // Printed pages: A4, and a footer of our own with the business and the page
  // number. The cover page has no top or bottom margin, which leaves no room for
  // the browser's date-and-address header and footer, so Chrome drops them on
  // every page. Its sides match the other pages: Chrome lays every page out at
  // the first page's width.
  const footer = `${business} · Local growth report`.replace(/["\\<>]/g, "")
  const pageCss = `@media print {
  @page { size: A4; margin: 14mm 12mm 16mm;
    @bottom-left { content: "${footer}"; font: 8pt system-ui, sans-serif; color: #71717a; }
    @bottom-right { content: "Page " counter(page) " of " counter(pages); font: 8pt system-ui, sans-serif; color: #71717a; }
  }
  @page cover { margin: 0 12mm; @bottom-left { content: none; } @bottom-right { content: none; } }
}`

  const content = (d: Deliverable) => {
    const r = runOf(d)
    if (r?.state === "failed") return <FailedNote what="This section couldn't be built." reason={r.error} onRetry={onRetry ? () => onRetry(d) : undefined} />
    if (r?.state !== "done") return <Pending what={r?.state === "waiting" ? "Waiting for the check it builds on" : PENDING_TEXT[def(d).run]} detail="This section fills in by itself." />
    const data = r.data
    /** The score the report shows: the team's when adjusted, else the audit's. */
    const shown = (k: ScoreKey, v: number) => scores[k]?.score ?? v
    switch (d) {
      case "gbpAudit":
        return (
          <div className="space-y-8">
            <GbpPlanSection data={data} />
            <div>
              <h3 className="mb-3 text-[15px] font-semibold tracking-tight">Free citations we&apos;ve created for you</h3>
              {shared ? <CitationsSection data={data} created={citations} /> : <CitationsBlock reportId={id} data={data} />}
            </div>
          </div>
        )
      case "aiPost":
        return <AiPostSection data={data} posts={posts} actions={postActions} />
      case "directions":
        return <DirectionsSection data={data} />
      case "mapsTracker":
        return <MapsTrackerSection scan={data} />
      case "rankTracker":
        return <RankSection data={data} />
      case "quickSerp":
        return <SerpSection data={data} />
      case "youtube":
        return <YoutubeSection data={data} />
      case "aiPrompts":
        return <AiPromptsSection data={data} brand={inputs.name ?? business} />
      case "siteAudit":
      case "pageAudit":
        return <SiteAuditSection report={{ ...data.report, overallScore: shown(d === "siteAudit" ? "site" : "page", data.report.overallScore) }} groups={data.groups} capture={!shared} />
      case "ads":
        return <AdsSection data={data} />
      case "competitor":
        return <CompetitorSection analysis={data} />
      case "links":
        return <LinksSection analysis={data} />
      case "aeo": {
        const b = data.breakdown
        if (!b) return <AeoSection report={data} />
        const aeo = shown("aeo", b.aeo)
        const geo = shown("geo", b.geo)
        // The category grades and the radar follow the overall scores by the same share, so the section reads as one.
        const ratio = b.aeo + b.geo > 0 ? (aeo + geo) / (b.aeo + b.geo) : 1
        const categories = ratio === 1 ? b.categories : b.categories.map((c: any) => ({ ...c, score: Math.max(0, Math.min(100, Math.round(c.score * ratio))) }))
        return (
          <AeoSection
            report={{
              ...data,
              breakdown: { ...b, aeo, geo, categories },
              // No "since last audit" change measured from an adjusted score.
              previous: scores.aeo || scores.geo ? null : data.previous,
            }}
          />
        )
      }
      case "keywordMagic":
        return <KeywordMagicSection data={data} />
      case "keywordScore":
        return <KeywordScoreSection analysis={data.overallScore != null ? { ...data, overallScore: shown("score", data.overallScore) } : data} keyword={inputs.kw ?? ""} />
    }
  }

  return (
    <>
      <style>{pageCss}</style>
      <header className="rounded-2xl border border-border bg-gradient-to-br from-brand/10 via-card to-card p-6 sm:p-8 print:mb-0 print:mt-[12mm] print:flex print:min-h-[272mm] print:flex-col print:bg-none print:bg-brand/5 print:p-[14mm] print:[page:cover]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 print:gap-3">
            <Image src="/logo.png" alt="FreeSERP" width={44} height={44} className="size-9 rounded-lg object-contain print:size-11" priority />
            <div className="leading-tight">
              <div className="text-[15px] font-semibold tracking-tight print:text-[18px]">FreeSERP</div>
              <div className="text-[11px] font-semibold uppercase tracking-wider text-brand">Local growth report</div>
            </div>
          </div>
          <div className="text-xs text-muted-foreground">
            Report ID <span className="font-mono font-semibold text-foreground">{id.toUpperCase()}</span>
          </div>
        </div>
        <div className="print:my-auto">
          <h1 className="mt-4 text-[28px] font-semibold leading-tight tracking-tight print:text-[40px]">{business}</h1>
          <p className="mt-1 text-[13px] text-muted-foreground print:mt-3 print:text-[15px]">
            Prepared {day(createdAt)}
            {inputs.web ? ` · ${domainOf(inputs.web)}` : ""}
          </p>
        </div>
        <div className="mb-3 hidden text-xs font-semibold uppercase tracking-wider text-muted-foreground print:block">What&apos;s inside</div>
        <ol className="mt-5 grid gap-2 sm:grid-cols-2 print:mt-0 print:grid-cols-1 print:gap-4 print:border-t print:border-border print:pt-4">
          {sel.map((d) => {
            const s = runOf(d)?.state
            const n = numberOf(d)
            return (
              <li key={d} className={n ? "" : "text-muted-foreground line-through print:hidden"}>
                {/* Each one jumps to its section, on screen and in the PDF. */}
                <a
                  href={`#${anchor(d)}`}
                  className="group -mx-2 flex items-center gap-2 rounded-lg px-2 py-1 text-[13px] transition-colors hover:bg-brand/10 print:mx-0 print:items-start print:gap-3 print:px-0 print:py-0"
                >
                  {s === "done" ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-green-600 dark:text-green-400 print:mt-0.5" aria-hidden />
                  ) : s === "failed" ? (
                    <XCircle className="h-4 w-4 shrink-0 text-red-500" aria-hidden />
                  ) : (
                    <Loader2 className="h-4 w-4 shrink-0 animate-spin text-muted-foreground print:hidden" aria-hidden />
                  )}
                  <span className="min-w-0">
                    <span className="group-hover:text-brand group-hover:underline print:text-[15px] print:font-semibold">
                      {n ? `${n}. ` : ""}
                      {titleOf(d)}
                    </span>
                    {sel.length <= 9 && <span className="hidden text-[13px] leading-relaxed text-muted-foreground print:mt-0.5 print:block">{def(d).promise}</span>}
                  </span>
                </a>
              </li>
            )
          })}
        </ol>
        {!allDone && (
          <p className="mt-4 text-xs text-muted-foreground print:hidden">
            {shared
              ? "This report is still being prepared. Each section appears here as it finishes, usually within a few minutes; this page updates by itself."
              : "The sections fill in as each tool finishes, usually within 2 to 8 minutes. You can leave this page: the report is saved, and reopening it from the history carries on."}
          </p>
        )}
      </header>

      {sel.map((d) => (
        <Section
          key={d}
          id={anchor(d)}
          n={numberOf(d)}
          title={titleOf(d)}
          promise={def(d).promise}
          included={!off.includes(d)}
          onToggle={onToggle ? () => onToggle(d) : undefined}
          action={d === "aiPost" && postActions && posts.length > 0 && runOf(d)?.state === "done" ? <DownloadAll posts={posts} client={business} /> : undefined}
        >
          {/* Keyed by the run's state, so trying again starts the section afresh. */}
          <SectionBoundary key={`${d}:${runOf(d)?.state ?? "new"}`} onRetry={onRetry ? () => onRetry(d) : undefined}>
            {runOf(d)?.state === "done" && <ScoreNote found={auditScores(d, runOf(d)!.data)} scores={scores} onScore={onScore} />}
            {content(d)}
          </SectionBoundary>
        </Section>
      ))}
    </>
  )
}
