"use client"

import { useEffect, useState, type FormEvent } from "react"
import { Loader2, Send } from "lucide-react"
import { api, errorReason } from "@/lib/api"
import type { Business, GbpAuditResponse } from "@/lib/gbp-audit"
import { CitationsSection } from "@/components/gbp-audit/report"
import { CopyButton } from "@/components/gmb/business-form"

// The team's side of the report's citations: the business published on 3 of our
// local directories, filled in from its Google listing (the one the Maps audit
// read from the report's Maps link). The directories can take a minute, so the
// order runs on the server and this polls it. Once published, the report shows
// the 3 pages in place of the suggested directories.

type State =
  | { state: "publishing"; at: string }
  | { state: "done"; links: string[]; at: string }
  | { state: "failed"; error: string; fields?: Record<string, string> }
type Options = {
  max_cites: number
  categories: { slug: string; name: string }[]
  cities: { slug: string; name: string; state: string | null; country_code: string }[]
}

const COUNT = 3
const same = (a?: string | null, b?: string | null) => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase()
const byName = <T extends { name: string }>(a: T, b: T) => a.name.localeCompare(b.name)

/** The listing's category (or another of its categories) among the directories' types, else Google's own: the API creates new types. */
const categoryFor = (o: Options, b: Business) =>
  [b.category, ...b.additionalCategories].map((c) => o.categories.find((x) => same(x.name, c) || same(x.slug, c?.replace(/\s+/g, "-")))).find(Boolean)?.name ??
  b.category?.slice(0, 60) ??
  ""

/** The directories' cities in the listing's country: all of them when it has none there. */
function citiesFor(o: Options, b: Business) {
  const inCountry = o.cities.filter((c) => same(c.country_code, b.countryCode))
  return (inCountry.length ? inCountry : o.cities).slice().sort(byName)
}
const cityFor = (cities: Options["cities"], b: Business) =>
  (cities.find((c) => same(c.name, b.city) && same(c.state, b.region)) ?? cities.find((c) => same(c.name, b.city)))?.slug ?? ""
/**
 * The city field's choice for a city the directories don't list, typed in with its country (and state): they add
 * it when the business is published. Picked by itself when Google's city isn't listed.
 */
const OTHER = "__other"

/** What the listing says that the team doesn't need to check: the map pin, the hours, the type the page shows. */
function listingExtras(b: Business) {
  return {
    primary_type: b.category && b.category.length >= 2 ? b.category.slice(0, 60) : undefined,
    location: b.latitude != null && b.longitude != null ? `${b.latitude}, ${b.longitude}` : undefined,
    operating_hours: b.hours?.length ? Object.fromEntries(b.hours.map((h) => [h.day, h.open.length ? h.open.join(", ").slice(0, 40) : "Closed"])) : undefined,
  }
}

const LABELS: Record<string, string> = {
  name: "Business name",
  category: "Category",
  city: "City",
  country_code: "Country",
  city_state: "State",
  address: "Street address",
  contact_name: "Owner's name",
  email: "Owner's email",
  phone: "Phone",
  website: "Website",
  description: "Description",
  primary_type: "Main category",
  location: "Map pin",
  operating_hours: "Opening hours",
}

export function CitationsBlock({ reportId, data }: { reportId: string; data: GbpAuditResponse }) {
  const path = `/api/report-builder/reports/${reportId}/citations`
  // undefined while it's being read.
  const [cit, setCit] = useState<State | null | undefined>(undefined)
  useEffect(() => {
    api.get<{ citations: State | null }>(path).then(
      (r) => setCit(r.citations),
      () => setCit(null),
    )
  }, [path])
  const publishing = cit?.state === "publishing"
  useEffect(() => {
    if (!publishing) return
    const t = setInterval(() => api.get<{ citations: State | null }>(path).then((r) => setCit(r.citations), () => undefined), 4000)
    return () => clearInterval(t)
  }, [publishing, path])

  const links = cit?.state === "done" ? cit.links : null
  return (
    <div className="space-y-4">
      {cit !== undefined && !links && <CitationOrder business={data.facts!.business} state={cit} path={path} onOrdered={setCit} />}
      {links && (
        <div className="flex justify-end print:hidden">
          <CopyButton text={links.join("\n")} label={`Copy all ${links.length} links`} />
        </div>
      )}
      <CitationsSection data={data} created={links} />
    </div>
  )
}

const input = "h-10 w-full rounded-lg border border-border bg-background px-3 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"

function CitationOrder({ business: b, state, path, onOrdered }: { business: Business; state: State | null; path: string; onOrdered: (s: State) => void }) {
  const [open, setOpen] = useState(state?.state === "failed")
  const [opts, setOpts] = useState<Options | null>(null)
  const [optsError, setOptsError] = useState("")
  const [f, setF] = useState({
    name: b.name,
    category: "",
    city: "",
    address: b.address ?? "",
    contact_name: "",
    email: "",
    phone: b.phone ?? "",
    website: b.website ?? "",
    description: b.description?.slice(0, 1000) ?? "",
  })
  const [newCity, setNewCity] = useState({ name: b.city ?? "", country: b.countryCode ?? "", state: b.region ?? "" })
  const [sending, setSending] = useState(false)
  const [error, setError] = useState("")

  useEffect(() => {
    if (!open || opts) return
    api.get<Options>("/api/report-builder/citations/options").then(
      (o) => {
        setOpts(o)
        setF((cur) => ({
          ...cur,
          category: cur.category || categoryFor(o, b),
          city: cur.city || cityFor(citiesFor(o, b), b) || (b.city ? OTHER : ""),
        }))
      },
      (e) => setOptsError(errorReason(e, "The directories' categories and cities couldn't be loaded.")),
    )
  }, [open, opts, b])

  if (state?.state === "publishing") {
    return (
      <div className="flex items-center gap-2 rounded-[10px] border border-brand/30 bg-brand/5 px-4 py-3 text-[13px] print:hidden">
        <Loader2 className="h-4 w-4 shrink-0 animate-spin text-brand" aria-hidden />
        Publishing {b.name} on {COUNT} directories. This usually takes under a minute; the links show here when they&apos;re live.
      </div>
    )
  }

  if (!open) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-brand/30 bg-brand/5 px-4 py-3 text-[13px] print:hidden">
        <span>Publish {b.name} on {COUNT} of our directories, from its Google listing. The report then shows the {COUNT} live pages.</span>
        <button type="button" onClick={() => setOpen(true)} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand px-4 font-semibold text-white hover:bg-brand-deep">
          Create the {COUNT} citations
        </button>
      </div>
    )
  }

  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((cur) => ({ ...cur, [k]: e.target.value }))
  const cities = opts ? citiesFor(opts, b) : []
  const short = opts != null && opts.max_cites < COUNT
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setError("")
    setSending(true)
    try {
      const city =
        f.city === OTHER ? { city: newCity.name.trim(), country_code: newCity.country.trim().toUpperCase(), city_state: newCity.state.trim() || undefined } : {}
      const r = await api.post<{ citations: State }>(path, { ...f, ...city, ...listingExtras(b) })
      onOrdered(r.citations)
    } catch (err) {
      setError(errorReason(err, "The order couldn't be sent. Try again."))
    } finally {
      setSending(false)
    }
  }
  const field = (k: keyof typeof f, props: { type?: string; required?: boolean; placeholder?: string } = {}) => (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-muted-foreground">
        {LABELS[k]}
        {props.required ? "" : " (optional)"}
      </span>
      <input className={input} value={f[k]} onChange={set(k)} {...props} />
    </label>
  )

  return (
    <form onSubmit={submit} className="space-y-4 rounded-[10px] border border-border bg-card p-4 text-[13px] print:hidden">
      <div>
        <div className="font-semibold">Create the {COUNT} citations</div>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Filled in from the business&apos;s Google listing, with its map pin and opening hours. Pick a category or type your own. The business goes
          live straight away, with no review.
        </p>
      </div>
      {state?.state === "failed" && (
        <div className="rounded-lg border border-red-500/25 bg-red-500/5 px-3 py-2 text-red-600 dark:text-red-400">
          {state.error}
          {state.fields && (
            <ul className="mt-1 list-disc pl-5">
              {Object.entries(state.fields).map(([k, msg]) => (
                <li key={k}>
                  {LABELS[k] ?? k}: {msg}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {optsError && <p className="text-red-500">{optsError}</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        {field("name", { required: true })}
        {field("address", { required: true })}
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-muted-foreground">Category on the directories</span>
          <input
            className={input}
            value={f.category}
            onChange={set("category")}
            list="citation-categories"
            required
            minLength={2}
            maxLength={60}
            placeholder={`Pick one or type your own${b.category ? ` (Google: ${b.category})` : ""}`}
          />
          <datalist id="citation-categories">
            {opts?.categories
              .slice()
              .sort(byName)
              .map((c) => <option key={c.slug} value={c.name} />)}
          </datalist>
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-muted-foreground">City on the directories</span>
          <select className={`${input} cursor-pointer`} value={f.city} onChange={set("city")} required disabled={!opts}>
            <option value="">{opts ? "Choose a city" : "Loading…"}</option>
            {cities.map((c) => (
              <option key={c.slug} value={c.slug}>
                {c.name}
                {c.state ? `, ${c.state}` : ""}
              </option>
            ))}
            <option value={OTHER}>Another city: type it in</option>
          </select>
          {f.city === OTHER && (
            <>
              <input
                className={`${input} mt-2`}
                value={newCity.name}
                onChange={(e) => setNewCity((c) => ({ ...c, name: e.target.value }))}
                required
                minLength={2}
                maxLength={60}
                placeholder="The city's name"
                aria-label="City name"
              />
              <div className="mt-2 grid grid-cols-2 gap-2">
                <input
                  className={input}
                  value={newCity.country}
                  onChange={(e) => setNewCity((c) => ({ ...c, country: e.target.value }))}
                  required
                  pattern="[A-Za-z]{2}"
                  maxLength={2}
                  placeholder="Country code (US)"
                  aria-label="Country code"
                  title="Two letters, like US or IN"
                />
                <input
                  className={input}
                  value={newCity.state}
                  onChange={(e) => setNewCity((c) => ({ ...c, state: e.target.value }))}
                  maxLength={60}
                  placeholder="State (optional)"
                  aria-label="State"
                />
              </div>
              <span className="mt-1 block text-xs text-muted-foreground">Not one of the directories&apos; cities yet: it&apos;s added to them when the business is published.</span>
            </>
          )}
        </label>
        {field("contact_name", { placeholder: "The owner's full name" })}
        {field("email", { type: "email", placeholder: "owner@business.com" })}
        {field("phone")}
        {field("website")}
        <label className="block sm:col-span-2">
          <span className="mb-1 block text-xs font-medium text-muted-foreground">Description (optional)</span>
          <textarea className={`${input} h-20 py-2`} value={f.description} onChange={set("description")} maxLength={1000} />
        </label>
      </div>
      {short && <p className="text-amber-600 dark:text-amber-400">Only {opts!.max_cites} directories can take a new business right now. Try again later.</p>}
      {error && <p className="text-red-500">{error}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={() => setOpen(false)} className="h-9 rounded-lg px-3 font-medium text-muted-foreground hover:bg-muted">
          Cancel
        </button>
        <button
          type="submit"
          disabled={sending || !opts || short}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand px-4 font-semibold text-white hover:bg-brand-deep disabled:opacity-60"
        >
          {sending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Send className="h-4 w-4" aria-hidden />} Publish on {COUNT} directories
        </button>
      </div>
    </form>
  )
}
