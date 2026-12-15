// Google Business Profile audit: the report as GET /api/gbp-audit/:id returns it.
// The audit engine lives in the backend (src/modules/gbp-audit: facts.ts and
// report.ts); these types are copied from it and must change with it.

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
