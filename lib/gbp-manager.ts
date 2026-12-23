// Business Profile Manager (team tool): types and helpers shared by its pages.
// Ported from the RankBusiness app (dhanda-ai/mobile/src/lib).

export const BASE = "/api/gbp-manager"

export type Language = "en" | "hi"
export const LANGUAGE_LABEL: Record<Language, string> = { en: "English", hi: "Hindi" }

export type GoogleAccount = { id: string; googleEmail: string; createdAt: string; _count: { businesses: number } }

/** Who owns businesses here (one client, several businesses), with a Fiverr link to reach them. */
export type Client = { id: string; name: string; fiverrUrl: string | null; _count: { businesses: number } }

export type Business = {
  id: string
  accountId: string
  name: string
  category: string
  city: string
  country: string
  googleLocation: string
  reviewUrl: string | null
  rating: number | null
  reviewCount: number
  googleScore: number
  lastAuditAt: string | null
  about: About | null
  account?: { googleEmail: string } | null
  clientId: string | null
  client?: { id: string; name: string; fiverrUrl: string | null } | null
}

export type GoogleLocation = {
  googlePlaceId: string
  googleAccount: string
  googleLocation: string
  name: string
  category: string
  city: string
  address: string
  verified: boolean
  connected: boolean
}

export type About = {
  what: string
  services: string
  different: string
  customers: string
  areas: string
  offers: string
  hashtags: string
  voice: "friendly" | "professional" | "fun"
}

export type AuditArea = "reviews" | "rating" | "replies" | "photos" | "posts" | "details"
export const AREA_MAX: Record<AuditArea, number> = { reviews: 15, rating: 10, replies: 20, photos: 15, posts: 25, details: 15 }
export const AREA_LABEL: Record<AuditArea, string> = { reviews: "Reviews", rating: "Rating", replies: "Replies", photos: "Photos", posts: "Posts", details: "Details" }
/** The tab that fixes each part of the score. */
export const AREA_TAB: Record<AuditArea, Tab> = { reviews: "overview", rating: "reviews", replies: "reviews", photos: "photos", posts: "posts", details: "profile" }

export type Fix = {
  area: AuditArea
  title: string
  impact: "HIGH" | "MEDIUM" | "LOW"
  action: string
  estimatedScoreGain: number
  status: string
  minutes: number
  ongoing: boolean
}
export type Audit = { id: string; score: number; breakdown: Record<AuditArea, number>; fixes: Fix[]; facts: Record<string, number | boolean>; createdAt: string }
export type PlanTask = Fix & { why?: string; steps?: string[]; outcome?: string }
export type AuditPlan = { auditId: string; summary: string; tasks: PlanTask[]; done: string[] }

export type Review = {
  id: string
  authorName: string
  authorPhotoUrl: string | null
  rating: number
  text: string
  postedAt: string
  aiReplyDraft: string | null
  replyText: string | null
  repliedAt: string | null
}
export type ReviewsResponse = { reviews: Review[]; rating: number | null; reviewCount: number; reviewUrl: string | null; problem: string | null }
export type Template = { id: string; title: string; text: string }

export const THEMES = ["UPDATE", "OFFER", "NEW", "EVENT", "FESTIVAL", "THANKS"] as const
export type Theme = (typeof THEMES)[number]
export const THEME_LABEL: Record<Theme, string> = { UPDATE: "Update", OFFER: "Offer", NEW: "Something new", EVENT: "Event", FESTIVAL: "Festival", THANKS: "Thank you" }
export const ACTIONS = ["CALL", "BOOK", "ORDER", "LEARN_MORE"] as const
export type Action = (typeof ACTIONS)[number]
export const ACTION_LABEL: Record<Action, string> = { CALL: "Call now", BOOK: "Book", ORDER: "Order online", LEARN_MORE: "Learn more" }

export type Post = {
  id: string
  theme: string
  text: string
  photoUrl: string | null
  action: string
  publishAt: string
  error: string | null
  keyword: string | null
  status: "SCHEDULED" | "PUBLISHED" | "FAILED"
}

export const PHOTO_CATEGORIES = ["EXTERIOR", "INTERIOR", "PRODUCT", "TEAM"] as const
export type PhotoCategory = (typeof PHOTO_CATEGORIES)[number]
export const CATEGORY_LABEL: Record<PhotoCategory, string> = { EXTERIOR: "Outside", INTERIOR: "Inside", PRODUCT: "Product", TEAM: "Team" }
export type Photo = { id: string; category: PhotoCategory; caption: string; uri: string | null; thumb: string | null; width: number | null; height: number | null; status: "LIVE" | "IN_REVIEW"; createdAt: string }
/** Under 720 px on a side looks blurry on Google (the score counts these). */
export const isBlurry = (p: Photo) => !!p.width && !!p.height && Math.min(p.width, p.height) < 720

export type Metric = "views" | "calls" | "directions" | "websiteClicks" | "messages"
export const METRIC_LABEL: Record<Metric, string> = { views: "Views", calls: "Calls", directions: "Directions", websiteClicks: "Website clicks", messages: "Messages" }
export type WeekNumbers = Record<Metric, number>
export type Performance = {
  months: string[]
  current: Record<Metric, number[]>
  previous: Record<Metric, number[]>
  previousFrom: number
  week: { through: string; current: WeekNumbers; previous: WeekNumbers } | null
  sources: { searchMobile: number; searchDesktop: number; mapsMobile: number; mapsDesktop: number }
  topSearches: { term: string; count: number; under: boolean }[]
}

export type DayHours = { open: boolean; from: string; to: string } | null
export const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]
export type Profile = {
  description: string
  phone: string
  website: string
  category: string
  hours: DayHours[]
  services: string[]
  attributes: Record<string, boolean>
  attributeLabels: Record<string, string>
}

export type KeywordIdea = { term: string; searchVolumeTier: "LOW" | "MED" | "HIGH"; difficulty: "EASY" | "MED" | "HARD"; reason: string }
export type MyKeyword = { id: string; term: string; forPosts: boolean; forReviews: boolean; posts: number; searches: { count: number; under: boolean } | null }
export type MyKeywords = { keywords: MyKeyword[]; found: { term: string; count: number; under: boolean }[] | null }

export const TABS = ["overview", "reviews", "posts", "photos", "performance", "profile", "keywords"] as const
export type Tab = (typeof TABS)[number]
export const TAB_LABEL: Record<Tab, string> = { overview: "Overview", reviews: "Reviews", posts: "Posts", photos: "Photos", performance: "Performance", profile: "Profile", keywords: "Keywords" }

export const bizPath = (id: string, rest = "") => `${BASE}/businesses/${encodeURIComponent(id)}${rest}`

export const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })
export const dayTime = (iso: string) => new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })

/** Score colours, as on the rest of the dashboard: green from 70, amber from 40. */
export const scoreTone = (n: number) => (n >= 70 ? "text-emerald-600 dark:text-emerald-400" : n >= 40 ? "text-amber-600 dark:text-amber-400" : "text-red-600 dark:text-red-400")

// ---- Reply templates ----

/** Ready-made replies, so there's something to pick from before the team writes its own. */
export const STARTERS: (Template & { happy: boolean })[] = [
  { id: "en-thanks", happy: true, title: "Thank you", text: "Dear {name},\n\nThank you so much! We’re really happy you liked {business}. See you again soon." },
  { id: "en-stars", happy: true, title: "Thanks for the stars", text: "Dear {name},\n\nThank you for the rating! Do tell us what you enjoyed when you visit next." },
  { id: "en-sorry", happy: false, title: "Sorry", text: "Dear {name},\n\nWe’re sorry we let you down. This isn’t how we want anyone to feel at {business}. Please give us a call so we can put it right." },
  { id: "en-look", happy: false, title: "Looking into it", text: "Dear {name},\n\nThank you for telling us. We’re looking into what happened and would like to make it better. Please contact us at {business}." },
  { id: "hi-thanks", happy: true, title: "धन्यवाद", text: "प्रिय {name} जी,\n\nबहुत-बहुत धन्यवाद! हमें खुशी है कि आपको {business} पसंद आया। फिर ज़रूर आइए।" },
  { id: "hi-sorry", happy: false, title: "माफ़ी", text: "प्रिय {name} जी,\n\nहमें खेद है कि आपका अनुभव अच्छा नहीं रहा। कृपया {business} पर हमें फ़ोन करें ताकि हम इसे ठीक कर सकें।" },
]

/** The template with this reviewer's first name and the business filled in. */
export function fillTemplate(text: string, reviewer: string, business: string) {
  // "A Google user" isn't a name to greet someone by: "Dear Customer," in a greeting, and left out anywhere else.
  const first = /^a google user$/i.test(reviewer.trim()) ? "" : (reviewer.trim().split(/\s+/)[0] ?? "")
  const named = first
    ? text.replace(/\{name\}/g, () => first[0].toUpperCase() + first.slice(1))
    : text
        .replace(/^Dear \{name\},/m, "Dear Customer,")
        .replace(/^प्रिय \{name\} जी,/m, "प्रिय ग्राहक,")
        .replace(/,?\s*\{name\}(\s+जी)?/g, "")
  return named.replace(/\{business\}/g, () => business)
}

// ---- Festivals ----

// Days Indian shops post about, with their dates (from the RankBusiness app, checked November 2026).
// Add the next year before this one runs out.
const MOON = "Depends on the moon, so it may move by a day"
const STATES = "A day earlier or later in some states"

export type Festival = { date: string; name: string; idea: string; note?: string }

export const FESTIVALS: Festival[] = [
  { date: "2026-12-25", name: "Christmas", idea: "Wish our customers a merry Christmas and tell them our Christmas special and timings" },
  { date: "2027-01-01", name: "New Year", idea: "Wish our customers a happy New Year, thank them for this year, and share our New Year offer" },
  { date: "2027-01-15", name: "Makar Sankranti and Pongal", idea: "Wish our customers a happy Makar Sankranti and Pongal and tell them what’s special this week", note: STATES },
  { date: "2027-01-26", name: "Republic Day", idea: "Wish our customers a happy Republic Day and share our Republic Day offer and holiday timings" },
  { date: "2027-02-11", name: "Vasant Panchami", idea: "Wish our customers a happy Vasant Panchami" },
  { date: "2027-02-14", name: "Valentine’s Day", idea: "Tell couples about our Valentine’s Day special" },
  { date: "2027-03-06", name: "Maha Shivratri", idea: "Wish our customers a blessed Maha Shivratri and share any change in timings" },
  { date: "2027-03-08", name: "Women’s Day", idea: "Thank the women who work with us and shop with us, and share our Women’s Day offer" },
  { date: "2027-03-10", name: "Eid ul-Fitr", idea: "Wish our customers Eid Mubarak and tell them our Eid special and timings", note: MOON },
  { date: "2027-03-22", name: "Holi", idea: "Wish our customers a happy and safe Holi and share our Holi offer and holiday timings", note: STATES },
  { date: "2027-04-07", name: "Ugadi and Gudi Padwa", idea: "Wish our customers a happy Ugadi and Gudi Padwa", note: STATES },
  { date: "2027-04-14", name: "Baisakhi", idea: "Wish our customers a happy Baisakhi" },
  { date: "2027-04-15", name: "Ram Navami", idea: "Wish our customers a happy Ram Navami and share any change in timings" },
  { date: "2027-05-09", name: "Mother’s Day", idea: "Invite people to do something special for their mothers with our Mother’s Day offer" },
  { date: "2027-05-17", name: "Eid ul-Adha", idea: "Wish our customers Eid Mubarak and share our timings", note: MOON },
  { date: "2027-08-15", name: "Independence Day", idea: "Wish our customers a happy Independence Day and share our Independence Day offer and timings" },
  { date: "2027-08-17", name: "Raksha Bandhan", idea: "Wish our customers a happy Raksha Bandhan and share our gift ideas or offer for brothers and sisters" },
  { date: "2027-08-25", name: "Janmashtami", idea: "Wish our customers a happy Janmashtami", note: STATES },
  { date: "2027-09-04", name: "Ganesh Chaturthi", idea: "Wish our customers a happy Ganesh Chaturthi and tell them what’s special this week" },
  { date: "2027-09-05", name: "Teachers’ Day", idea: "Thank teachers and share a small offer for them" },
  { date: "2027-09-12", name: "Onam", idea: "Wish our customers a happy Onam" },
  { date: "2027-09-30", name: "Navratri begins", idea: "Wish our customers a happy Navratri and tell them what’s special for these nine days" },
  { date: "2027-10-02", name: "Gandhi Jayanti", idea: "Remember Gandhi Jayanti and share our holiday timings" },
  { date: "2027-10-09", name: "Dussehra", idea: "Wish our customers a happy Dussehra and share our festive offer", note: STATES },
  { date: "2027-10-18", name: "Karwa Chauth", idea: "Wish our customers a happy Karwa Chauth and share our special for the day" },
  { date: "2027-10-27", name: "Dhanteras", idea: "Wish our customers a happy Dhanteras and share our Dhanteras offer" },
  { date: "2027-10-29", name: "Diwali", idea: "Wish our customers a happy Diwali and share our Diwali offer, gift ideas and holiday timings", note: STATES },
  { date: "2027-10-31", name: "Bhai Dooj", idea: "Wish our customers a happy Bhai Dooj" },
  { date: "2027-11-04", name: "Chhath Puja", idea: "Wish our customers a happy Chhath Puja and share any change in timings" },
  { date: "2027-11-14", name: "Children’s Day and Guru Nanak Jayanti", idea: "Wish our customers a happy Children’s Day and Guru Nanak Jayanti", note: "Guru Nanak Jayanti is on the 13th in some states" },
  { date: "2027-12-25", name: "Christmas", idea: "Wish our customers a merry Christmas and tell them our Christmas special and timings" },
  { date: "2028-01-01", name: "New Year", idea: "Wish our customers a happy New Year, thank them for this year, and share our New Year offer" },
  { date: "2028-01-15", name: "Makar Sankranti and Pongal", idea: "Wish our customers a happy Makar Sankranti and Pongal and tell them what’s special this week", note: STATES },
  { date: "2028-01-26", name: "Republic Day", idea: "Wish our customers a happy Republic Day and share our Republic Day offer and holiday timings" },
]

const localDay = (date: string) => {
  const [y, m, d] = date.split("-").map(Number)
  return new Date(y, m - 1, d)
}

/** Whole days from today to the festival: 0 today, negative once it's past. */
export function daysUntil(f: Festival, now = new Date()) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  return Math.round((localDay(f.date).getTime() - today.getTime()) / 86_400_000)
}

/** Festivals in the next `withinDays` days, soonest first. */
export const upcomingFestivals = (withinDays: number, now = new Date()) =>
  FESTIVALS.filter((f) => {
    const days = daysUntil(f, now)
    return days >= 0 && days <= withinDays
  })

/** When to publish a festival post: 10 am the day before. Null once that has passed. */
export function festivalPostTime(f: Festival, now = new Date()): Date | null {
  const at = localDay(f.date)
  at.setDate(at.getDate() - 1)
  at.setHours(10, 0, 0, 0)
  return at.getTime() > now.getTime() + 5 * 60_000 ? at : null
}

/** A Date as the value of an <input type="datetime-local">, in local time. */
export function toLocalInput(d: Date) {
  const p = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
}

// ---- Weekly report ----

const DAY_MS = 86_400_000
const signed = (n: number) => (n > 0 ? `+${n}` : String(n))
const change = (now: number, before: number) => (before ? `${signed(Math.round(((now - before) / before) * 100))}%` : "new")

/** The last 7 days as plain text, ready to paste into WhatsApp or an email to the client. */
export function weeklyReport(b: Business, d: { audits: Audit[]; reviews: Review[]; posts: Post[]; photos: Photo[]; performance: Performance | null }, now = new Date()) {
  const from = new Date(now.getTime() - 7 * DAY_MS)
  const thisWeek = (iso: string | null) => !!iso && new Date(iso) > from && new Date(iso) <= now
  const latest = d.audits[0]
  const weekAgo = d.audits.find((a) => new Date(a.createdAt) <= from)
  const newReviews = d.reviews.filter((r) => thisWeek(r.postedAt))
  const avg = newReviews.length ? (newReviews.reduce((n, r) => n + r.rating, 0) / newReviews.length).toFixed(1) : null
  const lines = [
    `${b.name}: Google Business Profile, week to ${now.toLocaleDateString(undefined, { day: "numeric", month: "long" })}`,
    "",
    latest ? `Google Score: ${latest.score}/100${weekAgo ? ` (${signed(latest.score - weekAgo.score)} on last week)` : ""}` : "",
    `New reviews: ${newReviews.length}${avg ? `, averaging ${avg}★` : ""}`,
    `Replies posted: ${d.reviews.filter((r) => thisWeek(r.repliedAt)).length}, still waiting: ${d.reviews.filter((r) => !r.repliedAt).length}`,
    `Posts published: ${d.posts.filter((p) => p.status === "PUBLISHED" && thisWeek(p.publishAt)).length}`,
    `Photos added: ${d.photos.filter((p) => thisWeek(p.createdAt)).length}`,
  ]
  const w = d.performance?.week
  if (w) {
    lines.push("", `On Google (7 days to ${new Date(w.through).toLocaleDateString(undefined, { day: "numeric", month: "short" })}):`)
    for (const m of Object.keys(METRIC_LABEL) as Metric[]) lines.push(`${METRIC_LABEL[m]}: ${w.current[m]} (${change(w.current[m], w.previous[m])})`)
  }
  const next = latest?.fixes.slice(0, 3) ?? []
  if (next.length) lines.push("", "Next steps:", ...next.map((f) => `• ${f.title}`))
  return lines.filter((l, i, all) => l !== "" || (i > 0 && all[i - 1] !== "")).join("\n")
}
