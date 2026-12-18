// Google Business Profile audit: the report as GET /api/gbp-audit/:id returns it.
// The audit engine lives in the backend (src/modules/gbp-audit: facts.ts and
// report.ts); these types are copied from it and must change with it.

import { computeMetrics, computeVisibility } from "@/components/maps-tracker/grid"

export type AuditStatus = "QUEUED" | "RUNNING" | "COMPLETED" | "FAILED"
export type AuditStep = "profile" | "reviews" | "rankings" | "details"
export type CheckStatus = "pass" | "warn" | "fail" | "unknown"
export type Priority = "high" | "medium" | "low"
export type CategoryKey = "profile" | "reviews" | "keywords" | "content" | "website" | "engagement" | "visibility" | "citations"
export type Weekday = "monday" | "tuesday" | "wednesday" | "thursday" | "friday" | "saturday" | "sunday"

export type Business = {
  name: string
  description: string | null
  category: string | null
  additionalCategories: string[]
  address: string | null
  city: string | null
  region: string | null
  zip: string | null
  countryCode: string | null
  phone: string | null
  website: string | null
  domain: string | null
  latitude: number | null
  longitude: number | null
  cid: string | null
  placeId: string | null
  featureId: string | null
  mapsUrl: string | null
  isClaimed: boolean | null
  rating: number | null
  reviewCount: number | null
  ratingDistribution: Record<"1" | "2" | "3" | "4" | "5", number> | null
  totalPhotos: number | null
  logo: string | null
  mainImage: string | null
  hours: { day: Weekday; open: string[] }[] | null
  currentStatus: string | null
  attributes: { group: string; items: string[] }[]
  placeTopics: { topic: string; count: number }[]
  priceLevel: string | null
  links: { type: string; title: string | null; url: string }[]
  peopleAlsoSearch: { title: string; cid: string | null; rating: number | null; reviewCount: number | null }[]
  lastUpdated: string | null
  bookOnlineUrl?: string | null
  contactUrl?: string | null
}

export type Review = {
  author: string | null
  rating: number | null
  text: string | null
  publishedAt: string | null
  timeAgo: string | null
  ownerAnswer: string | null
  ownerAnsweredAt: string | null
  localGuide: boolean
  photos: number
}

export type CompetitorRow = {
  rank: number
  title: string
  cid: string | null
  placeId: string | null
  rating: number | null
  reviewCount: number | null
  category: string | null
  domain: string | null
  website: string | null
  address: string | null
  imageUrl: string | null
  isTarget: boolean
}

export type GridPoint = {
  row: number
  col: number
  lat: number
  lng: number
  isCenter: boolean
  status: "SUCCEEDED" | "FAILED"
  rank: number | null
  top: { rank: number; title: string; rating: number | null; reviewCount: number | null; isTarget: boolean }[]
}

export type Grid = {
  keyword: string
  gridSize: number
  radiusMeters: number
  spacingMeters: number
  zoom: number
  depth: number
  centerLat: number
  centerLng: number
  points: GridPoint[]
  metrics: {
    arp: number | null
    atrp: number | null
    solv: number | null
    visibility: number | null
    foundPoints: number
    scoredPoints: number
    top3Points: number
  }
  /** The Google Maps Tracker scan this grid is, when it ran as one. */
  scanId?: string | null
}

export type SourceInfo = { fetchedAt: string; cached: boolean }

export type Post = { publishedAt: string | null; text: string | null; url: string | null; image: string | null; links: { title: string | null; url: string }[] }

export type CompetitorProfile = {
  rank: number
  title: string
  cid: string | null
  category: string | null
  additionalCategories: string[]
  description: string | null
  totalPhotos: number | null
  rating: number | null
  reviewCount: number | null
  reviewDates: string[] | null
  reviewsRequested: number
  address?: string | null
  city?: string | null
  phone?: string | null
  website?: string | null
  /** The attributes its listing sets. Absent on audits from before they were kept. */
  attributes?: string[]
  lat?: number | null
  lng?: number | null
}

export type CommercialRank = { keyword: string; rank: number | null; depth: number; top: string[] }

export type Website = {
  url: string
  finalUrl: string
  status: number | null
  error: string | null
  https: boolean
  httpsRedirect: boolean | null
  ssl: { valid: boolean; daysLeft: number | null } | null
  title: string | null
  metaDescription: string | null
  h1: string | null
  viewport: boolean
  noindex: boolean
  robotsBlocked: boolean
  schemaTypes: string[]
  localBusinessSchema: boolean
  psi: { score: number; lcpMs: number; cls: number } | null
  brokenLinks: { url: string; status: number | null; page: string }[]
  linksChecked: number
  servicePages: { term: string; url: string | null }[]
  locationPages: string[]
  pagesFound: number
}

export type CitationStatus = "listed" | "missing" | "unreachable"
export type Citations = {
  checkedAt: string
  sites: { name: string; url: string; status: CitationStatus; listingUrl: string | null; addUrl: string; categoryUrl: string | null }[]
}

export type Facts = {
  target: { cid: string | null; placeId: string | null; name: string | null; lat: number | null; lng: number | null; input: string }
  business: Business
  reviews: { requested: number; items: Review[] } | null
  visibility: { keyword: string; lat: number; lng: number; depth: number; rank: number | null; results: CompetitorRow[] } | null
  /** Absent on audits from before the grid existed. */
  grid?: Grid | null
  keyword?: string | null
  /** Absent on audits from before the cache existed. */
  sources?: { profile: SourceInfo; reviews: SourceInfo | null; grid: SourceInfo | null; posts?: SourceInfo | null }
  /** The fields below are absent on audits from before they existed; null = couldn't fetch. */
  posts?: { requested: number; items: Post[] } | null
  competitorProfiles?: CompetitorProfile[] | null
  commercialRanks?: CommercialRank[] | null
  website?: Website | null
  citations?: Citations | null
  competitorCitations?: { rank: number; title: string; cid: string | null; citations: Citations }[] | null
  notes: string[]
  costUsd: number
  fetchedAt: string
}

export type Check = {
  id: string
  category: CategoryKey
  label: string
  status: CheckStatus
  value: string
  detail: string
  fix: string | null
  priority: Priority
  weight: number
  /** Google doesn't expose it: for the owner to check. Never scored. */
  manual?: boolean
}

export type CategoryScore = { key: CategoryKey; label: string; score: number | null; passed: number; warned: number; failed: number }
export type PlanPhase = { window: string; title: string; items: string[] }
/**
 * The in-house team's overrides of the worked-out report (backend: ReportEdits
 * in gbp-audit/report.ts), already applied to `report`. `text` is the
 * dashboard's own: any figure it shows, by key (components/gbp-audit/inline-edit Figure).
 */
export type ReportEdits = {
  score?: number
  categories?: Partial<Record<CategoryKey, { label?: string; score?: number }>>
  checks?: Record<string, Partial<Pick<Check, "label" | "status" | "value" | "detail" | "fix" | "priority">>>
  plan?: PlanPhase[]
  text?: Record<string, string>
}

export type Report = {
  score: number | null
  categories: CategoryScore[]
  checks: Check[]
  findings: Check[]
  strengths: Check[]
  plan: PlanPhase[]
  /** Absent on reports built before competitor listings were checked. */
  directories?: DirectoryRow[]
  competitors: {
    rows: CompetitorRow[]
    medianReviews: number | null
    avgRating: number | null
    topCategory: { name: string; count: number } | null
  }
  reviewStats: {
    sampled: number
    replied: number
    responseRate: number | null
    newestAt: string | null
    daysSinceNewest: number | null
    negative: number
    negativeUnanswered: number
    sampleAverage: number | null
    /** Absent on reports built before these existed. */
    last30?: { count: number; atLeast: boolean } | null
    last90?: { count: number; atLeast: boolean } | null
    medianReplyHours?: number | null
    negativeShare?: number | null
    keywordMentions?: { term: string; count: number } | null
  }
}

export type DirectoryRow = {
  name: string
  url: string
  addUrl: string
  categoryUrl: string | null
  you: CitationStatus | null
  yourListing: string | null
  competitors: { rank: number; title: string; listingUrl: string }[]
}

export type PastAudit = { id: string; score: number | null; createdAt: string }

/** The AI's solution to one open task of the AI Optimization Plan (backend: gbp-audit/aiPlan.ts). */
export type AiPlanSolution = {
  priority: Priority
  /** Why, quoting this audit's numbers. */
  why: string
  steps: string[]
  effort: string
  impact: Priority
  impactNote: string
  /** Text to paste into the profile as-is. */
  paste: {
    kind: "description" | "categories" | "attributes" | "services" | "review_reply" | "post" | "reply_template" | "text"
    label: string
    text: string
  }[]
}

/** One task of the plan's fixed checklist. Its status and `found` are the audit's, never the AI's. */
export type AiPlanTask = {
  id: string
  title: string
  what: string
  /** The audit checks that decide it. */
  checks: string[]
  status: CheckStatus | "manual"
  found: string | null
  /** null when done (save a suggestion on a few tasks), or when the AI gave none (the audit's own fix is shown instead). */
  solution: AiPlanSolution | null
}

/**
 * An AI plan task's effort ("15 minutes", "1–2 hours", "30 min a week") in
 * minutes, the upper end of a range; null when it doesn't say.
 * ponytail: reads free text in en/es/fr/de; an effortMinutes field from the backend if it misreads.
 */
export function minutesOf(effort: string | null | undefined): number | null {
  const m = effort?.match(/(\d+(?:[.,]\d+)?)\s*(min|h|hour|hora|heure|stund)/i)
  if (!m) return null
  const n = parseFloat(m[1]!.replace(",", "."))
  return /^min/i.test(m[2]!) ? n : n * 60
}

/** The plan's "Ready to paste" section (backend: AiSuggestions in gbp-audit/aiPlan.ts). A reply's rating and review are the audit's. */
export type AiSuggestions = {
  reviewReplies: { author: string; rating: number | null; review: string | null; reply: string }[]
  description: { text: string; why: string } | null
  keywordStrategy: {
    main: string
    related: string[]
    areas: string[]
    placements: { keyword: string; where: "description" | "services" | "posts" | "website" }[]
  } | null
  attributes: { group: string; name: string; why: string }[]
}

export type AiPlan = {
  version: 2
  generatedAt: string
  locale: string
  model: string
  summary: string
  tasks: AiPlanTask[]
  /** Absent on plans from before it; null when the AI gave nothing usable. */
  suggestions?: AiSuggestions | null
}

export type GbpAuditResponse = {
  audit: {
    id: string
    input: string
    name: string | null
    keyword: string | null
    fromCache: boolean
    status: AuditStatus
    error: string | null
    progress: { step: AuditStep } | null
    score: number | null
    createdAt: string
    seconds: number | null
    /** Set when the owner has shared the report by link (owner's view only). */
    shareToken?: string | null
    /** When the in-house team last edited the data (owner's view only). Null = as Google returned it. */
    editedAt?: string | null
  }
  facts: Facts | null
  report: Report | null
  edits?: ReportEdits | null
  /** The AI Optimization Plan, once the owner has generated one. Absent on the demo. */
  aiPlan?: AiPlan | null
  /** One is being written: poll until this is false. */
  aiPlanPending?: boolean
  previous: PastAudit | null
  others: PastAudit[]
  /** The shared view only: the competitors' grids, which a visitor can't ask Maps Tracker for. */
  leaderboard?: { points: { row: number; col: number }[]; rows: LeaderboardRow[] } | null
}

/** GET /api/gbp-audit list rows. */
export type AuditListItem = {
  id: string
  input: string
  name: string | null
  keyword: string | null
  fromCache: boolean
  status: AuditStatus
  error: string | null
  score: number | null
  createdAt: string
}

export const isRunning = (s: AuditStatus) => s === "QUEUED" || s === "RUNNING"

export const STEPS: { key: AuditStep; label: string; hint: string }[] = [
  { key: "profile", label: "Reading the profile", hint: "Categories, contact details, hours, photos and attributes" },
  { key: "reviews", label: "Reading the newest reviews", hint: "Ratings, recency and owner replies" },
  { key: "rankings", label: "Running the 3×3 rank grid", hint: "The keyword searched from nine points around the business, and who outranks it" },
  { key: "details", label: "Checking the website, posts and competitors", hint: "Website SEO, Google Posts, buying-intent searches, competitors' profiles and local directories" },
]

export const STATUS_LABEL: Record<CheckStatus, string> = {
  pass: "Passed",
  warn: "Needs attention",
  fail: "Failed",
  unknown: "Not verified",
}

export const PRIORITY_LABEL: Record<Priority, string> = { high: "High", medium: "Medium", low: "Low" }

export const DAY_LABEL: Record<Weekday, string> = {
  monday: "Monday",
  tuesday: "Tuesday",
  wednesday: "Wednesday",
  thursday: "Thursday",
  friday: "Friday",
  saturday: "Saturday",
  sunday: "Sunday",
}

export const fmtDay = (iso: string) => new Date(iso).toLocaleDateString("en-US", { day: "numeric", month: "short", year: "numeric" })

/** Up to two initials for a monogram tile. */
export function initials(name: string): string {
  const words = name.replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter(Boolean)
  return ((words[0]?.[0] ?? "?") + (words[1]?.[0] ?? "")).toUpperCase()
}

/** The host of a URL without www., for display. */
export function hostOf(url: string | null): string | null {
  if (!url) return null
  try {
    return new URL(url).hostname.replace(/^www\./, "")
  } catch {
    return url
  }
}

/** Days a fetched profile is reused before Google is asked again (backend GBP_AUDIT_CACHE_DAYS). */
export const CACHE_DAYS = 10

/** The score's verdict, by grade band. */
export function verdict(score: number): string {
  if (score >= 90) return "Excellent"
  if (score >= 80) return "Strong"
  if (score >= 70) return "Good"
  if (score >= 60) return "Fair"
  return "Room to grow"
}

/** Where a grid point sits relative to the business, in words. */
/**
 * A grid point with the business moved to `rank` (null: not in the results),
 * and its list of who ranks there moved with it, as Google's list would: the
 * businesses it now passes go down one, the ones below where it was come up
 * one. The business's own row is kept if it was listed, else made from `business`.
 */
export function withTargetRank(point: GridPoint, rank: number | null, business: { name: string; rating: number | null; reviewCount: number | null }): GridPoint {
  const own = point.top.find((t) => t.isTarget)
  const from = own?.rank ?? point.rank
  const others = point.top
    .filter((t) => !t.isTarget)
    .map((t) => {
      let r = t.rank
      if (from != null && r > from) r -= 1
      if (rank != null && r >= rank) r += 1
      return r === t.rank ? t : { ...t, rank: r }
    })
  const you = rank == null ? [] : [{ ...(own ?? { title: business.name, rating: business.rating, reviewCount: business.reviewCount, isTarget: true }), rank }]
  return { ...point, status: "SUCCEEDED", rank, top: [...others, ...you].sort((a, z) => a.rank - z.rank) }
}

export function pointPlace(row: number, col: number, size: number): string {
  const mid = (size - 1) / 2
  if (row === mid && col === mid) return "At the business"
  const ns = row < mid ? "North" : row > mid ? "South" : ""
  const ew = col < mid ? "west" : col > mid ? "east" : ""
  if (!ns) return ew.charAt(0).toUpperCase() + ew.slice(1)
  return ew ? `${ns}-${ew}` : ns
}

/** "2 days ago" style age of a fetch. */
export function age(iso: string, now = Date.now()): string {
  const days = Math.floor((now - Date.parse(iso)) / 86_400_000)
  if (days <= 0) return "today"
  if (days === 1) return "yesterday"
  return `${days} days ago`
}

// ── You vs your top three (pure: the report draws it) ─────────────────────────

/**
 * The Maps results at the business with row `i` moved to `rank` and the rows in between shifted a place to make
 * room, as Google would list them; the business's own rank follows its row. `i` -1 is the business when it isn't
 * listed; a null rank takes the business out of the results. Throws on a rank that isn't a whole number from 1.
 */
export function withResultRank(vis: NonNullable<Facts["visibility"]>, i: number, rank: number | null, business: Business): NonNullable<Facts["visibility"]> {
  if (rank !== null && !(Number.isInteger(rank) && rank >= 1)) throw new Error("A whole number from 1")
  const b = business
  const row: CompetitorRow = vis.results[i] ?? {
    rank: 0,
    title: b.name,
    cid: b.cid,
    placeId: b.placeId,
    rating: b.rating,
    reviewCount: b.reviewCount,
    category: b.category,
    domain: b.domain,
    website: b.website,
    address: b.address,
    imageUrl: b.logo ?? b.mainImage,
    isTarget: true,
  }
  if (rank === null && !row.isTarget) throw new Error("A whole number from 1")
  const from = vis.results[i]?.rank ?? vis.rank
  const others = vis.results
    .filter((_, j) => j !== i)
    .map((r) => {
      let n = r.rank
      if (from != null && n > from) n -= 1
      if (rank != null && n >= rank) n += 1
      return n === r.rank ? r : { ...r, rank: n }
    })
  const results = [...others, ...(rank === null ? [] : [{ ...row, rank }])].sort((a, z) => a.rank - z.rank)
  const own = results.find((r) => r.isTarget)
  return { ...vis, results, rank: own ? own.rank : row.isTarget ? null : vis.rank }
}

type Visibility = NonNullable<Facts["visibility"]>
type Listed = { rank: number }

/**
 * Rank `r` once the business moved from `from` to `to` (null: not listed), as Google's list would have it:
 * the ones it passed go down a place, the ones below where it was come up one. Past `depth`, out of the list.
 */
export function shiftedRank(r: number | null, from: number | null, to: number | null, depth = 20): number | null {
  if (r === null || from === to) return r
  let n = r
  if (from !== null && n > from) n -= 1
  if (to !== null && n >= to) n += 1
  return n > depth ? null : n
}

/** `list` with row `i` moved to `rank` (null: taken out), the others shifted a place to make room or close the gap. */
function reranked<T extends Listed>(list: T[], i: number, rank: number | null): T[] {
  const from = list[i]?.rank ?? null
  const others = list.filter((_, j) => j !== i).map((r) => {
    const n = shiftedRank(r.rank, from, rank, Infinity)!
    return n === r.rank ? r : { ...r, rank: n }
  })
  return [...others, ...(rank === null || !list[i] ? [] : [{ ...list[i], rank }])].sort((a, z) => a.rank - z.rank)
}

/** The Maps results at the business without row `i`: the ones below it come up a place, the business's own rank with them. */
export function withoutResult(vis: Visibility, i: number): Visibility {
  const results = reranked(vis.results, i, null)
  const own = results.find((r) => r.isTarget)
  return { ...vis, results, rank: own ? own.rank : vis.results[i]?.isTarget ? null : vis.rank }
}

/** A grid point with row `i` of its list moved to `rank` (null: taken out), the others shifted; the business's rank follows its own row. */
export function withPointRowRank(point: GridPoint, i: number, rank: number | null): GridPoint {
  const top = reranked(point.top, i, rank)
  const own = top.find((t) => t.isTarget)
  return { ...point, status: "SUCCEEDED", top, rank: own ? own.rank : point.top[i]?.isTarget ? null : point.rank }
}

/**
 * The grid with its centre point (the business's own pin) as the Maps results there list them: they are one
 * search, so the pin's rank and its list (the top three competitors, and the business wherever it ranks) are
 * read from the results.
 */
export function withCenterFromResults(grid: Grid, vis: Visibility, business: Pick<Business, "name" | "rating" | "reviewCount">): Grid {
  const listed = mapsResults({ visibility: vis } as Facts)
  const rows =
    vis.rank !== null && !listed.some((r) => r.isTarget)
      ? [...listed, { rank: vis.rank, title: business.name, rating: business.rating, reviewCount: business.reviewCount, isTarget: true }].sort((a, z) => a.rank - z.rank)
      : listed
  let others = 0
  const top = rows.filter((r) => r.isTarget || others++ < 3).map((r) => ({ rank: r.rank, title: r.title, rating: r.rating, reviewCount: r.reviewCount, isTarget: r.isTarget }))
  return { ...grid, points: grid.points.map((p) => (p.isCenter ? { ...p, status: "SUCCEEDED" as const, rank: vis.rank, top } : p)) }
}

/**
 * What an edit of the grid or of the Maps results saves, with the other kept in step: the results are the
 * centre point's search. The business moved at its pin moves in the results; any change to the results is
 * read back into the pin.
 */
export function withPinInStep(facts: Facts, section: "grid" | "visibility", next: Grid | Visibility): Partial<Pick<Facts, "grid" | "visibility">> {
  const b = facts.business
  if (section === "visibility") {
    // The business's rank is its own row's (a row marked or unmarked as the business moves it).
    const sent = next as Visibility
    const own = sent.results.find((r) => r.isTarget)
    const vis = { ...sent, rank: own ? own.rank : sent.results.some((r) => r.rank === sent.rank) ? null : sent.rank }
    return facts.grid ? { visibility: vis, grid: withCenterFromResults(facts.grid, vis, b) } : { visibility: vis }
  }
  const grid = next as Grid
  const vis = facts.visibility
  const before = facts.grid?.points.find((p) => p.isCenter)
  const after = grid.points.find((p) => p.isCenter)
  if (!vis || !after || after.status !== "SUCCEEDED" || after.rank === before?.rank) return { grid }
  const moved = withResultRank(vis, vis.results.findIndex((r) => r.isTarget), after.rank, b)
  return { visibility: moved, grid: withCenterFromResults(grid, moved, b) }
}

/** The organic Maps results at the business's own location, the business itself included, best first. */
export function mapsResults(facts: Facts): CompetitorRow[] {
  return (facts.visibility?.results ?? []).filter((r, i, all) => all.findIndex((x) => x.rank === r.rank) === i).slice(0, 20)
}

export type Contender = {
  name: string
  you: boolean
  photo: string | null
  rank: number | null
  /** Grid points where they're in the top 3, of `scored`. Null when there's no grid. */
  top3: number | null
  rating: number | null
  reviews: number | null
  category: string | null
  website: string | null
}

/**
 * The business against the three that outrank (or trail) it at its own pin,
 * from data the audit already holds: the Maps results at the business, and the
 * grid points' top lists for how far each one's reach goes.
 */
export function contenders(facts: Facts): { you: Contender; rivals: Contender[]; scored: number | null } {
  const b = facts.business
  const vis = facts.visibility
  const grid = facts.grid
  const scored = grid ? grid.metrics.scoredPoints : null
  const top3Points = (title: string) =>
    grid ? grid.points.filter((p) => p.status === "SUCCEEDED" && p.top.some((t) => !t.isTarget && t.title === title && t.rank <= 3)).length : null
  const rivals = mapsResults(facts)
    .filter((r) => !r.isTarget)
    .slice(0, 3)
    .map<Contender>((r) => ({
      name: r.title,
      you: false,
      photo: r.imageUrl,
      rank: r.rank,
      top3: top3Points(r.title),
      rating: r.rating,
      reviews: r.reviewCount,
      category: r.category,
      website: r.website,
    }))
  const you: Contender = {
    name: b.name,
    you: true,
    photo: b.logo ?? b.mainImage,
    rank: vis?.rank ?? null,
    top3: grid ? grid.metrics.top3Points : null,
    rating: b.rating,
    reviews: b.reviewCount,
    category: b.category,
    website: b.website,
  }
  return { you, rivals, scored }
}

/** Plain-words takeaways: where the nearest rivals are ahead, biggest gap first. */
export function gaps(you: Contender, rivals: Contender[], scored: number | null): string[] {
  const out: string[] = []
  const mostReviews = [...rivals].sort((a, z) => (z.reviews ?? 0) - (a.reviews ?? 0))[0]
  if (mostReviews?.reviews && you.reviews !== null && mostReviews.reviews > you.reviews) {
    const x = you.reviews > 0 ? mostReviews.reviews / you.reviews : null
    out.push(
      x && x >= 1.5
        ? `${mostReviews.name} has ${x.toFixed(1)}× your reviews (${mostReviews.reviews.toLocaleString()} vs ${you.reviews.toLocaleString()}).`
        : `${mostReviews.name} has more reviews (${mostReviews.reviews.toLocaleString()} vs ${you.reviews.toLocaleString()}).`,
    )
  }
  const bestRated = [...rivals].sort((a, z) => (z.rating ?? 0) - (a.rating ?? 0))[0]
  if (bestRated?.rating && you.rating !== null && bestRated.rating > you.rating) {
    out.push(`${bestRated.name} is rated higher (${bestRated.rating.toFixed(1)}★ vs your ${you.rating.toFixed(1)}★).`)
  }
  const widest = [...rivals].sort((a, z) => (z.top3 ?? 0) - (a.top3 ?? 0))[0]
  if (scored && widest?.top3 != null && you.top3 != null && widest.top3 > you.top3) {
    out.push(`${widest.name} is in the top 3 at ${widest.top3} of ${scored} grid points; you are at ${you.top3}.`)
  }
  if (out.length === 0 && rivals.length) out.push("You match or beat your nearest three competitors on rank, rating, reviews and reach. Keep the reviews coming.")
  return out
}

/** The best value in a row, so it can be marked. `low` means smaller is better (rank). */
export function bestOf(values: (number | null)[], low = false): number | null {
  const known = values.filter((v): v is number => v !== null)
  if (known.length < 2) return null
  return low ? Math.min(...known) : Math.max(...known)
}

// ── Competitors' grids (pure: the report draws them) ─────────────────────────

/** One business's row in the Maps Tracker competitor leaderboard: who it is, and its rank by point index. */
export type LeaderboardRow = {
  name: string
  cid: string | null
  placeId: string | null
  isTarget: boolean
  visibility: number | null
  arp: number | null
  ranks: Record<number, number>
}

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

/** A competitor from the Maps results, found in the leaderboard by Google id first, then by name. */
export function findLeaderboardRow<T extends LeaderboardRow>(rows: T[], rival: Pick<CompetitorRow, "cid" | "placeId" | "title">): T | null {
  return (
    (rival.cid && rows.find((r) => !r.isTarget && r.cid === rival.cid)) ||
    (rival.placeId && rows.find((r) => !r.isTarget && r.placeId === rival.placeId)) ||
    rows.find((r) => !r.isTarget && sameName(r.name, rival.title)) ||
    null
  )
}

/**
 * A competitor's own 3×3: the audit's grid with each point re-ranked for that
 * competitor, from the leaderboard's sparse point-index → rank map. A point the
 * leaderboard doesn't score failed, and stays out of the counts; a scored point
 * with no rank is a real "not in the top 20".
 */
/**
 * A competitor's grid kept in step with the business's: at the business's pin, its rank in the Maps results
 * there (one search); where the business's grid lists it, that rank; elsewhere the scan's rank, moved a place
 * if the business has since moved past it. Its numbers are worked out again once any rank moved.
 */
export function rivalGridInStep(grid: Grid, leaderboard: { points: { row: number; col: number }[]; rows: LeaderboardRow[] }, row: LeaderboardRow, rival: Pick<CompetitorRow, "rank" | "title">): Grid {
  const base = rivalGrid(grid, leaderboard.points, row)
  const scanned = leaderboard.rows.find((r) => r.isTarget)
  const indexOf = new Map(leaderboard.points.map((p, i) => [`${p.row}:${p.col}`, i]))
  let moved = false
  const points = base.points.map((p, n) => {
    const own = grid.points[n]
    if (p.status !== "SUCCEEDED" || !own) return p
    const listed = own.top.find((t) => !t.isTarget && sameName(t.title, rival.title))
    const i = indexOf.get(`${p.row}:${p.col}`)
    const from = scanned && i !== undefined ? (scanned.ranks[i] ?? null) : own.rank
    const rank = own.isCenter ? rival.rank : listed ? listed.rank : shiftedRank(p.rank, from, own.rank, grid.depth)
    if (rank === p.rank) return p
    moved = true
    return { ...p, rank }
  })
  return moved ? { ...base, points, metrics: gridMetrics(points) } : base
}

/** A grid's headline numbers from its points, as the backend works them out (gridScan.gridMetrics). Failed points are left out. */
export function gridMetrics(points: GridPoint[]): Grid["metrics"] {
  const scored = points.filter((p) => p.status === "SUCCEEDED")
  const m = computeMetrics(scored.map((p) => ({ rank: p.rank })))
  return { arp: m.arp, atrp: m.atrp, solv: m.solv, visibility: computeVisibility(m.atrp), foundPoints: m.foundPoints, scoredPoints: m.scoredPoints, top3Points: scored.filter((p) => p.rank !== null && p.rank <= 3).length }
}

/**
 * A position `n` places better (n > 0) or worse (n < 0). Not ranked counts as just past `depth`, so a big enough
 * improvement brings it in; past `depth` it is not ranked; #1 is as high as it goes.
 */
export function shiftPos(p: number | null, n: number, depth: number): number | null {
  const at = (p ?? depth + 1) - n
  return at > depth ? null : Math.max(1, at)
}

/**
 * The audit with every one of the business's rankings `n` places better or worse: at each grid point (the
 * businesses there making room), in the Maps results at its pin (kept in step with the pin) and in the
 * buying-intent searches. The grid's numbers follow; the competitors' grids follow from these.
 */
export function withRanksShifted(facts: Facts, n: number): Facts {
  if (!n) return facts
  const b = facts.business
  let out: Facts = { ...facts, commercialRanks: facts.commercialRanks?.map((c) => ({ ...c, rank: shiftPos(c.rank, n, c.depth) })) ?? facts.commercialRanks }
  if (facts.grid) {
    const depth = facts.grid.depth
    const points = facts.grid.points.map((p) => (p.status === "SUCCEEDED" ? withTargetRank(p, shiftPos(p.rank, n, depth), b) : p))
    out = { ...out, ...withPinInStep(facts, "grid", { ...facts.grid, points, metrics: gridMetrics(points) }) }
  }
  // Not moved with the pin (no grid, or its centre's search didn't run): moved by itself.
  const vis = facts.visibility
  if (vis && out.visibility === vis) out = { ...out, visibility: withResultRank(vis, vis.results.findIndex((r) => r.isTarget), shiftPos(vis.rank, n, vis.depth), b) }
  return out
}

// ── The checks the rankings decide, worked out again for moved rankings (the ranking bar) ──────────────────────
// A copy of the backend's buildReport (gbp-audit/report.ts) for its three ranking checks, and of how the category
// scores, the overall score, the findings and the 30-day plan follow from the checks. Keep the two in step.
const CATEGORY_WEIGHTS: Record<CategoryKey, number> = { citations: 30, profile: 14, reviews: 14, visibility: 11, keywords: 11, website: 9, engagement: 6, content: 5 }
const STATUS_VALUE = { pass: 1, warn: 0.5, fail: 0 } as const
const PRIORITY_ORDER: Record<Priority, number> = { high: 0, medium: 1, low: 2 }
type Outcome = Pick<Check, "status" | "value" | "detail" | "fix">
const ok = (value: string, detail: string): Outcome => ({ status: "pass", value, detail, fix: null })
const bad = (status: "warn" | "fail", value: string, detail: string, fix: string): Outcome => ({ status, value, detail, fix })

/** The ranking checks' outcomes for these facts, by check id; null where the check couldn't run (it stays as it was). */
function rankOutcomes(facts: Facts): Record<string, Outcome | null> {
  const vis = facts.visibility
  const grid = facts.grid
  const gm = grid?.metrics
  const side = grid ? (grid.spacingMeters * (grid.gridSize - 1)) / 1000 : 0
  const area = `${side % 1 ? side.toFixed(1) : side} × ${side % 1 ? side.toFixed(1) : side} km area`
  const intent = facts.commercialRanks
  const top3 = intent?.filter((r) => r.rank != null && r.rank <= 3) ?? []
  return {
    local_rank: !vis
      ? null
      : vis.rank != null && vis.rank <= 3
        ? ok(`#${vis.rank} for “${vis.keyword}”`, "In the local pack when searched from the business’s own location.")
        : bad(
            vis.rank != null && vis.rank <= 10 ? "warn" : "fail",
            vis.rank != null ? `#${vis.rank} for “${vis.keyword}”` : `Not in top ${vis.depth}`,
            vis.rank != null
              ? "Ranked on Google Maps, but below the top 3 shown in the local pack."
              : `Not found in the top ${vis.depth} Maps results, even searching from the business’s own location.`,
            "Strengthen relevance (categories, description, services) and prominence (reviews, photos), then track it with Google Maps Tracker.",
          ),
    grid_coverage:
      !grid || !gm || !gm.scoredPoints
        ? null
        : gm.top3Points / gm.scoredPoints >= 2 / 3
          ? ok(`Top 3 at ${gm.top3Points} of ${gm.scoredPoints} points`, `In the local pack for “${grid.keyword}” across most of the ${area} around the business.`)
          : bad(
              gm.top3Points / gm.scoredPoints >= 1 / 3 ? "warn" : "fail",
              `Top 3 at ${gm.top3Points} of ${gm.scoredPoints} points`,
              gm.foundPoints < gm.scoredPoints
                ? `Not in the top ${grid.depth} at ${gm.scoredPoints - gm.foundPoints} of the grid's points: searchers a short distance away don't see this profile.`
                : `Visible across the ${area}, but outside the local pack at ${gm.scoredPoints - gm.top3Points} of its points.`,
              "Build prominence beyond the doorstep: more reviews that mention the area, location pages on the website, and local citations. Then track the wider area with Google Maps Tracker.",
            ),
    commercial_rankings: !intent?.length
      ? null
      : top3.length * 2 >= intent.length
        ? ok(`Top 3 for ${top3.length} of ${intent.length}`, `In the local pack for ${top3.map((r) => `“${r.keyword}”`).join(", ")}.`)
        : bad(
            intent.some((r) => r.rank != null && r.rank <= 10) ? "warn" : "fail",
            `Top 3 for ${top3.length} of ${intent.length}`,
            `Searches from customers ready to buy: ${intent.map((r) => `“${r.keyword}” ${r.rank != null ? `#${r.rank}` : `not in top ${r.depth}`}`).join(", ")}.`,
            "These searches favour proximity, reviews and relevance: keep reviews coming, name the service and town everywhere, and build local citations.",
          ),
  }
}

/** A category's score from its checks, unrounded; null when none could be checked. */
function checksScore(checks: Check[], key: CategoryKey): number | null {
  const known = checks.filter((c) => c.category === key && c.status !== "unknown")
  const weight = known.reduce((n, c) => n + c.weight, 0)
  return weight > 0 ? (100 * known.reduce((n, c) => n + c.weight * STATUS_VALUE[c.status as keyof typeof STATUS_VALUE], 0)) / weight : null
}

/** The overall score from the category scores, unrounded. */
function overallScore(categories: CategoryScore[]): number | null {
  const scored = categories.filter((c) => c.score != null)
  const weight = scored.reduce((n, c) => n + CATEGORY_WEIGHTS[c.key], 0)
  return weight > 0 ? scored.reduce((n, c) => n + c.score! * CATEGORY_WEIGHTS[c.key], 0) / weight : null
}

/**
 * A score for the moved rankings, 0 to 100: the worked-out one again, or a typed one (shown, not what the checks
 * give: the audit's own edits or the report's "Edit numbers") moved by as much as the worked-out one moved.
 */
const follow = (shown: number | null, before: number | null, after: number | null) =>
  after == null ? shown : Math.max(0, Math.min(100, Math.round(shown != null && before != null && shown !== Math.round(before) ? shown + after - before : after)))

function buildPlan(findings: Check[]): PlanPhase[] {
  const fixes = (pred: (c: Check) => boolean) => findings.filter(pred).map((c) => c.fix!).filter(Boolean)
  const essentials = fixes((c) => (c.category === "profile" || c.category === "website") && c.priority !== "low")
  const trust = fixes(
    (c) => c.category === "reviews" || c.category === "content" || c.category === "engagement" || ((c.category === "profile" || c.category === "website") && c.priority === "low"),
  )
  const reach = fixes((c) => c.category === "visibility" || c.category === "keywords" || c.category === "citations")
  return [
    { window: "Days 1–7", title: "Fix the essentials", items: essentials.length ? essentials : ["Profile basics are in place — re-check them after any change of hours, phone or address."] },
    { window: "Days 8–14", title: "Build trust and content", items: trust.length ? trust : ["Keep replying to every review and add fresh photos each month."] },
    { window: "Days 15–30", title: "Grow local visibility", items: [...reach, "Track your rankings across the area in Google Maps Tracker, then re-run this audit to measure progress."] },
  ]
}

/**
 * The report for moved rankings (`facts`, withRanksShifted): the checks the rankings decide worked out again (the
 * team's overrides of them still on top), and the category scores, the profile health score, the findings and the
 * plan with them. A score the team typed moves by as much as the worked-out one does.
 */
export function withRankChecks(report: Report, facts: Facts, edits?: ReportEdits | null): Report {
  const outcomes = rankOutcomes(facts)
  const checks = report.checks.map((c) => {
    const o = outcomes[c.id]
    return o ? { ...c, ...o, ...edits?.checks?.[c.id] } : c
  })
  const categories = report.categories.map((c) => {
    const before = checksScore(report.checks, c.key)
    const after = checksScore(checks, c.key)
    if (before === after) return c
    const own = checks.filter((x) => x.category === c.key)
    return {
      ...c,
      score: follow(c.score, before, after),
      passed: own.filter((x) => x.status === "pass").length,
      warned: own.filter((x) => x.status === "warn").length,
      failed: own.filter((x) => x.status === "fail").length,
    }
  })
  const findings = checks
    .filter((c) => c.status === "fail" || c.status === "warn")
    .sort((a, z) => PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[z.priority] || (a.status === "fail" ? 0 : 1) - (z.status === "fail" ? 0 : 1) || z.weight - a.weight)
  return {
    ...report,
    checks,
    categories,
    score: follow(report.score, overallScore(report.categories), overallScore(categories)),
    findings,
    strengths: checks.filter((c) => c.status === "pass" && c.weight >= 2).sort((a, z) => z.weight - a.weight),
    plan: edits?.plan ?? buildPlan(findings),
  }
}

export function rivalGrid(grid: Grid, leaderboardPoints: { row: number; col: number }[], row: LeaderboardRow): Grid {
  const indexOf = new Map(leaderboardPoints.map((p, i) => [`${p.row}:${p.col}`, i]))
  const points = grid.points.map<GridPoint>((p) => {
    const i = indexOf.get(`${p.row}:${p.col}`)
    if (p.status !== "SUCCEEDED" || i === undefined) return { ...p, status: "FAILED", rank: null, top: [] }
    return { ...p, rank: row.ranks[i] ?? null, top: [] }
  })
  const scored = points.filter((p) => p.status === "SUCCEEDED")
  const found = scored.filter((p) => p.rank !== null)
  return {
    ...grid,
    points,
    metrics: {
      ...grid.metrics,
      arp: row.arp,
      visibility: row.visibility,
      foundPoints: found.length,
      scoredPoints: scored.length,
      top3Points: found.filter((p) => p.rank! <= 3).length,
    },
  }
}
