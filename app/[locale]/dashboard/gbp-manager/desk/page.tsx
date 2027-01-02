"use client"

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react"
import Link from "next/link"
import { ArrowLeft, CheckCircle2, ChevronDown, Download, ExternalLink, ImagePlus, Inbox, Megaphone, Pencil, Plus, RefreshCw, Send, Sparkles, Trash2, X } from "lucide-react"
import { useAuth } from "@/lib/auth"
import { api, errorReason } from "@/lib/api"
import { ACTIONS, ACTION_LABEL, BASE, THEMES, THEME_LABEL, day, type Action, type Theme } from "@/lib/gbp-manager"
import { postImageUrl } from "@/lib/report-builder"
import { CopyButton } from "@/components/gmb/business-form"
import { ErrorLine, Loading, Spin, Stars, btn, btnPrimary, card, input, label, textarea } from "@/components/gbp-manager/ui"

// Review desk: clients who haven't given Google access. Their reviews and Google posts are read every day from the
// Maps link. Open a client to see them, 5 at a time; copy the AI reply to the client and move each review along:
// sent to the client, approved by them, posted.

type Status = "NEW" | "SENT" | "APPROVED" | "POSTED"
type DeskBusiness = {
  id: string
  clientName: string
  name: string
  category: string | null
  city: string | null
  mapsUrl: string | null
  rating: number | null
  reviewCount: number | null
  checkedAt: string | null
  checkError: string | null
  createdAt: string
  counts: Partial<Record<Status, number>>
  postCount: number
  checking: boolean
  /** Write AI reply for all is running for it. */
  drafting: boolean
  /** Search phrases every AI reply and post for it works in. */
  keywords: string[]
  client: { fiverrUrl: string | null } | null
  /** Also connected in the manager with Google access: replies can be posted from here. */
  canPost: boolean
  /** New reviews to do and Google posts the team hasn't dealt with yet. */
  unseen: { reviews: number; posts: number }
}
/** Connected in the manager but not on the desk: on its way, or why it didn't get there (null: not known). */
type MissingBusiness = { id: string; name: string; city: string; client: { name: string } | null; adding: boolean; error: string | null }
type DeskReview = {
  id: string
  businessId: string
  authorName: string | null
  rating: number | null
  text: string | null
  postedAt: string | null
  ownerAnswer: string | null
  reviewUrl: string | null
  seenAt: string | null
  reply: string | null
  status: Status
  statusAt: string | null
  business: { clientName: string; name: string; city: string | null; mapsUrl: string | null; client: { fiverrUrl: string | null } | null }
}
/** AI overview: what a client's reviews say, and a message for Fiverr pitching the help they call for. */
type Overview = { summary: string; praise: string[]; complaints: string[]; pitch: string }
type GooglePost = { publishedAt: string | null; text: string | null; url: string | null; image: string | null; links: { title: string | null; url: string }[]; unseen: boolean }

const STEPS: { key: Status; label: string }[] = [
  { key: "NEW", label: "To do" },
  { key: "SENT", label: "Sent to client" },
  { key: "APPROVED", label: "Approved by client" },
  { key: "POSTED", label: "Posted" },
]
const PAGE = 5
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const stepLabel = (s: Status) => STEPS.find((x) => x.key === s)!.label

/** What the client gets on WhatsApp or email: the review, then the reply to approve. */
function forClient(r: DeskReview, reply: string) {
  const stars = r.rating ? `${"★".repeat(r.rating)}${"☆".repeat(5 - r.rating)} ` : ""
  return [
    `New Google review for ${r.business.name}`,
    `${stars}${r.authorName ?? "A Google user"}${r.postedAt ? `, ${day(r.postedAt)}` : ""}`,
    r.text ? `"${r.text}"` : "(stars only, no comment)",
    "",
    "Our suggested reply:",
    reply,
  ].join("\n")
}

export default function ReviewDeskPage() {
  const { user, loading } = useAuth()
  const [businesses, setBusinesses] = useState<DeskBusiness[] | null>(null)
  const [missing, setMissing] = useState<MissingBusiness[]>([])
  const [tab, setTab] = useState<Status>("NEW")
  const [q, setQ] = useState("")
  const [open, setOpen] = useState<Set<string>>(new Set())
  const [error, setError] = useState("")

  const load = useCallback(async () => {
    // Extra: an API older than this page doesn't have it.
    void api.get<MissingBusiness[]>(`${BASE}/desk/missing`).then(setMissing, () => setMissing([]))
    try {
      setBusinesses(await api.get<DeskBusiness[]>(`${BASE}/desk`))
    } catch (e) {
      setError(errorReason(e, "The review desk couldn't be loaded."))
      setBusinesses((b) => b ?? [])
    }
  }, [])

  useEffect(() => {
    if (user?.inhouse) void load()
  }, [user?.inhouse, load])

  const addMissing = async () => {
    setError("")
    try {
      await api.post(`${BASE}/desk/missing`, {})
      await load()
    } catch (e) {
      setError(errorReason(e, "The businesses couldn't be added."))
    }
  }

  // While a business is being added, read or its replies written, look again every few seconds.
  const adding = missing.filter((m) => m.adding).length
  const busy = adding > 0 || businesses?.some((b) => b.checking || b.drafting)
  useEffect(() => {
    if (!busy) return
    const t = setInterval(() => void load(), 5000)
    return () => clearInterval(t)
  }, [busy, load])

  const toggle = (id: string) =>
    setOpen((s) => {
      const next = new Set(s)
      if (!next.delete(id)) next.add(id)
      return next
    })

  if (loading) return null
  if (!user?.inhouse) {
    return (
      <div className="page">
        <p className="text-[13px] text-muted-foreground">This page isn&apos;t available for this account.</p>
      </div>
    )
  }

  // Clients with the most reviews in the chosen status first, then by name; the search matches either name or the city.
  const needle = q.trim().toLowerCase()
  const shown = [...(businesses ?? [])]
    .sort((a, z) => (z.counts[tab] ?? 0) - (a.counts[tab] ?? 0) || a.clientName.localeCompare(z.clientName))
    .filter((b) => !needle || `${b.clientName} ${b.name} ${b.city ?? ""}`.toLowerCase().includes(needle))
  const total = (s: Status) => (businesses ?? []).reduce((n, b) => n + (b.counts[s] ?? 0), 0)

  return (
    <div className="page">
      <Link href="/dashboard/gbp-manager" className="mb-3 inline-flex items-center gap-1 text-[13px] text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-4 w-4" aria-hidden /> Business Profile Manager
      </Link>
      <div className="page-h">
        <div>
          <h1 className="flex items-center gap-2">
            <Inbox className="h-6 w-6 text-brand" aria-hidden /> Review desk
          </h1>
          <div className="sub">
            For clients who haven&apos;t given Google access. Add their Google Maps link: their unanswered reviews from the last 30 days, then every new
            one (with an AI reply), and their new Google posts are picked up every day. Open a client, copy the reply to the client, then mark it sent,
            approved and posted.
          </div>
        </div>
      </div>

      <div className="mb-4">
        <ErrorLine>{error}</ErrorLine>
      </div>

      <AddForm onAdded={load} />

      {missing.length > 0 && (
        <section className={card + " mb-4"}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[15px] font-semibold">
              {missing.length} connected business{missing.length === 1 ? " isn't" : "es aren't"} on the desk
            </h2>
            <button type="button" className={btn} onClick={addMissing} disabled={adding === missing.length}>
              {adding ? <Spin on /> : <Plus className="h-4 w-4" aria-hidden />} {adding ? `Adding ${adding}…` : "Add to the desk"}
            </button>
          </div>
          <ul className="mt-2 max-h-60 divide-y divide-border overflow-y-auto" data-lenis-prevent>
            {missing.map((m) => (
              <li key={m.id} className="py-2 text-[13px]">
                <b className="font-semibold">{m.client?.name ?? "No client"}</b>{" "}
                <span className="text-muted-foreground">
                  {m.name}
                  {m.city && ` · ${m.city}`}
                </span>
                {m.adding ? <span className="text-muted-foreground"> · Adding…</span> : m.error && <span className="text-red-600 dark:text-red-400"> · {m.error}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="mb-3 flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Review status">
        {STEPS.map((s) => (
          <button
            key={s.key}
            type="button"
            role="tab"
            aria-selected={tab === s.key}
            onClick={() => setTab(s.key)}
            className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${tab === s.key ? "border-brand bg-brand text-white" : "border-border bg-card hover:bg-muted"}`}
          >
            {s.label} ({total(s.key)})
          </button>
        ))}
        {(businesses?.length ?? 0) > 5 && (
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search clients" aria-label="Search clients" className={input + " ml-auto h-8 w-56 text-[13px]"} />
        )}
      </div>

      <section className={card}>
        <div className="mb-1 flex flex-wrap items-baseline gap-2">
          <h2 className="text-[15px] font-semibold">Clients{businesses?.length ? ` (${businesses.length})` : ""}</h2>
          {!!businesses?.length && <span className="text-xs text-muted-foreground">{businesses.filter((b) => b.counts.NEW).length} with reviews to do</span>}
        </div>
        {!businesses ? (
          <Loading />
        ) : businesses.length === 0 ? (
          <p className="text-[13px] text-muted-foreground">None yet. Add a client above with their Google Maps link.</p>
        ) : (
          <ul className="divide-y divide-border">
            {shown.map((b) => (
              <ClientItem key={b.id} b={b} tab={tab} open={open.has(b.id)} onToggle={() => toggle(b.id)} onChanged={load} onError={setError} />
            ))}
            {!shown.length && <li className="py-2.5 text-[13px] text-muted-foreground">No client matches “{q}”.</li>}
          </ul>
        )}
      </section>
    </div>
  )
}

function AddForm({ onAdded }: { onAdded: () => Promise<void> }) {
  const [clientName, setClientName] = useState("")
  const [url, setUrl] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const ready = !!clientName.trim() && !!url.trim()

  const add = async (e: FormEvent) => {
    e.preventDefault()
    if (!ready) return
    setBusy(true)
    setError("")
    try {
      // Google's listing usually takes a minute the first time, at most 30 (the server's limit): ask until it's in.
      for (let i = 0; i < 460; i++) {
        const r = await api.post<{ status: "pending" | "ready" }>(`${BASE}/desk`, { url: url.trim(), clientName: clientName.trim() })
        if (r.status === "ready") {
          setUrl("")
          setClientName("")
          await onAdded()
          return
        }
        await sleep(4000)
      }
      setError("Google took too long to find this business. Please try again.")
    } catch (err) {
      setError(errorReason(err, "The business couldn't be added."))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={add} className={card + " mb-4"}>
      <div className="flex flex-wrap items-end gap-2">
        <div className="w-full sm:w-56">
          <label htmlFor="desk-client" className={label}>
            Client name
          </label>
          <input id="desk-client" value={clientName} onChange={(e) => setClientName(e.target.value)} maxLength={80} placeholder="e.g. Delta Express (Rahul)" className={input} />
        </div>
        <div className="min-w-65 flex-1">
          <label htmlFor="desk-url" className={label}>
            Their Google Maps link
          </label>
          <input id="desk-url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://maps.app.goo.gl/… or https://www.google.com/maps/place/…" className={input} />
        </div>
        <button type="submit" disabled={busy || !ready} className={btnPrimary + " h-10 px-4"}>
          {busy ? <Spin on /> : <Plus className="h-4 w-4" aria-hidden />} {busy ? "Finding it on Google…" : "Add client"}
        </button>
      </div>
      <div className="mt-2">
        <ErrorLine>{error}</ErrorLine>
      </div>
    </form>
  )
}

function ClientItem({
  b,
  tab,
  open,
  onToggle,
  onChanged,
  onError,
}: {
  b: DeskBusiness
  tab: Status
  open: boolean
  onToggle: () => void
  onChanged: () => Promise<void>
  onError: (m: string) => void
}) {
  const inTab = b.counts[tab] ?? 0
  const check = async () => {
    try {
      await api.post(`${BASE}/desk/${b.id}/check`, {})
      await onChanged()
    } catch (e) {
      onError(errorReason(e, "The reviews couldn't be checked."))
    }
  }
  const rename = async () => {
    const name = prompt("Client name", b.clientName)?.trim()
    if (!name || name === b.clientName) return
    try {
      await api.patch(`${BASE}/desk/${b.id}`, { clientName: name.slice(0, 80) })
      await onChanged()
    } catch (e) {
      onError(errorReason(e, "The name couldn't be changed."))
    }
  }
  const remove = async () => {
    if (!confirm(`Remove ${b.clientName} (${b.name}) from the review desk? Its reviews and replies here go too. Nothing changes on Google.`)) return
    try {
      await api.delete(`${BASE}/desk/${b.id}`)
      await onChanged()
    } catch (e) {
      onError(errorReason(e, "The business couldn't be removed."))
    }
  }

  return (
    <li className="py-1">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5 text-[13px]">
        <button type="button" onClick={onToggle} aria-expanded={open} className="flex min-w-[min(100%,26rem)] flex-1 items-center gap-2 rounded-lg py-1 text-left hover:text-brand">
          <ChevronDown className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform ${open ? "" : "-rotate-90"}`} aria-hidden />
          <b className="font-semibold">{b.clientName}</b>
          <span className="truncate text-muted-foreground">
            {b.name}
            {b.city && ` · ${b.city}`}
            {b.rating != null && ` · ★ ${b.rating.toFixed(1)}${b.reviewCount != null ? ` (${b.reviewCount})` : ""}`}
          </span>
          <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${inTab ? "bg-brand/10 text-brand" : "bg-muted text-muted-foreground"}`}>
            {inTab} {stepLabel(tab).toLowerCase()}
          </span>
          {b.unseen.reviews + b.unseen.posts > 0 && (
            <span className="shrink-0 rounded-full bg-red-600 px-2 py-0.5 text-xs font-semibold text-white">{b.unseen.reviews + b.unseen.posts} new</span>
          )}
        </button>
        <span className="text-xs text-muted-foreground">
          {b.checking ? (
            <span className="inline-flex items-center gap-1">
              <Spin on /> Reading Google…
            </span>
          ) : b.drafting ? (
            <span className="inline-flex items-center gap-1">
              <Spin on /> Writing replies…
            </span>
          ) : !b.checkedAt ? (
            "Not read yet: use Check now"
          ) : b.checkError ? (
            <span className="text-red-600 dark:text-red-400">{b.checkError}</span>
          ) : (
            `Added ${day(b.createdAt)} · checked ${day(b.checkedAt)}`
          )}
        </span>
        <span className="flex flex-wrap gap-1.5">
          <button type="button" className={btn + " px-2.5"} onClick={rename} aria-label={`Rename ${b.clientName}`}>
            <Pencil className="h-4 w-4" aria-hidden />
          </button>
          {b.mapsUrl && (
            <a href={b.mapsUrl} target="_blank" rel="noreferrer" className={btn + " px-2.5"} aria-label={`${b.name} on Google Maps`}>
              <ExternalLink className="h-4 w-4" aria-hidden />
            </a>
          )}
          {b.client?.fiverrUrl && (
            <a href={b.client.fiverrUrl} target="_blank" rel="noreferrer" className={btn} aria-label={`${b.clientName} on Fiverr`}>
              <ExternalLink className="h-4 w-4" aria-hidden /> Fiverr
            </a>
          )}
          <button type="button" className={btn} onClick={check} disabled={b.checking}>
            <RefreshCw className="h-4 w-4" aria-hidden /> Check now
          </button>
          <button type="button" className={btn + " px-2.5"} onClick={remove} aria-label={`Remove ${b.clientName}`}>
            <Trash2 className="h-4 w-4" aria-hidden />
          </button>
        </span>
      </div>
      {open && <ClientPanel b={b} tab={tab} onChanged={onChanged} />}
    </li>
  )
}

/** One client's keywords, then its reviews in the chosen status or its Google posts: 5 at a time. */
function ClientPanel({ b, tab, onChanged }: { b: DeskBusiness; tab: Status; onChanged: () => Promise<void> }) {
  const [view, setView] = useState<"reviews" | "posts">("reviews")
  const saved = (b.keywords ?? []).join(", ") // none from an API older than this page
  const [keywords, setKeywords] = useState(saved)
  const [busy, setBusy] = useState<"" | "keywords" | "download" | "drafts" | "overview">("")
  const [error, setError] = useState("")
  const [overview, setOverview] = useState<Overview | null>(null)
  useEffect(() => setKeywords(saved), [saved])
  const typed = keywords.split(",").map((k) => k.trim()).filter(Boolean)
  const dirty = typed.join(", ") !== saved

  /** Saves the keywords if they were changed, so whatever the AI writes next uses them. */
  const saveKeywords = async () => {
    if (!dirty) return
    await api.patch(`${BASE}/desk/${b.id}`, { keywords: typed })
    await onChanged()
  }
  const run = async (what: "keywords" | "download" | "drafts" | "overview", fn: () => Promise<unknown>, fail: string) => {
    setBusy(what)
    setError("")
    try {
      await fn()
    } catch (e) {
      setError(errorReason(e, fail))
    } finally {
      setBusy("")
    }
  }
  // Writes in the background: the row says "Writing replies…" and the list reads again when it's done.
  const writeAll = () =>
    run(
      "drafts",
      async () => {
        await saveKeywords()
        await api.post(`${BASE}/desk/${b.id}/drafts`, {})
        await onChanged()
      },
      "The replies couldn't be written.",
    )
  // One AI call a click; nothing is stored.
  const writeOverview = () =>
    run("overview", async () => setOverview(await api.post<Overview>(`${BASE}/desk/${b.id}/overview`, {})), "The overview couldn't be written.")
  const download = () =>
    run(
      "download",
      async () => {
        const { reviews } = await api.get<{ reviews: DeskReview[] }>(`${BASE}/desk/${b.id}/reviews`, { query: { status: tab, take: 500 } })
        const { downloadReviewsPdf } = await import("@/lib/review-desk-pdf")
        downloadReviewsPdf({
          fileName: `${b.clientName} - ${stepLabel(tab).toLowerCase()} reviews.pdf`,
          title: b.clientName,
          subtitle: [b.name !== b.clientName && b.name, b.city, stepLabel(tab), `${reviews.length} review${reviews.length === 1 ? "" : "s"}`, day(new Date().toISOString())].filter(Boolean).join(" · "),
          reviews: reviews.map((r) => ({
            author: r.authorName ?? "A Google user",
            date: r.postedAt ? day(r.postedAt) : "",
            rating: r.rating,
            text: r.text,
            reply: r.reply,
            url: r.reviewUrl ?? r.business.mapsUrl,
          })),
        })
      },
      "The reviews couldn't be downloaded.",
    )

  return (
    <div className="mb-3 ml-6 rounded-xl border border-border bg-muted/30 p-3">
      <form
        className="mb-3"
        onSubmit={(e) => {
          e.preventDefault()
          void run("keywords", saveKeywords, "The keywords couldn't be saved.")
        }}
      >
        <label htmlFor={`kw-${b.id}`} className={label}>
          Keywords: every AI reply and Google post for this client works them in (separate with commas)
        </label>
        <div className="flex gap-2">
          <input
            id={`kw-${b.id}`}
            value={keywords}
            onChange={(e) => setKeywords(e.target.value)}
            placeholder="e.g. nail salon in Orlando, gel manicure"
            className={input + " h-9 flex-1 text-[13px]"}
          />
          <button type="submit" className={btn} disabled={!dirty || !!busy}>
            <Spin on={busy === "keywords"} /> Save
          </button>
        </div>
      </form>
      <div className="mb-3 flex flex-wrap items-center gap-1.5">
        <div className="flex gap-1.5" role="tablist" aria-label={`${b.clientName}: reviews or posts`}>
          {(
            [
              ["reviews", `Reviews: ${stepLabel(tab).toLowerCase()} (${b.counts[tab] ?? 0})`],
              ["posts", `Google posts (${b.postCount})${b.unseen.posts ? ` · ${b.unseen.posts} new` : ""}`],
            ] as const
          ).map(([key, text]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={view === key}
              onClick={() => setView(key)}
              className={`rounded-lg px-2.5 py-1 text-xs font-medium ${view === key ? "bg-card shadow-sm ring-1 ring-border" : "text-muted-foreground hover:text-foreground"}`}
            >
              {text}
            </button>
          ))}
        </div>
        {view === "reviews" && (
          <span className="ml-auto flex gap-1.5">
            {tab === "NEW" && (
              <button
                type="button"
                className={btn}
                onClick={() => void writeAll()}
                disabled={!!busy || b.drafting || !b.counts.NEW}
                title="Writes a reply with the keywords for every review to do. Replies you've edited or copied are kept."
              >
                {busy === "drafts" || b.drafting ? <Spin on /> : <Sparkles className="h-4 w-4 text-brand" aria-hidden />}
                {b.drafting ? "Writing replies…" : "Write AI reply for all"}
              </button>
            )}
            <button
              type="button"
              className={btn}
              onClick={() => void writeOverview()}
              disabled={!!busy}
              title="What this client's reviews say, with a message for Fiverr pitching what would help them"
            >
              {busy === "overview" ? <Spin on /> : <Sparkles className="h-4 w-4 text-brand" aria-hidden />} {overview ? "Write overview again" : "AI overview"}
            </button>
            <button type="button" className={btn} onClick={() => void download()} disabled={!!busy || !b.counts[tab]}>
              {busy === "download" ? <Spin on /> : <Download className="h-4 w-4" aria-hidden />} Download PDF
            </button>
          </span>
        )}
      </div>
      <div className="mb-2">
        <ErrorLine>{error}</ErrorLine>
      </div>
      {view === "reviews" && overview && <OverviewBox b={b} overview={overview} onClose={() => setOverview(null)} />}
      {view === "reviews" ? <ReviewList b={b} tab={tab} onChanged={onChanged} /> : <PostList b={b} onChanged={onChanged} saveKeywords={saveKeywords} />}
    </div>
  )
}

/** The AI overview: what customers say, for the team, and the Fiverr message, editable before it's copied. */
function OverviewBox({ b, overview, onClose }: { b: DeskBusiness; overview: Overview; onClose: () => void }) {
  const [pitch, setPitch] = useState(overview.pitch)
  useEffect(() => setPitch(overview.pitch), [overview.pitch])
  const points = (title: string, items: string[]) =>
    items.length > 0 && (
      <div>
        <div className="text-xs font-medium text-muted-foreground">{title}</div>
        <ul className="list-disc pl-4">
          {items.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
      </div>
    )
  return (
    <section className="mb-3 rounded-xl border border-border bg-card p-3 text-[13px]" aria-label={`AI overview of ${b.clientName}'s reviews`}>
      <div className="mb-1.5 flex items-center gap-2">
        <Sparkles className="h-4 w-4 text-brand" aria-hidden />
        <span className="font-semibold">AI overview of the reviews</span>
        <button type="button" onClick={onClose} className="ml-auto rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground" aria-label="Close the overview">
          <X className="h-4 w-4" aria-hidden />
        </button>
      </div>
      <p className="leading-relaxed">{overview.summary}</p>
      <div className="mt-2 grid gap-2 sm:grid-cols-2">
        {points("Customers like", overview.praise)}
        {points("They complain about", overview.complaints)}
      </div>
      <label htmlFor={`pitch-${b.id}`} className={label + " mt-3"}>
        Message for Fiverr
      </label>
      <textarea id={`pitch-${b.id}`} value={pitch} onChange={(e) => setPitch(e.target.value)} rows={5} className={textarea + " text-[13px] leading-relaxed"} />
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
        <CopyButton text={pitch} label="Copy for Fiverr" />
        {b.client?.fiverrUrl && (
          <a href={b.client.fiverrUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-medium text-brand hover:underline">
            <ExternalLink className="h-3.5 w-3.5" aria-hidden /> Client on Fiverr
          </a>
        )}
      </div>
    </section>
  )
}

/** A list read 5 at a time from `path` (its items under `key`); read again from the start when `reset` changes. */
function usePaged<T>(path: string, key: "reviews" | "posts", status: Status | null, reset: string) {
  const [items, setItems] = useState<T[] | null>(null)
  const [total, setTotal] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")

  const fetchPage = useCallback(
    async (skip: number) => {
      setBusy(true)
      setError("")
      try {
        const r = await api.get<{ total: number } & Partial<Record<"reviews" | "posts", T[]>>>(path, { query: { status: status ?? undefined, skip, take: PAGE } })
        const page = r[key] ?? []
        setItems((old) => (skip ? [...(old ?? []), ...page] : page))
        setTotal(r.total)
      } catch (e) {
        setError(errorReason(e, "This couldn't be loaded."))
        setItems((old) => old ?? [])
      } finally {
        setBusy(false)
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `reset` names when to read from the start again
    [path, key, status, reset],
  )

  useEffect(() => void fetchPage(0), [fetchPage])

  /** Take one out: it moved to another status. */
  const drop = (pick: (t: T) => boolean) => {
    setItems((old) => old?.filter((t) => !pick(t)) ?? old)
    setTotal((n) => Math.max(0, n - 1))
  }
  return { items, total, busy, error, more: () => fetchPage(items?.length ?? 0), drop }
}

function MoreButton({ shown, total, busy, onClick }: { shown: number; total: number; busy: boolean; onClick: () => void }) {
  if (shown >= total) return null
  return (
    <button type="button" onClick={onClick} disabled={busy} className={btn + " w-full"}>
      {busy ? <Spin on /> : <ChevronDown className="h-4 w-4" aria-hidden />} Show more ({total - shown} more)
    </button>
  )
}

function ReviewList({ b, tab, onChanged }: { b: DeskBusiness; tab: Status; onChanged: () => Promise<void> }) {
  // Read again after a check, and when Write AI reply for all starts and ends.
  const list = usePaged<DeskReview>(`${BASE}/desk/${b.id}/reviews`, "reviews", tab, `${b.checkedAt}|${b.drafting}`)
  if (!list.items) return <Loading />
  return (
    <div className="space-y-3">
      <ErrorLine>{list.error}</ErrorLine>
      {list.items.length === 0 ? (
        <p className="py-2 text-center text-[13px] text-muted-foreground">
          {tab === "NEW" ? `No reviews waiting for a reply (since 30 days before ${day(b.createdAt)}).` : `No reviews ${stepLabel(tab).toLowerCase()}.`}
        </p>
      ) : (
        list.items.map((r) => (
          <ReviewCard
            key={r.id}
            r={r}
            canPost={b.canPost}
            onMoved={() => {
              list.drop((x) => x.id === r.id)
              void onChanged()
            }}
          />
        ))
      )}
      <MoreButton shown={list.items.length} total={list.total} busy={list.busy} onClick={() => void list.more()} />
    </div>
  )
}

function PostList({ b, onChanged, saveKeywords }: { b: DeskBusiness; onChanged: () => Promise<void>; saveKeywords: () => Promise<void> }) {
  const list = usePaged<GooglePost>(`${BASE}/desk/${b.id}/posts`, "posts", null, b.checkedAt ?? "")
  const [creating, setCreating] = useState(false)
  const hasNew = !!b.unseen.posts
  // Opening the posts is all there is to do with them: they stop counting as new (the New marks stay for this look).
  useEffect(() => {
    if (!hasNew) return
    api.post(`${BASE}/desk/${b.id}/posts/seen`, {}).then(onChanged, () => undefined)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per opening
  }, [b.id])
  if (!list.items) return <Loading />
  return (
    <div className="space-y-3">
      {creating ? (
        <PostComposer b={b} saveKeywords={saveKeywords} onClose={() => setCreating(false)} />
      ) : (
        <button type="button" className={btn} onClick={() => setCreating(true)}>
          <Megaphone className="h-4 w-4 text-brand" aria-hidden /> Create Google post
        </button>
      )}
      <ErrorLine>{list.error}</ErrorLine>
      {list.items.length === 0 ? (
        <p className="py-2 text-center text-[13px] text-muted-foreground">{b.checkedAt ? `No new Google posts since ${day(b.createdAt)}.` : "Not read yet."}</p>
      ) : (
        list.items.map((p, i) => (
          <article key={`${p.publishedAt}-${i}`} className={card + " flex gap-3"}>
            {p.image && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={p.image} alt="" loading="lazy" referrerPolicy="no-referrer" className="h-20 w-20 shrink-0 rounded-lg object-cover" />
            )}
            <div className="min-w-0 flex-1 text-[13px]">
              <div className="mb-1 flex flex-wrap items-center gap-x-3 text-xs text-muted-foreground">
                <span>{p.publishedAt ? day(p.publishedAt) : "Date not shown"}</span>
                {p.unseen && <span className="rounded bg-brand px-1.5 py-px text-[11px] font-semibold text-white">New</span>}
                {p.url && (
                  <a href={p.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-brand hover:underline">
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden /> On Google
                  </a>
                )}
              </div>
              {p.text ? <p className="whitespace-pre-line leading-relaxed">{p.text}</p> : <p className="italic text-muted-foreground">A photo with no text.</p>}
            </div>
          </article>
        ))
      )}
      <MoreButton shown={list.items.length} total={list.total} busy={list.busy} onClick={() => void list.more()} />
    </div>
  )
}

/** A Google post for the client, written by the AI with its keywords and an AI photo: posted from here with Google access, else copied to them. */
function PostComposer({ b, saveKeywords, onClose }: { b: DeskBusiness; saveKeywords: () => Promise<void>; onClose: () => void }) {
  const [theme, setTheme] = useState<Theme>("UPDATE")
  const [action, setAction] = useState<Action>("CALL")
  const [details, setDetails] = useState("")
  const [draft, setDraft] = useState<{ post: string; imageConcept: string; keyword: string | null } | null>(null)
  const [scene, setScene] = useState("")
  const [photo, setPhoto] = useState<string | null>(null)
  const [busy, setBusy] = useState<"" | "write" | "photo" | "post">("")
  const [confirming, setConfirming] = useState(false)
  const [posted, setPosted] = useState(false)
  const [error, setError] = useState("")
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => void (alive.current = false)
  }, [])
  const select = "h-10 w-full rounded-xl border border-border bg-background px-2 text-sm"

  const write = async () => {
    setBusy("write")
    setError("")
    setConfirming(false)
    try {
      await saveKeywords()
      const d = await api.post<{ post: string; imageConcept: string; keyword: string | null }>(`${BASE}/desk/${b.id}/post-draft`, { theme, details, action })
      setDraft(d)
      setScene(d.imageConcept)
      setPhoto(null)
      setPosted(false)
    } catch (e) {
      setError(errorReason(e, "The AI couldn't write the post."))
    } finally {
      setBusy("")
    }
  }

  // Made in the background, usually within half a minute: ask until it's there.
  const makePhoto = async () => {
    setBusy("photo")
    setError("")
    setConfirming(false)
    try {
      const { id } = await api.post<{ id: string }>(`${BASE}/desk/${b.id}/post-photo`, { scene })
      for (let i = 0; i < 60 && alive.current; i++) {
        await sleep(3000)
        const s = await api.get<{ image: "ready" | "pending" | null; imageError?: string }>(`${BASE}/desk-photos/${id}`)
        if (s.image === "ready") return setPhoto(id)
        if (!s.image) return setError(s.imageError ?? "The photo couldn't be made. Please try again.")
      }
      setError("The photo took too long. Please try again.")
    } catch (e) {
      setError(errorReason(e, "The photo couldn't be made."))
    } finally {
      setBusy("")
    }
  }

  const send = async () => {
    if (!draft) return
    setBusy("post")
    setError("")
    try {
      await api.post(`${BASE}/desk/${b.id}/posts`, { theme, text: draft.post, action, keyword: draft.keyword, imageId: photo ?? undefined })
      setPosted(true)
      setConfirming(false)
    } catch (e) {
      setError(errorReason(e, "The post couldn't be sent to Google."))
    } finally {
      setBusy("")
    }
  }

  return (
    <section className={card + " space-y-3"}>
      <div className="flex items-center justify-between">
        <h3 className="text-[14px] font-semibold">New Google post for {b.clientName}</h3>
        <button type="button" className={btn + " px-2.5"} onClick={onClose} aria-label="Close">
          <X className="h-4 w-4" aria-hidden />
        </button>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor={`theme-${b.id}`} className={label}>
            Kind of post
          </label>
          <select id={`theme-${b.id}`} className={select} value={theme} onChange={(e) => setTheme(e.target.value as Theme)}>
            {THEMES.map((t) => (
              <option key={t} value={t}>
                {THEME_LABEL[t]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor={`action-${b.id}`} className={label}>
            Button
          </label>
          <select id={`action-${b.id}`} className={select} value={action} onChange={(e) => setAction(e.target.value as Action)}>
            {ACTIONS.map((a) => (
              <option key={a} value={a}>
                {ACTION_LABEL[a]}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div>
        <label htmlFor={`details-${b.id}`} className={label}>
          What to say (optional)
        </label>
        <div className="flex gap-2">
          <input id={`details-${b.id}`} className={input + " h-10 flex-1"} placeholder="e.g. New winter nail colours, 20% off gel this week" value={details} maxLength={1000} onChange={(e) => setDetails(e.target.value)} />
          <button type="button" className={btnPrimary + " h-10 px-4"} onClick={write} disabled={!!busy}>
            {busy === "write" ? <Spin on /> : <Sparkles className="h-4 w-4" aria-hidden />} {draft ? "Write again" : "Write with AI"}
          </button>
        </div>
      </div>
      <ErrorLine>{error}</ErrorLine>
      {draft && (
        <div className="space-y-2">
          <textarea className={textarea + " min-h-[140px] text-[13px] leading-relaxed"} value={draft.post} maxLength={1500} onChange={(e) => setDraft({ ...draft, post: e.target.value })} aria-label="Post text" />
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <CopyButton text={draft.post} label="Copy post" />
            {draft.keyword && <span>Written to show up for “{draft.keyword}”</span>}
            <span className="ml-auto">{draft.post.length}/1500</span>
          </div>
          {b.canPost ? (
            <>
              <div>
                <label htmlFor={`scene-${b.id}`} className={label}>
                  Photo (optional): what it should show
                </label>
                <div className="flex gap-2">
                  <input id={`scene-${b.id}`} className={input + " h-10 flex-1"} value={scene} maxLength={300} onChange={(e) => setScene(e.target.value)} />
                  <button type="button" className={btn + " h-10"} onClick={makePhoto} disabled={!!busy || posted || scene.trim().length < 3}>
                    {busy === "photo" ? <Spin on /> : <ImagePlus className="h-4 w-4 text-brand" aria-hidden />} {busy === "photo" ? "Making the photo…" : photo ? "Make another" : "Make AI photo"}
                  </button>
                </div>
              </div>
              {photo && (
                <div className="flex items-end gap-3">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={postImageUrl(photo)} alt={scene} className="w-full max-w-sm rounded-xl border border-border" />
                  {!posted && (
                    <button type="button" className={btn} onClick={() => setPhoto(null)} disabled={!!busy}>
                      <Trash2 className="h-4 w-4" aria-hidden /> Remove photo
                    </button>
                  )}
                </div>
              )}
              {posted ? (
                <div role="status" className="flex flex-wrap items-center gap-2 rounded-xl bg-emerald-50 px-3 py-2 text-[13px] text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300">
                  <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden />
                  <span className="flex-1">Sent to Google. It can take a few minutes to show on the profile.</span>
                  {b.mapsUrl && (
                    <a href={b.mapsUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium underline">
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden /> Check it on Google
                    </a>
                  )}
                </div>
              ) : confirming ? (
                <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-muted/50 px-3 py-2 text-[13px]">
                  <span className="flex-1">Post this on {b.name}&apos;s Google profile{photo ? " with the photo" : " without a photo"}? Everyone will see it.</span>
                  <button type="button" className={btn} onClick={() => setConfirming(false)} disabled={busy === "post"}>
                    Cancel
                  </button>
                  <button type="button" className={btnPrimary + " px-3"} onClick={send} disabled={!!busy || !draft.post.trim()}>
                    <Spin on={busy === "post"} /> Yes, post it
                  </button>
                </div>
              ) : (
                <div className="flex justify-end">
                  <button type="button" className={btnPrimary + " px-3"} onClick={() => setConfirming(true)} disabled={!!busy || !draft.post.trim()}>
                    <Send className="h-4 w-4" aria-hidden /> Post on Google
                  </button>
                </div>
              )}
            </>
          ) : (
            draft.imageConcept && <p className="text-xs text-muted-foreground">Photo idea: {draft.imageConcept}</p>
          )}
        </div>
      )}
    </section>
  )
}

function ReviewCard({ r, canPost, onMoved }: { r: DeskReview; canPost: boolean; onMoved: () => void }) {
  const [reply, setReply] = useState(r.reply ?? "")
  const [busy, setBusy] = useState<"" | "draft" | "post" | Status>("")
  const [confirming, setConfirming] = useState(false)
  // After Post on Google: whether Google shows the reply when read back, and where to see it.
  const [posted, setPosted] = useState<{ confirmed: boolean; url: string } | null>(null)
  // New until the team does anything with it; the server records that on the same actions.
  const [seen, setSeen] = useState(!!r.seenAt)
  const touch = () => {
    if (seen) return
    setSeen(true)
    void api.post(`${BASE}/desk-reviews/${r.id}/seen`, {}).catch(() => undefined)
  }
  const [error, setError] = useState("")
  const fresh = r.status === "NEW" && !seen

  useEffect(() => setReply(r.reply ?? ""), [r.reply])

  const save = async () => {
    if (reply === (r.reply ?? "")) return
    setSeen(true)
    try {
      await api.patch(`${BASE}/desk-reviews/${r.id}`, { reply })
    } catch (e) {
      setError(errorReason(e, "The reply couldn't be saved."))
    }
  }
  const draft = async () => {
    setSeen(true)
    setBusy("draft")
    setError("")
    try {
      const d = await api.post<{ reply: string }>(`${BASE}/desk-reviews/${r.id}/draft`, {})
      setReply(d.reply)
    } catch (e) {
      setError(errorReason(e, "The AI couldn't write a reply."))
    } finally {
      setBusy("")
    }
  }
  const post = async () => {
    setSeen(true)
    setBusy("post")
    setError("")
    try {
      setPosted(await api.post<{ confirmed: boolean; url: string }>(`${BASE}/desk-reviews/${r.id}/post`, { text: reply }))
      setConfirming(false)
    } catch (e) {
      setError(errorReason(e, "The reply couldn't be posted on Google."))
    } finally {
      setBusy("")
    }
  }
  const move = async (status: Status) => {
    setSeen(true)
    setBusy(status)
    setError("")
    try {
      await api.patch(`${BASE}/desk-reviews/${r.id}`, { status, reply })
      onMoved()
    } catch (e) {
      setError(errorReason(e, "The status couldn't be changed."))
      setBusy("")
    }
  }

  return (
    <article className={card}>
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]">
        {r.rating != null && <Stars n={r.rating} />}
        <span className="font-medium">{r.authorName ?? "A Google user"}</span>
        <span className="text-xs text-muted-foreground">{r.postedAt ? day(r.postedAt) : ""}</span>
        {fresh && <span className="rounded bg-brand px-1.5 py-px text-[11px] font-semibold text-white">New</span>}
        <span className="ml-auto flex gap-3">
          {r.business.client?.fiverrUrl && (
            <a href={r.business.client.fiverrUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-medium text-brand hover:underline">
              <ExternalLink className="h-3.5 w-3.5" aria-hidden /> Client on Fiverr
            </a>
          )}
          {(r.reviewUrl || r.business.mapsUrl) && (
            <a href={(r.reviewUrl || r.business.mapsUrl)!} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-medium text-brand hover:underline">
              <ExternalLink className="h-3.5 w-3.5" aria-hidden /> {r.reviewUrl ? "This review on Google" : "On Google"}
            </a>
          )}
        </span>
      </header>
      {r.text ? <p className="mt-2 whitespace-pre-line text-[13px] leading-relaxed">{r.text}</p> : <p className="mt-2 text-xs italic text-muted-foreground">Stars only, no comment.</p>}
      {r.ownerAnswer && (
        <div className="mt-3 rounded-xl bg-muted/60 px-3 py-2 text-[13px]">
          <div className="text-[11px] font-medium text-muted-foreground">Reply on Google</div>
          <p className="whitespace-pre-line">{r.ownerAnswer}</p>
        </div>
      )}

      {reply ? (
        <div className="mt-3 space-y-2">
          <textarea value={reply} onChange={(e) => setReply(e.target.value)} onBlur={save} rows={5} maxLength={4096} className={textarea + " text-[13px] leading-relaxed"} aria-label="Reply" />
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <span onClickCapture={touch} className="contents">
              <CopyButton text={forClient(r, reply)} label="Copy for client" />
              <CopyButton text={reply} label="Copy reply only" />
            </span>
            <button type="button" onClick={draft} disabled={!!busy} className="inline-flex items-center gap-1.5 text-xs font-medium text-brand hover:underline disabled:opacity-60">
              {busy === "draft" ? <Spin on /> : <Sparkles className="h-3.5 w-3.5" aria-hidden />} Rewrite
            </button>
            {canPost && r.status !== "POSTED" && !posted && !confirming && (
              <button type="button" onClick={() => setConfirming(true)} disabled={!!busy || !reply.trim()} className={btnPrimary + " ml-auto px-3"}>
                <Send className="h-4 w-4" aria-hidden /> Post on Google
              </button>
            )}
          </div>
          {confirming && (
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-muted/50 px-3 py-2 text-[13px]">
              <span className="flex-1">Post this reply on Google? Everyone will see it under the review.</span>
              <button type="button" className={btn} onClick={() => setConfirming(false)} disabled={busy === "post"}>
                Cancel
              </button>
              <button type="button" className={btnPrimary + " px-3"} onClick={post} disabled={busy === "post"}>
                <Spin on={busy === "post"} /> Yes, post it
              </button>
            </div>
          )}
          {posted && (
            <div
              role="status"
              className={`flex flex-wrap items-center gap-2 rounded-xl px-3 py-2 text-[13px] ${posted.confirmed ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300" : "bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300"}`}
            >
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden />
              <span className="flex-1">
                {posted.confirmed ? "Posted. Google shows the reply on the review." : "Sent to Google, but it doesn't show the reply yet. It can take a few minutes; check the link."}
              </span>
              <a href={posted.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium underline">
                <ExternalLink className="h-3.5 w-3.5" aria-hidden /> Check it on Google
              </a>
              <button type="button" className={btn} onClick={onMoved}>
                Done
              </button>
            </div>
          )}
        </div>
      ) : (
        <button type="button" onClick={draft} disabled={!!busy} className={btn + " mt-3"}>
          {busy === "draft" ? <Spin on /> : <Sparkles className="h-4 w-4 text-brand" aria-hidden />} {busy === "draft" ? "Writing…" : "Write reply"}
        </button>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-border pt-3">
        <span className="mr-1 text-xs text-muted-foreground">Status:</span>
        {STEPS.map((s) => (
          <button
            key={s.key}
            type="button"
            onClick={() => s.key !== r.status && void move(s.key)}
            disabled={!!busy}
            aria-pressed={s.key === r.status}
            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors disabled:opacity-60 ${s.key === r.status ? "border-brand bg-brand text-white" : "border-border bg-card hover:bg-muted"}`}
          >
            {busy === s.key && <Spin on />} {s.label}
          </button>
        ))}
        {r.statusAt && r.status !== "NEW" && <span className="ml-1 text-xs text-muted-foreground">since {day(r.statusAt)}</span>}
      </div>
      <div className="mt-2">
        <ErrorLine>{error}</ErrorLine>
      </div>
    </article>
  )
}
