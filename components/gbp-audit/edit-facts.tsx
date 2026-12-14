"use client"

// The in-house team's editor for a finished Google Maps audit's data
// (dashboard/google-maps-audit/[id]/edit). Every section is a list of fields
// described below and drawn by one renderer; a section is saved whole, as the
// backend stores it (src/modules/gbp-audit/factsEdit.ts validates the same
// shapes). Keys a section doesn't list (ids, coordinates) are carried through
// untouched, since each form edits a copy of the stored object.

import { useEffect, useRef, useState, type ReactNode } from "react"
import { Plus, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import type { Facts } from "@/lib/gbp-audit"

type Obj = Record<string, unknown>
type Base = { key: string; label: string; hint?: string }
export type Field = Base &
  (
    | { type: "text"; required?: boolean; long?: boolean }
    | { type: "number"; required?: boolean; step?: number }
    | { type: "bool" }
    /** true / false / null ("Google didn't say"). */
    | { type: "tristate" }
    | { type: "select"; options: readonly string[] }
    /** string[], one per line. `nullable`: no lines = null. */
    | { type: "lines"; nullable?: boolean }
    /** A nested object. With `blank` it may be null ("not set"), and can be added and removed. */
    | { type: "group"; fields: Field[]; blank?: () => Obj }
    /** An array of objects. Without `blank` rows can't be added or removed (the rank grid's points). */
    | { type: "list"; item: Field[]; title: (row: Obj) => string; blank?: (rows: Obj[]) => Obj; nullable?: boolean }
  )

// ── Field helpers ───────────────────────────────────────────────────────────

const text = (key: string, label: string, o: { required?: boolean; long?: boolean; hint?: string } = {}): Field => ({ type: "text", key, label, ...o })
const num = (key: string, label: string, o: { required?: boolean; step?: number; hint?: string } = {}): Field => ({ type: "number", key, label, ...o })
const bool = (key: string, label: string): Field => ({ type: "bool", key, label })
const lines = (key: string, label: string, o: { nullable?: boolean; hint?: string } = {}): Field => ({ type: "lines", key, label, hint: "One per line", ...o })

const DATE_HINT = "A date, e.g. 2026-11-30 or 2026-11-30T09:00:00Z"
const now = () => new Date().toISOString()
const short = (s: unknown, n = 60) => (typeof s === "string" && s.length > n ? `${s.slice(0, n)}…` : (s as string | null) || "")
const nextRank = (rows: Obj[]) => rows.reduce((n, r) => Math.max(n, Number(r.rank) || 0), 0) + 1
const WEEKDAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"] as const

// ── The sections ────────────────────────────────────────────────────────────

const competitorRow: Field[] = [
  num("rank", "Rank", { required: true }),
  text("title", "Name", { required: true }),
  bool("isTarget", "This is the audited business"),
  text("category", "Category"),
  num("rating", "Rating", { step: 0.1 }),
  num("reviewCount", "Reviews"),
  text("address", "Address"),
  text("website", "Website"),
  text("domain", "Domain"),
  text("imageUrl", "Image URL"),
  text("cid", "CID"),
  text("placeId", "Place ID"),
]

const citationFields: Field[] = [
  text("checkedAt", "Checked", { required: true, hint: DATE_HINT }),
  {
    type: "list",
    key: "sites",
    label: "Directories",
    title: (r) => `${r.name || "Directory"}: ${r.status}`,
    blank: () => ({ name: "", url: "", status: "missing", listingUrl: null, addUrl: "", categoryUrl: null }),
    item: [
      text("name", "Directory", { required: true }),
      text("url", "Directory URL", { required: true }),
      { type: "select", key: "status", label: "Status", options: ["listed", "missing", "unreachable"] },
      text("listingUrl", "The business's listing there"),
      text("addUrl", "Where to add the business", { required: true }),
      text("categoryUrl", "The directory's category page"),
    ],
  },
]

export type SectionKey = "business" | "reviews" | "posts" | "visibility" | "grid" | "competitorProfiles" | "commercialRanks" | "website" | "citations" | "competitorCitations" | "notes"

export const SECTIONS: { key: SectionKey; label: string; note?: string; field: Field }[] = [
  {
    key: "business",
    label: "Profile",
    field: {
      type: "group",
      key: "business",
      label: "Profile",
      fields: [
        text("name", "Business name", { required: true }),
        text("category", "Primary category"),
        lines("additionalCategories", "Additional categories"),
        text("description", "Description", { long: true }),
        text("address", "Address"),
        text("city", "City"),
        text("region", "Region / state"),
        text("zip", "Postal code"),
        text("countryCode", "Country code", { hint: "Two letters, e.g. US" }),
        text("phone", "Phone"),
        text("website", "Website"),
        text("domain", "Website domain"),
        text("mapsUrl", "Google Maps link"),
        text("bookOnlineUrl", "Booking link"),
        text("contactUrl", "Contact page"),
        { type: "tristate", key: "isClaimed", label: "Claimed by the owner" },
        text("currentStatus", "Business status", { hint: "open, closed_forever, temporarily_closed…" }),
        text("priceLevel", "Price level"),
        num("rating", "Rating", { step: 0.1, hint: "0 to 5" }),
        num("reviewCount", "Review count"),
        num("totalPhotos", "Photo count"),
        text("lastUpdated", "Profile last updated", { hint: DATE_HINT }),
        text("logo", "Logo image URL"),
        text("mainImage", "Cover photo URL"),
        {
          type: "group",
          key: "ratingDistribution",
          label: "Reviews by star",
          blank: () => ({ 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 }),
          fields: ["5", "4", "3", "2", "1"].map((s) => num(s, `${s} stars`, { required: true })),
        },
        {
          type: "list",
          key: "hours",
          label: "Opening hours",
          nullable: true,
          title: (r) => `${String(r.day).replace(/^./, (c) => c.toUpperCase())}: ${(r.open as string[]).join(", ") || "Closed"}`,
          blank: () => ({ day: "monday", open: ["09:00–17:00"] }),
          item: [{ type: "select", key: "day", label: "Day", options: WEEKDAYS }, lines("open", "Open", { hint: "One range per line, e.g. 09:00–17:00. None = closed that day." })],
        },
        {
          type: "list",
          key: "attributes",
          label: "Attributes",
          title: (r) => `${r.group || "Group"} (${(r.items as string[]).length})`,
          blank: () => ({ group: "", items: [] }),
          item: [text("group", "Group", { required: true, hint: "e.g. accessibility, amenities" }), lines("items", "Attributes")],
        },
        {
          type: "list",
          key: "placeTopics",
          label: "Topics in reviews",
          title: (r) => `${r.topic || "Topic"} (${r.count})`,
          blank: () => ({ topic: "", count: 0 }),
          item: [text("topic", "Topic", { required: true }), num("count", "Reviews mentioning it", { required: true })],
        },
        {
          type: "list",
          key: "links",
          label: "Profile links",
          title: (r) => `${r.type || "Link"}: ${short(r.url)}`,
          blank: () => ({ type: "", title: null, url: "" }),
          item: [text("type", "Type", { required: true, hint: "booking, order, menu…" }), text("title", "Title"), text("url", "URL", { required: true })],
        },
        {
          type: "list",
          key: "peopleAlsoSearch",
          label: "People also search for",
          title: (r) => short(r.title) || "Business",
          blank: () => ({ title: "", cid: null, rating: null, reviewCount: null }),
          item: [text("title", "Name", { required: true }), text("cid", "CID"), num("rating", "Rating", { step: 0.1 }), num("reviewCount", "Reviews")],
        },
      ],
    },
  },
  {
    key: "reviews",
    label: "Reviews",
    field: {
      type: "group",
      key: "reviews",
      label: "Reviews",
      blank: () => ({ requested: 0, items: [] }),
      fields: [
        num("requested", "Newest reviews read", { required: true, hint: "How many of the newest reviews the audit asked Google for" }),
        {
          type: "list",
          key: "items",
          label: "Reviews, newest first",
          title: (r) => `${r.rating ?? "–"}★ ${r.author || "Anonymous"}${r.ownerAnswer ? " · replied" : ""}: ${short(r.text, 50)}`,
          blank: () => ({ author: null, rating: 5, text: null, publishedAt: now(), timeAgo: null, ownerAnswer: null, ownerAnsweredAt: null, localGuide: false, photos: 0 }),
          item: [
            text("author", "Author"),
            num("rating", "Stars", { hint: "1 to 5" }),
            text("text", "Review", { long: true }),
            text("publishedAt", "Posted", { hint: DATE_HINT }),
            text("timeAgo", "Posted, as Google words it", { hint: "e.g. 2 weeks ago" }),
            text("ownerAnswer", "Owner's reply", { long: true }),
            text("ownerAnsweredAt", "Replied", { hint: DATE_HINT }),
            bool("localGuide", "Local Guide"),
            num("photos", "Photos", { required: true }),
          ],
        },
      ],
    },
  },
  {
    key: "posts",
    label: "Posts",
    field: {
      type: "group",
      key: "posts",
      label: "Posts",
      blank: () => ({ requested: 0, items: [] }),
      fields: [
        num("requested", "Newest posts read", { required: true }),
        {
          type: "list",
          key: "items",
          label: "Posts, newest first",
          title: (r) => `${short(r.publishedAt, 10) || "Undated"}: ${short(r.text, 50) || "(no text)"}`,
          blank: () => ({ publishedAt: now(), text: null, url: null, image: null, links: [] }),
          item: [
            text("publishedAt", "Posted", { hint: DATE_HINT }),
            text("text", "Text", { long: true }),
            text("url", "Post link"),
            text("image", "Image URL"),
            {
              type: "list",
              key: "links",
              label: "Buttons",
              title: (r) => `${r.title || "Link"}: ${short(r.url)}`,
              blank: () => ({ title: null, url: "" }),
              item: [text("title", "Title"), text("url", "URL", { required: true })],
            },
          ],
        },
      ],
    },
  },
  {
    key: "visibility",
    label: "Local rank",
    note: "The search from the business's own pin: its rank there, and the results list the competitor tables show.",
    field: {
      type: "group",
      key: "visibility",
      label: "Local rank",
      fields: [
        text("keyword", "Keyword", { required: true }),
        num("rank", "The business's rank", { hint: "Empty = not in the results read" }),
        num("depth", "Results read", { required: true }),
        {
          type: "list",
          key: "results",
          label: "Results",
          title: (r) => `#${r.rank} ${r.title || "Business"}${r.isTarget ? " (this business)" : ""}`,
          blank: (rows) => ({ rank: nextRank(rows), title: "", cid: null, placeId: null, rating: null, reviewCount: null, category: null, domain: null, website: null, address: null, imageUrl: null, isTarget: false }),
          item: competitorRow,
        },
      ],
    },
  },
  {
    key: "grid",
    label: "Rank grid",
    note: "The headline numbers (average rank, top-3 share, visibility) are worked out again from the points when you save. Competitors' own grids on the Rankings tab come from the Maps Tracker scan and don't change here.",
    field: {
      type: "group",
      key: "grid",
      label: "Rank grid",
      fields: [
        text("keyword", "Keyword", { required: true }),
        {
          type: "list",
          key: "points",
          label: "Points",
          title: (r) =>
            `Row ${Number(r.row) + 1}, column ${Number(r.col) + 1}${r.isCenter ? " (the business's pin)" : ""}: ${r.status === "FAILED" ? "failed" : r.rank != null ? `#${r.rank}` : "not found"}`,
          item: [
            { type: "select", key: "status", label: "Search", options: ["SUCCEEDED", "FAILED"], hint: "FAILED points are left out of the numbers" },
            num("rank", "The business's rank", { hint: "Empty = not found" }),
            {
              type: "list",
              key: "top",
              label: "Who ranks there",
              title: (r) => `#${r.rank} ${r.title || "Business"}${r.isTarget ? " (this business)" : ""}`,
              blank: (rows) => ({ rank: nextRank(rows), title: "", rating: null, reviewCount: null, isTarget: false }),
              item: [num("rank", "Rank", { required: true }), text("title", "Name", { required: true }), num("rating", "Rating", { step: 0.1 }), num("reviewCount", "Reviews"), bool("isTarget", "This is the audited business")],
            },
          ],
        },
      ],
    },
  },
  {
    key: "competitorProfiles",
    label: "Rival profiles",
    note: "The top competitors' own listings, which the head-to-head checks compare against.",
    field: {
      type: "list",
      key: "competitorProfiles",
      label: "Competitors",
      nullable: true,
      title: (r) => `#${r.rank} ${r.title || "Competitor"}`,
      blank: (rows) => ({
        rank: nextRank(rows), title: "", cid: null, category: null, additionalCategories: [], description: null, totalPhotos: null, rating: null,
        reviewCount: null, reviewDates: null, reviewsRequested: 0, address: null, city: null, phone: null, website: null, attributes: [],
      }),
      item: [
        num("rank", "Rank", { required: true }),
        text("title", "Name", { required: true }),
        text("category", "Primary category"),
        lines("additionalCategories", "Additional categories"),
        text("description", "Description", { long: true }),
        num("rating", "Rating", { step: 0.1 }),
        num("reviewCount", "Review count"),
        num("totalPhotos", "Photo count"),
        text("address", "Address"),
        text("city", "City"),
        text("phone", "Phone"),
        text("website", "Website"),
        lines("attributes", "Attributes"),
        num("reviewsRequested", "Newest reviews read", { required: true }),
        lines("reviewDates", "Newest reviews' dates", { nullable: true, hint: "One date per line, newest first" }),
      ],
    },
  },
  {
    key: "commercialRanks",
    label: "Buying searches",
    note: "Buying-intent searches (\"… near me\", \"best …\") from the business's pin.",
    field: {
      type: "list",
      key: "commercialRanks",
      label: "Searches",
      nullable: true,
      title: (r) => `${r.keyword || "Search"}: ${r.rank != null ? `#${r.rank}` : "not ranked"}`,
      blank: () => ({ keyword: "", rank: null, depth: 20, top: [] }),
      item: [
        text("keyword", "Search", { required: true }),
        num("rank", "The business's rank", { hint: "Empty = not in the results read" }),
        num("depth", "Results read", { required: true }),
        lines("top", "The top three", { hint: "One business per line" }),
      ],
    },
  },
  {
    key: "website",
    label: "Website",
    field: {
      type: "group",
      key: "website",
      label: "Website",
      blank: () => ({
        url: "", finalUrl: "", status: 200, error: null, https: true, httpsRedirect: null, ssl: null, title: null, metaDescription: null, h1: null,
        viewport: true, noindex: false, robotsBlocked: false, schemaTypes: [], localBusinessSchema: false, psi: null, brokenLinks: [],
        linksChecked: 0, servicePages: [], locationPages: [], pagesFound: 0,
      }),
      fields: [
        text("url", "Website", { required: true }),
        text("finalUrl", "Where it ends up, after redirects", { required: true }),
        num("status", "HTTP status"),
        text("error", "Error loading it"),
        text("title", "Page title"),
        text("h1", "H1"),
        text("metaDescription", "Meta description", { long: true }),
        bool("https", "Served over HTTPS"),
        { type: "tristate", key: "httpsRedirect", label: "http:// redirects to https://" },
        bool("viewport", "Mobile viewport set"),
        bool("noindex", "Hidden from Google (noindex)"),
        bool("robotsBlocked", "Blocked by robots.txt"),
        bool("localBusinessSchema", "LocalBusiness schema"),
        lines("schemaTypes", "Schema types"),
        { type: "group", key: "ssl", label: "SSL certificate", blank: () => ({ valid: true, daysLeft: null }), fields: [bool("valid", "Valid"), num("daysLeft", "Days left")] },
        {
          type: "group",
          key: "psi",
          label: "Mobile PageSpeed",
          blank: () => ({ score: 0, lcpMs: 0, cls: 0 }),
          fields: [num("score", "Score", { required: true, hint: "0 to 100" }), num("lcpMs", "LCP (ms)", { required: true }), num("cls", "CLS", { required: true, step: 0.01 })],
        },
        num("pagesFound", "Pages found", { required: true }),
        num("linksChecked", "Links checked", { required: true }),
        {
          type: "list",
          key: "brokenLinks",
          label: "Broken links",
          title: (r) => `${r.status ?? "–"} ${short(r.url)}`,
          blank: () => ({ url: "", status: 404, page: "" }),
          item: [text("url", "Link", { required: true }), num("status", "HTTP status"), text("page", "Found on", { required: true })],
        },
        {
          type: "list",
          key: "servicePages",
          label: "Service pages",
          title: (r) => `${r.term || "Service"}: ${r.url ? short(r.url) : "no page"}`,
          blank: () => ({ term: "", url: null }),
          item: [text("term", "Service", { required: true }), text("url", "Page that covers it", { hint: "Empty = no page" })],
        },
        lines("locationPages", "Location pages"),
      ],
    },
  },
  {
    key: "citations",
    label: "Citations",
    field: { type: "group", key: "citations", label: "Citations", blank: () => ({ checkedAt: now(), sites: [] }), fields: citationFields },
  },
  {
    key: "competitorCitations",
    label: "Rival citations",
    field: {
      type: "list",
      key: "competitorCitations",
      label: "Competitors",
      nullable: true,
      title: (r) => `#${r.rank} ${r.title || "Competitor"}`,
      blank: (rows) => ({ rank: nextRank(rows), title: "", cid: null, citations: { checkedAt: now(), sites: [] } }),
      item: [
        num("rank", "Rank", { required: true }),
        text("title", "Name", { required: true }),
        text("cid", "CID"),
        { type: "group", key: "citations", label: "Their citations", fields: citationFields },
      ],
    },
  },
  {
    key: "notes",
    label: "Notes",
    note: "Shown at the top of the report, one per line.",
    field: lines("notes", "Notes", { hint: "One note per line" }),
  },
]

// ── The renderer ────────────────────────────────────────────────────────────

const WIDE = "sm:col-span-2"
const SELECT =
  "border-input h-9 w-full rounded-md border bg-transparent px-2 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 dark:bg-input/30"
const linkButton = "text-[12px] font-medium text-muted-foreground hover:text-foreground"

const isWide = (f: Field) => f.type === "group" || f.type === "list" || f.type === "lines" || (f.type === "text" && !!f.long)

/** A section's form: its fields, against facts[section]. */
export function SectionForm({ field, value, onChange }: { field: Field; value: unknown; onChange: (v: unknown) => void }) {
  // The section's own object is the page: no box around it.
  if (field.type === "group" && value != null) {
    return (
      <div className="space-y-4">
        <Fields fields={field.fields} value={value as Obj} onChange={onChange} />
        {field.blank && (
          <button type="button" className={linkButton} onClick={() => onChange(null)}>
            Remove this section from the report
          </button>
        )}
      </div>
    )
  }
  return <FieldInput field={field} value={value} onChange={onChange} />
}

function Fields({ fields, value, onChange }: { fields: Field[]; value: Obj; onChange: (v: Obj) => void }) {
  return (
    <div className="grid gap-x-4 gap-y-3 sm:grid-cols-2">
      {fields.map((f) => (
        <FieldRow key={f.key} field={f}>
          <FieldInput field={f} value={value[f.key]} onChange={(v) => onChange({ ...value, [f.key]: v })} />
        </FieldRow>
      ))}
    </div>
  )
}

function FieldRow({ field, children }: { field: Field; children: ReactNode }) {
  // A label around a nested form would send its clicks to the first input in it.
  const Tag = field.type === "group" || field.type === "list" ? "div" : "label"
  return (
    <Tag className={`block space-y-1 ${isWide(field) ? WIDE : ""}`}>
      <span className="block text-xs font-medium text-muted-foreground">{field.label}</span>
      {children}
      {field.hint && <span className="block text-[11px] text-muted-foreground">{field.hint}</span>}
    </Tag>
  )
}

function FieldInput({ field: f, value, onChange }: { field: Field; value: unknown; onChange: (v: unknown) => void }): ReactNode {
  switch (f.type) {
    case "text": {
      const set = (s: string) => onChange(s === "" && !f.required ? null : s)
      return f.long ? (
        <Textarea rows={4} value={(value as string | null) ?? ""} onChange={(e) => set(e.target.value)} />
      ) : (
        <Input value={(value as string | null) ?? ""} onChange={(e) => set(e.target.value)} />
      )
    }
    case "number":
      return (
        <Input
          type="number"
          step={f.step ?? "any"}
          value={value == null ? "" : String(value)}
          onChange={(e) => onChange(e.target.value === "" ? (f.required ? 0 : null) : Number(e.target.value))}
        />
      )
    case "bool":
      return (
        <div className="flex h-9 items-center">
          <Switch checked={value === true} onCheckedChange={onChange} />
        </div>
      )
    case "tristate":
      return (
        <select className={SELECT} value={value == null ? "" : String(value)} onChange={(e) => onChange(e.target.value === "" ? null : e.target.value === "true")}>
          <option value="true">Yes</option>
          <option value="false">No</option>
          <option value="">Unknown</option>
        </select>
      )
    case "select":
      return (
        <select className={SELECT} value={String(value ?? "")} onChange={(e) => onChange(e.target.value)}>
          {f.options.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      )
    case "lines":
      return <LinesInput value={value as string[] | null | undefined} nullable={!!f.nullable} onChange={onChange} />
    case "group":
      if (value == null) return <NotSet onAdd={f.blank && (() => onChange(f.blank!()))} />
      return (
        <div className="space-y-3 rounded-md border border-border p-3">
          <Fields fields={f.fields} value={value as Obj} onChange={onChange} />
          {f.blank && (
            <button type="button" className={linkButton} onClick={() => onChange(null)}>
              Remove
            </button>
          )}
        </div>
      )
    case "list":
      return <ListInput field={f} rows={value as Obj[] | null | undefined} onChange={onChange} />
  }
}

function NotSet({ onAdd }: { onAdd?: () => void }) {
  return (
    <div className="flex items-center gap-3 rounded-md border border-dashed border-border px-3 py-2.5 text-[13px] text-muted-foreground">
      {onAdd ? "Not set." : "Not collected for this audit."}
      {onAdd && (
        <Button type="button" variant="outline" size="sm" onClick={onAdd}>
          <Plus className="h-3.5 w-3.5" /> Add
        </Button>
      )}
    </div>
  )
}

function ListInput({ field: f, rows, onChange }: { field: Extract<Field, { type: "list" }>; rows: Obj[] | null | undefined; onChange: (v: unknown) => void }) {
  if (rows == null) return <NotSet onAdd={f.blank && (() => onChange([]))} />
  return (
    <div className="space-y-1.5">
      {rows.length === 0 && <p className="text-[13px] text-muted-foreground">None.</p>}
      {rows.map((row, i) => (
        <details key={i} className="rounded-md border border-border">
          <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2 text-[13px] hover:bg-muted/50">
            <span className="min-w-0 flex-1 truncate">{f.title(row)}</span>
            {f.blank && (
              <button
                type="button"
                aria-label="Remove"
                className="text-muted-foreground hover:text-destructive"
                onClick={(e) => {
                  e.preventDefault()
                  onChange(rows.filter((_, j) => j !== i))
                }}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
          </summary>
          <div className="border-t border-border p-3">
            <Fields fields={f.item} value={row} onChange={(r) => onChange(rows.map((x, j) => (j === i ? r : x)))} />
          </div>
        </details>
      ))}
      <div className="flex items-center gap-4 pt-1">
        {f.blank && (
          <Button type="button" variant="outline" size="sm" onClick={() => onChange([...rows, f.blank!(rows)])}>
            <Plus className="h-3.5 w-3.5" /> Add
          </Button>
        )}
        {f.nullable && (
          <button type="button" className={linkButton} onClick={() => onChange(null)}>
            Mark as not set
          </button>
        )}
      </div>
    </div>
  )
}

/**
 * string[] as one line each. The text is kept as typed (a new, still empty
 * line included) and only re-read from the value when it changes from outside:
 * a save, a discard, or a list row removed above this one.
 */
function LinesInput({ value, nullable, onChange }: { value: string[] | null | undefined; nullable: boolean; onChange: (v: string[] | null) => void }) {
  const toText = (v: string[] | null | undefined) => (v ?? []).join("\n")
  const [raw, setRaw] = useState(() => toText(value))
  const sent = useRef<unknown>(value)
  useEffect(() => {
    if (value === sent.current) return
    sent.current = value
    setRaw(toText(value))
  }, [value])
  return (
    <Textarea
      rows={Math.min(8, Math.max(2, (value?.length ?? 0) + 1))}
      value={raw}
      onChange={(e) => {
        setRaw(e.target.value)
        const items = e.target.value.split("\n").map((l) => l.trim()).filter(Boolean)
        const next = nullable && !items.length ? null : items
        sent.current = next
        onChange(next)
      }}
    />
  )
}

/** Whether a section's draft differs from what's saved. Absent and null count as the same. */
export function changed(draft: Facts, saved: Facts, key: SectionKey): boolean {
  return JSON.stringify(draft[key] ?? null) !== JSON.stringify(saved[key] ?? null)
}
