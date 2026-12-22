"use client"

import { useEffect, useMemo, useState, type ReactNode } from "react"
import { APIProvider, AdvancedMarker, Map, useMap } from "@vis.gl/react-google-maps"
import { ExternalLink, MapPin, Navigation, Send } from "lucide-react"
import { mapsResults, type CategoryKey, type GbpAuditResponse } from "@/lib/gbp-audit"
import type { AeoReport } from "@/lib/aeo"
import type { GbpPost } from "@/lib/report-builder"
import { GridPanel, HeadToHead, MapsResults, ProfilePlan, ReportHero, RivalGrids, SharedReportContext } from "@/components/gbp-audit/report"
import { SEVERITY_META, WebsiteScreenshot } from "@/components/page-audit/audit-ui"
import { FixList, Overview } from "@/components/aeo/report"
import { StatCard } from "@/components/dashboard/stat-card"
import { PostCard, type PostActions } from "@/components/report-builder/post-card"
import { SafeMap } from "@/components/maps-tracker/safe-map"
import { Pitch, listOf } from "@/components/report-builder/tool-sections"
import { EditButton, Editable, InlineEditProvider, without, type Save } from "@/components/gbp-audit/inline-edit"

// The client report's sections, one per deliverable. Each takes the finished
// run it reads (a Maps audit, a site audit, an AEO audit) and says, in the
// client's terms, what was found and what the team will do about it.

/** One deliverable. With `onToggle` it has a tick box: a section ticked off stays on screen, folded, and is left out of the print. */
export function Section({
  id,
  n,
  title,
  promise,
  children,
  included = true,
  onToggle,
  action,
}: {
  /** Where the cover's link for it lands. */
  id?: string
  n: number | null
  title: string
  promise: string
  children: ReactNode
  included?: boolean
  onToggle?: () => void
  /** The team's: a button in the header, while the section is in the report. */
  action?: ReactNode
}) {
  return (
    <section id={id} className={`scroll-mt-6 space-y-4 print:break-before-page ${included ? "" : "print:hidden"}`}>
      <div className={`flex items-start gap-3 border-b border-border pb-3 ${action ? "max-sm:flex-wrap" : ""}`}>
        <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-full text-[13px] font-semibold ${included ? "bg-brand text-white" : "bg-muted text-muted-foreground"}`}>{n ?? "–"}</span>
        <div className={`min-w-0 flex-1 ${action ? "max-sm:min-w-[70%]" : ""}`}>
          <h2 className={`text-[18px] font-semibold tracking-tight ${included ? "" : "text-muted-foreground"}`}>{title}</h2>
          <p className="mt-0.5 text-[13px] leading-relaxed text-muted-foreground">{promise}</p>
        </div>
        {included && action}
        {onToggle && (
          <label
            className={`flex shrink-0 cursor-pointer select-none items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors print:hidden ${included ? "border-brand/40 bg-brand/5 text-brand" : "border-border text-muted-foreground hover:bg-muted"}`}
          >
            <input type="checkbox" checked={included} onChange={onToggle} className="h-4 w-4 cursor-pointer accent-brand" />
            {included ? "In the report" : "Left out"}
          </label>
        )}
      </div>
      {included ? children : <p className="text-[13px] text-muted-foreground">Left out of the report and its PDF. Tick it to put it back.</p>}
    </section>
  )
}

const card = "rounded-[10px] border border-border bg-card shadow-sm print:shadow-none"

// ── 1. Citations: shared with the Maps audit report ─────────────────────────

export { CitationsSection } from "@/components/gbp-audit/report"

// ── 2. Maps audit action plan ────────────────────────────────────────────────

/** "Website loading speed" -> "website loading speed", leaving "FAQ page" and "LocalBusiness schema" alone: for a label inside a sentence. */
const inSentence = (s: string) => (/^[A-Z][a-z]*(?![A-Za-z])/.test(s) ? s[0].toLowerCase() + s.slice(1) : s)

export function GbpPlanSection({ data }: { data: GbpAuditResponse }) {
  const report = data.report!
  const found = (cat: CategoryKey) => report.findings.filter((f) => f.category === cat).map((f) => inSentence(f.label))
  const site = found("website")
  const words = found("keywords")
  const keyword = data.facts?.keyword
  const copy: Partial<Record<CategoryKey, ReactNode>> = {
    citations: (
      <>
        <p>We have identified these high-quality, relevant local citation websites for your business. Our team can help you build local citations on all of these platforms.</p>
        <p>We can also identify and create citations on many other relevant directories and platforms based on your business category and location.</p>
      </>
    ),
    reviews: (
      <>
        <p>
          Our team can help you analyze your existing Google Business Profile reviews, understand customer feedback, and create professional, personalized and reputation-building responses
          to each review.
        </p>
        <p>We will also naturally incorporate relevant business keywords where appropriate, to help strengthen your local SEO presence.</p>
      </>
    ),
    engagement: (
      <p>
        We can help you increase your profile&apos;s engagement and activity by adding relevant GMB posts on a daily basis, written around your keywords. Regular posts keep your profile
        active and in front of the customers searching for you on Google.
      </p>
    ),
    website: site.length > 0 && (
      <>
        <p>
          We have found {site.length === 1 ? "this issue" : `these ${site.length} issues`} on your website: {listOf(site)}. Your website is one of the signals Google reads when it ranks your
          profile on Maps, so {site.length === 1 ? "it holds" : "they hold"} back both your website and your Google Business Profile.
        </p>
        <p>We can help you completely optimize your website and rank it for your top keywords.</p>
      </>
    ),
    keywords: words.length > 0 && (
      <>
        <p>
          Google Business Profile has no keyword field: Google matches your business to searches from the words in your business name, categories, description and services, and on your
          website. We found {words.length === 1 ? "a gap" : `${words.length} gaps`} there: {listOf(words)}.
        </p>
        <p>
          Our team will work {keyword ? <b>{keyword}</b> : "your target keywords"}
          {keyword ? " and your other target keywords" : ""} naturally into your profile and website, so Google connects your business to the searches your customers make.
        </p>
      </>
    ),
    profile: <p>Our team can complete and correct every part of your profile listed above, so Google and your customers see the full, accurate picture of your business.</p>,
    content: <p>We can add fresh, relevant photos to your profile regularly, so it looks active and trustworthy to customers and to Google.</p>,
    visibility: <p>We will work on your profile&apos;s relevance and prominence, so it shows in the Map Pack for more of the searches around your business.</p>,
  }
  const notes = Object.fromEntries(Object.entries(copy).flatMap(([k, v]) => (v ? [[k, <Pitch k={`gbp.${k}`}>{v}</Pitch>]] : [])))
  return (
    <div className="space-y-5">
      <ReportHero data={data} />
      <Pitch k="gbp.health">
        <p>
          This is the current health status of your Google Business Profile. Please review the issues listed below to understand what is affecting your profile&apos;s overall health and
          performance.
        </p>
      </Pitch>
      {/* Where the profile ranks around the business: the audit's own local grid, as in the Maps audit tool. */}
      {data.facts?.grid && data.facts.grid.points.length > 0 && <GridPanel facts={data.facts} grid={data.facts.grid} forClient className="print:break-inside-avoid" />}
      <MapsCompetitors data={data} />
      <ProfilePlan report={report} notes={notes} />
    </div>
  )
}

/**
 * How the top competitors rank against the business, as in the Maps audit's Rankings: each one's
 * grid, the three side by side, and every result. Their grids came with the audit (runs.ts), so
 * nothing here asks Maps Tracker, and the tool's links stay out.
 */
function MapsCompetitors({ data }: { data: GbpAuditResponse }) {
  const facts = data.facts
  if (!facts || mapsResults(facts).every((r) => r.isTarget)) return null
  const keyword = facts.grid?.keyword ?? facts.visibility?.keyword
  return (
    <SharedReportContext.Provider value={{ leaderboard: data.leaderboard ?? null }}>
      <RivalGrids facts={facts} />
      <HeadToHead facts={facts} />
      <MapsResults facts={facts} />
      <Pitch k="gbp.competitors">
        <p>
          These are the businesses you compete with on Google Maps{keyword ? <> for <b>{keyword}</b></> : null}, and where each of them ranks. The work below is how we move your profile
          above them, across your whole area.
        </p>
      </Pitch>
    </SharedReportContext.Provider>
  )
}

// ── 3. AI Google Posts ───────────────────────────────────────────────────────

/** `postSave`: the team editing, the save for the posts' words (the report's "posts" edits). */
export function AiPostSection({ data, posts, actions, postSave = null }: { data: GbpAuditResponse; posts: GbpPost[]; actions?: PostActions; postSave?: Save | null }) {
  const b = data.facts!.business
  return (
    <div className="space-y-5">
      <Pitch k="aiPost">
        <p>
          We have created {posts.length === 1 ? "a sample post" : "three sample posts"} for your Google Business Profile. We will create and publish posts like{" "}
          {posts.length === 1 ? "this" : "these"} on a <b>daily basis</b>: offers, recent jobs, news and tips, each with your logo, a photo and a button.
        </p>
      </Pitch>
      {posts.length ? (
        <InlineEditProvider value={postSave}>
          <div className={`grid gap-4 ${posts.length === 1 ? "max-w-md" : "md:grid-cols-2 xl:grid-cols-3 print:grid-cols-3 print:gap-2.5"}`}>
            {posts.map((post, i) => (
              <PostCard key={post.id ?? i} post={post} index={i} business={b} actions={actions} />
            ))}
          </div>
        </InlineEditProvider>
      ) : (
        <div className={`${card} flex flex-wrap items-center justify-between gap-3 p-4 text-[13px] text-muted-foreground`}>
          {!actions ? "The sample posts aren't ready yet." : actions.busy ? "Writing the posts…" : "The posts couldn't be written just now."}
          {actions && !actions.busy && (
            <button type="button" onClick={actions.reload} className="font-medium text-brand hover:underline print:hidden">
              Try again
            </button>
          )}
        </div>
      )}
      <div className={`${card} flex items-start gap-3 p-4 text-[13px] leading-relaxed print:break-inside-avoid`}>
        <Send className="mt-0.5 h-4 w-4 shrink-0 text-brand" aria-hidden />
        <p>Regular posts show Google and searchers the business is active, and give people a reason to call today.</p>
      </div>
    </div>
  )
}

// ── 4. Driving directions map ────────────────────────────────────────────────

const MAPS_KEY = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY
const MAP_ID = process.env.NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID || "DEMO_MAP_ID"

const directionsUrl = (from: string, to: string) =>
  `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(from)}&destination=${encodeURIComponent(to)}&travelmode=driving`

/** Straight route lines from each competitor to the business, and the view fitted to them all. */
function RouteLines({ to, from }: { to: google.maps.LatLngLiteral; from: google.maps.LatLngLiteral[] }) {
  const map = useMap()
  useEffect(() => {
    if (!map) return
    const lines = from.map(
      (f) =>
        new google.maps.Polyline({
          map,
          path: [f, to],
          strokeColor: "#2d5bff",
          strokeOpacity: 0,
          icons: [{ icon: { path: "M 0,-1 0,1", strokeOpacity: 0.9, scale: 3 }, offset: "0", repeat: "14px" }],
        }),
    )
    const bounds = new google.maps.LatLngBounds(to)
    from.forEach((f) => bounds.extend(f))
    const fit = () => void (from.length && map.fitBounds(bounds, 60))
    // Now, and whenever the map's size changes.
    const watch = new ResizeObserver(fit)
    watch.observe(map.getDiv())
    return () => {
      watch.disconnect()
      lines.forEach((l) => l.setMap(null))
    }
  }, [map, to, from])
  return null
}

export function DirectionsSection({ data }: { data: GbpAuditResponse }) {
  const facts = data.facts!
  const b = facts.business
  const destination = b.address ?? b.name
  const rivals = useMemo(() => {
    const results = facts.visibility?.results ?? []
    // Where each one is read from in the audit, for the team's edits.
    const from = facts.competitorProfiles?.length
      ? facts.competitorProfiles.map((r, i) => ({ r, at: ["competitorProfiles", i] }))
      : results.filter((r) => !r.isTarget).slice(0, 3).map((r) => ({ r, at: ["visibility", "results", results.indexOf(r)] }))
    return from.map(({ r, at }) => ({
      at,
      saved: "address" in r ? (r.address ?? null) : null,
      title: r.title,
      address: ("address" in r ? r.address : null) ?? r.title,
      pos: "lat" in r && r.lat != null && r.lng != null ? { lat: r.lat, lng: r.lng } : null,
    }))
  }, [facts])
  const here = b.latitude != null && b.longitude != null ? { lat: b.latitude, lng: b.longitude } : null
  const pins = rivals.flatMap((r) => (r.pos ? [r.pos] : []))
  return (
    <div className="space-y-4">
      {here && MAPS_KEY ? (
        <div className={`${card} h-[380px] overflow-hidden`}>
          <SafeMap fallback={<p className="grid h-full place-items-center bg-muted/40 px-6 text-center text-[13px] text-muted-foreground">Google Maps didn&apos;t load, so the map isn&apos;t shown. The routes are listed below.</p>}>
          <APIProvider apiKey={MAPS_KEY}>
            <Map mapId={MAP_ID} defaultCenter={here} defaultZoom={13} gestureHandling="cooperative" disableDefaultUI>
              <AdvancedMarker position={here} title={b.name}>
                <span className="flex items-center gap-1 rounded-full bg-brand px-2.5 py-1 font-sans text-xs font-semibold text-white shadow">
                  <MapPin className="h-3.5 w-3.5" aria-hidden /> {b.name}
                </span>
              </AdvancedMarker>
              {rivals.map((r, i) =>
                r.pos ? (
                  <AdvancedMarker key={i} position={r.pos} title={r.title}>
                    <span className="rounded-full bg-red-500 px-2 py-0.5 font-sans text-[11px] font-semibold text-white shadow">{r.title}</span>
                  </AdvancedMarker>
                ) : null,
              )}
              <RouteLines to={here} from={pins} />
            </Map>
          </APIProvider>
          </SafeMap>
        </div>
      ) : (
        <div className={`${card} p-4 text-[13px] text-muted-foreground`}>The map needs the business&apos;s pin and a Google Maps key; the routes are listed below.</div>
      )}
      <div className={`${card} divide-y divide-border`}>
        {rivals.map((r, i) => (
          <div key={i} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-[13px]">
            <span className="flex min-w-0 items-center gap-2">
              <Navigation className="h-4 w-4 shrink-0 text-brand" aria-hidden />
              <span className="min-w-0">
                From{" "}
                <b className="font-medium">
                  <Editable path={[...r.at, "title"]} value={r.title} required>
                    {r.title}
                  </Editable>
                </b>{" "}
                to <b className="font-medium">{b.name}</b>
                <span className="block truncate text-xs text-muted-foreground">
                  <Editable path={[...r.at, "address"]} value={r.saved}>
                    {r.address}
                  </Editable>
                </span>
              </span>
            </span>
            <a href={directionsUrl(r.address, destination)} target="_blank" rel="noopener noreferrer" className="inline-flex shrink-0 items-center gap-1 font-medium text-brand hover:underline">
              Driving directions <ExternalLink className="h-3 w-3" aria-hidden />
            </a>
          </div>
        ))}
        {rivals.length === 0 && <p className="px-4 py-3 text-[13px] text-muted-foreground">No competitors were found around the business.</p>}
      </div>
      <Pitch k="directions">
        <p>
          We will implement a safe competitor-outranking strategy for your business. This strategy focuses on strengthening your business&apos;s online presence by highlighting your unique
          services, customer satisfaction and competitive advantages.
        </p>
        <p>
          We will work on improving your business&apos;s relevance, prominence and visibility, so that Google recognizes your business as a strong alternative to your competitors, helping you
          compete for better local search rankings.
        </p>
      </Pitch>
    </div>
  )
}

// ── 5. Website audit ─────────────────────────────────────────────────────────

export type SiteReport = { id: string; url: string; overallScore: number; totals?: { pages: number; issues: number }; screenshots?: { desktop?: string | null; mobile?: string | null } | null }
export type IssueGroup = { type: string; title: string; description: string; category: string; severity: string; affectedPages: number }

const SEVERITIES = ["CRITICAL", "HIGH", "MEDIUM", "LOW"] as const
type Severity = (typeof SEVERITIES)[number]
/** The audit's severity on the report's four levels: "WARNING" reads as medium, anything unknown as low. */
const severityOf = (s: string): Severity => {
  const u = s.toUpperCase()
  return u === "WARNING" ? "MEDIUM" : ((SEVERITIES as readonly string[]).includes(u) ? (u as Severity) : "LOW")
}
/** The issues shown in full; the rest are listed by name. */
const LISTED = 15

/** `capture` false on a shared link: the screenshots are whatever the audit stored, never a new capture. */
export function SiteAuditSection({ report, groups, capture = true }: { report: SiteReport; groups: IssueGroup[]; capture?: boolean }) {
  const score = Math.round(report.overallScore)
  /** Paths into the run's data ({ report, groups }), for the team's edits; an issue by its place in `groups`. */
  const at = (g: IssueGroup, k: keyof IssueGroup) => ["groups", groups.indexOf(g), k]
  const severities = { options: SEVERITIES }
  const count = (s: Severity) => groups.filter((g) => severityOf(g.severity) === s).length
  const critical = count("CRITICAL")
  const high = count("HIGH")
  const urgent = [critical && `${critical} critical`, high && `${high} high priority`].filter(Boolean).join(" and ")
  // Most severe first; the audit's own order within each level.
  const sorted = [...groups].sort((a, z) => SEVERITY_META[severityOf(a.severity)].order - SEVERITY_META[severityOf(z.severity)].order)
  const listed = sorted.slice(0, LISTED)
  const more = sorted.slice(LISTED)
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3 print:grid-cols-3">
        <StatCard
          compact
          label="Website score"
          hint="FreeSERP's site audit score, out of 100."
          value={
            <Editable path={["report", "overallScore"]} value={score} kind="number" required>
              {score}/100
            </Editable>
          }
          caption={report.url}
          tone="text-foreground"
        />
        <StatCard
          compact
          label="Pages crawled"
          hint="Pages the audit read."
          value={
            <Editable path={["report", "totals", "pages"]} value={report.totals?.pages} kind="number">
              {report.totals?.pages ?? "—"}
            </Editable>
          }
          caption="by FreeSERP's crawler"
          tone="text-foreground"
        />
        <StatCard
          compact
          label="Issues to fix"
          hint="Distinct problems, each affecting one or more pages."
          value={groups.length}
          caption={urgent || "none urgent"}
          tone={urgent ? "text-red-500" : "text-foreground"}
        />
      </div>
      {/* The site as a visitor sees it, on a desktop and on a phone, in the screens' own proportions. */}
      <div className={`${card} bg-gradient-to-b from-muted/50 to-card px-6 pb-9 pt-6 print:break-inside-avoid print:bg-none`}>
        <div className="mx-auto w-full max-w-[860px]">
          <WebsiteScreenshot url={report.url} auditReportId={report.id} initial={report.screenshots} capture={capture} frameClassName="aspect-[16/10]" />
        </div>
      </div>
      <Pitch k="siteAudit">
        <p>
          Here is your complete website audit report: <b>{groups.length} {groups.length === 1 ? "issue" : "issues"}</b>
          {urgent ? `, ${urgent}` : ""}. We can solve each of the issues listed below, the most urgent first, and re-run the audit to show the improvement.
        </p>
      </Pitch>

      <EditButton
        path={["groups"]}
        next={() => [...groups, { type: `added-${Date.now()}`, title: "New issue", description: "What's wrong, and why it matters.", category: "added", severity: "MEDIUM", affectedPages: 1 }]}
        label="Add an issue"
      />
      {groups.length > 0 && (
        <div className={`${card} overflow-hidden`}>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3 print:break-inside-avoid print:break-after-avoid">
            <h3 className="text-[15px] font-semibold tracking-tight">Issues found on your website</h3>
            <div className="flex flex-wrap gap-1.5">
              {SEVERITIES.filter((s) => count(s) > 0).map((s) => (
                <span key={s} className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ${SEVERITY_META[s].color}`}>
                  <span className={`h-1.5 w-1.5 rounded-full ${SEVERITY_META[s].dot}`} aria-hidden />
                  {count(s)} {SEVERITY_META[s].label}
                </span>
              ))}
            </div>
          </div>
          <div className="divide-y divide-border">
            {listed.map((g) => {
              const s = SEVERITY_META[severityOf(g.severity)]
              return (
                <div key={g.type} className="flex items-start gap-4 px-4 py-3 print:break-inside-avoid print:py-2">
                  <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${s.dot}`} aria-hidden />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <b className="text-[13px] font-medium">
                        <Editable path={at(g, "title")} value={g.title} required>
                          {g.title}
                        </Editable>
                      </b>
                      <span className={`whitespace-nowrap rounded px-1.5 py-px text-[11px] font-medium ${s.color}`}>
                        <Editable path={at(g, "severity")} value={severityOf(g.severity)} kind={severities}>
                          {s.label}
                        </Editable>
                      </span>
                      <EditButton remove path={["groups"]} next={() => without(groups, groups.indexOf(g))} label="Remove this issue" />
                    </div>
                    <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                      <Editable path={at(g, "description")} value={g.description} kind="long">
                        {g.description}
                      </Editable>
                    </p>
                  </div>
                  <div className="w-20 shrink-0 text-right">
                    <div className="text-[15px] font-semibold tabular-nums">
                      <Editable path={at(g, "affectedPages")} value={g.affectedPages} kind="number" required placeholder="All">
                        {g.affectedPages || "All"}
                      </Editable>
                    </div>
                    <div className="text-[11px] text-muted-foreground">{!g.affectedPages ? "site-wide" : g.affectedPages === 1 ? "page" : "pages"}</div>
                  </div>
                </div>
              )
            })}
          </div>
          {more.length > 0 && (
            <div className="border-t border-border bg-muted/40 px-4 py-3 print:break-inside-avoid">
              <div className="mb-2 text-xs font-medium text-muted-foreground">Also found ({more.length})</div>
              <div className="flex flex-wrap gap-1.5">
                {more.map((g) => (
                  <span key={g.type} className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-1 text-xs">
                    <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${SEVERITY_META[severityOf(g.severity)].dot}`} aria-hidden />
                    <Editable path={at(g, "title")} value={g.title} required>
                      {g.title}
                    </Editable>
                    <EditButton remove path={["groups"]} next={() => without(groups, groups.indexOf(g))} label="Remove this issue" />
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// ── 6. AEO & GEO audit ───────────────────────────────────────────────────────

export function AeoSection({ report }: { report: AeoReport }) {
  return (
    <div className="space-y-4">
      {report.breakdown && <Overview report={report as AeoReport & { breakdown: NonNullable<AeoReport["breakdown"]> }} />}
      <FixList fixes={report.fixes} origin={report.origin} />
      {report.fixes.length === 0 && <p className="text-[13px] text-muted-foreground">Nothing to fix first: the site is in good shape for AI assistants.</p>}
      <Pitch k="aeo">
        <p>
          This is your AEO and GEO report. We can solve all the issues it lists to improve your AEO and GEO scores, so AI assistants like ChatGPT, Gemini and Perplexity understand your
          business and recommend it.
        </p>
      </Pitch>
    </div>
  )
}

/** Fill-in while a run is still going. */
export function Pending({ what, detail }: { what: string; detail?: string }) {
  const [dots, setDots] = useState("")
  useEffect(() => {
    const t = setInterval(() => setDots((d) => (d.length >= 3 ? "" : `${d}.`)), 500)
    return () => clearInterval(t)
  }, [])
  return (
    <div className={`${card} p-4 text-[13px] text-muted-foreground print:hidden`}>
      {what}
      {dots}
      {detail && <span className="block text-xs">{detail}</span>}
    </div>
  )
}
