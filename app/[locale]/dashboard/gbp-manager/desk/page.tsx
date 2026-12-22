"use client"

import { useCallback, useEffect, useState, type FormEvent } from "react"
import Link from "next/link"
import { ArrowLeft, ExternalLink, Inbox, Pencil, Plus, RefreshCw, Sparkles, Trash2 } from "lucide-react"
import { useAuth } from "@/lib/auth"
import { api, errorReason } from "@/lib/api"
import { BASE, day } from "@/lib/gbp-manager"
import { CopyButton } from "@/components/gmb/business-form"
import { ErrorLine, Loading, Spin, Stars, btn, btnPrimary, card, input, label, textarea } from "@/components/gbp-manager/ui"

// Review desk: clients who haven't given Google access. Their reviews are read every day from the Maps link; the team
// copies the AI reply to the client and moves each review along: sent to the client, approved by them, posted.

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
  todo: number
  checking: boolean
}
type DeskReview = {
  id: string
  businessId: string
  authorName: string | null
  rating: number | null
  text: string | null
  postedAt: string | null
  ownerAnswer: string | null
  reply: string | null
  status: Status
  statusAt: string | null
  business: { clientName: string; name: string; city: string | null; mapsUrl: string | null }
}

const STEPS: { key: Status; label: string }[] = [
  { key: "NEW", label: "To do" },
  { key: "SENT", label: "Sent to client" },
  { key: "APPROVED", label: "Approved by client" },
  { key: "POSTED", label: "Posted" },
]
const WEEK = 7 * 24 * 60 * 60 * 1000
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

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
  const [reviews, setReviews] = useState<DeskReview[] | null>(null)
  const [counts, setCounts] = useState<Partial<Record<Status, number>>>({})
  const [tab, setTab] = useState<Status>("NEW")
  const [only, setOnly] = useState("")
  const [error, setError] = useState("")

  const load = useCallback(async () => {
    try {
      const [b, r] = await Promise.all([
        api.get<DeskBusiness[]>(`${BASE}/desk`),
        api.get<{ reviews: DeskReview[]; counts: Partial<Record<Status, number>> }>(`${BASE}/desk-reviews`, { query: { status: tab, businessId: only || undefined } }),
      ])
      setBusinesses(b)
      setReviews(r.reviews)
      setCounts(r.counts)
    } catch (e) {
      setError(errorReason(e, "The review desk couldn't be loaded."))
      setBusinesses((b) => b ?? [])
      setReviews((r) => r ?? [])
    }
  }, [tab, only])

  useEffect(() => {
    if (user?.inhouse) void load()
  }, [user?.inhouse, load])

  // While a business is being read, look again every few seconds.
  const busy = businesses?.some((b) => b.checking)
  useEffect(() => {
    if (!busy) return
    const t = setInterval(() => void load(), 5000)
    return () => clearInterval(t)
  }, [busy, load])

  if (loading) return null
  if (!user?.inhouse) {
    return (
      <div className="page">
        <p className="text-[13px] text-muted-foreground">This page isn&apos;t available for this account.</p>
      </div>
    )
  }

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
            For clients who haven&apos;t given Google access. Add their Google Maps link and their new reviews show up here every day with an AI reply.
            Copy it to the client, then mark it sent, approved and posted.
          </div>
        </div>
      </div>

      <div className="mb-4">
        <ErrorLine>{error}</ErrorLine>
      </div>

      <AddForm onAdded={load} />

      <section className={card + " mb-4"}>
        <h2 className="mb-2 text-[15px] font-semibold">Clients</h2>
        {!businesses ? (
          <Loading />
        ) : businesses.length === 0 ? (
          <p className="text-[13px] text-muted-foreground">None yet. Paste a client&apos;s Google Maps link above.</p>
        ) : (
          <ul className="divide-y divide-border">
            {businesses.map((b) => (
              <ClientRow key={b.id} b={b} active={only === b.id} onPick={() => setOnly(only === b.id ? "" : b.id)} onChanged={load} onError={setError} />
            ))}
          </ul>
        )}
      </section>

      <div className="mb-3 flex flex-wrap items-center gap-1.5" role="tablist">
        {STEPS.map((s) => (
          <button
            key={s.key}
            type="button"
            role="tab"
            aria-selected={tab === s.key}
            onClick={() => setTab(s.key)}
            className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${tab === s.key ? "border-brand bg-brand text-white" : "border-border bg-card hover:bg-muted"}`}
          >
            {s.label} ({counts[s.key] ?? 0})
          </button>
        ))}
        {only && (
          <button type="button" onClick={() => setOnly("")} className="ml-1 text-xs font-medium text-brand hover:underline">
            Showing {businesses?.find((b) => b.id === only)?.clientName ?? "one client"} only · show all
          </button>
        )}
      </div>

      <div className="space-y-3">
        {!reviews ? (
          <Loading />
        ) : reviews.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-border bg-card px-4 py-6 text-center text-sm text-muted-foreground">
            {tab === "NEW" ? "Nothing to do: no reviews are waiting for a reply." : "No reviews here."}
          </p>
        ) : (
          reviews.map((r) => <ReviewCard key={r.id} r={r} onChanged={load} />)
        )}
      </div>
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
      // Google's listing can take up to a minute the first time: ask until it's in.
      for (let i = 0; i < 60; i++) {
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

function ClientRow({ b, active, onPick, onChanged, onError }: { b: DeskBusiness; active: boolean; onPick: () => void; onChanged: () => Promise<void>; onError: (m: string) => void }) {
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
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5 text-[13px]">
      <span className="inline-flex items-center gap-1">
        <b className="font-semibold">{b.clientName}</b>
        <button type="button" onClick={rename} className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground" aria-label={`Rename ${b.clientName}`}>
          <Pencil className="h-3.5 w-3.5" aria-hidden />
        </button>
      </span>
      <span className="text-muted-foreground">
        {b.name}
        {b.city && ` · ${b.city}`}
      </span>
      {b.rating != null && (
        <span className="text-muted-foreground">
          ★ {b.rating.toFixed(1)}
          {b.reviewCount != null && ` (${b.reviewCount})`}
        </span>
      )}
      <button type="button" onClick={onPick} className={`rounded-full px-2 py-0.5 text-xs font-medium ${b.todo ? "bg-brand/10 text-brand" : "bg-muted text-muted-foreground"} ${active ? "ring-2 ring-brand" : ""}`}>
        {b.todo} to do
      </button>
      <span className="text-xs text-muted-foreground">
        {b.checking ? (
          <span className="inline-flex items-center gap-1">
            <Spin on /> Reading reviews…
          </span>
        ) : !b.checkedAt ? (
          "Not read yet: use Check now"
        ) : b.checkError ? (
          <span className="text-red-600 dark:text-red-400">{b.checkError}</span>
        ) : (
          `Checked ${day(b.checkedAt)}`
        )}
      </span>
      <span className="ml-auto flex gap-2">
        {b.mapsUrl && (
          <a href={b.mapsUrl} target="_blank" rel="noreferrer" className={btn} aria-label={`${b.name} on Google Maps`}>
            <ExternalLink className="h-4 w-4" aria-hidden />
          </a>
        )}
        <button type="button" className={btn} onClick={check} disabled={b.checking}>
          <RefreshCw className="h-4 w-4" aria-hidden /> Check now
        </button>
        <button type="button" className={btn} onClick={remove} aria-label={`Remove ${b.name}`}>
          <Trash2 className="h-4 w-4" aria-hidden />
        </button>
      </span>
    </li>
  )
}

function ReviewCard({ r, onChanged }: { r: DeskReview; onChanged: () => Promise<void> }) {
  const [reply, setReply] = useState(r.reply ?? "")
  const [busy, setBusy] = useState<"" | "draft" | Status>("")
  const [error, setError] = useState("")
  const fresh = r.status === "NEW" && r.postedAt && Date.now() - new Date(r.postedAt).getTime() < WEEK

  useEffect(() => setReply(r.reply ?? ""), [r.reply])

  const save = async () => {
    if (reply === (r.reply ?? "")) return
    try {
      await api.patch(`${BASE}/desk-reviews/${r.id}`, { reply })
    } catch (e) {
      setError(errorReason(e, "The reply couldn't be saved."))
    }
  }
  const draft = async () => {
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
  const move = async (status: Status) => {
    setBusy(status)
    setError("")
    try {
      await api.patch(`${BASE}/desk-reviews/${r.id}`, { status, reply })
      await onChanged()
    } catch (e) {
      setError(errorReason(e, "The status couldn't be changed."))
      setBusy("")
    }
  }

  return (
    <article className={card}>
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]">
        <b className="font-semibold">{r.business.clientName}</b>
        <span className="text-muted-foreground">{r.business.name}</span>
        {r.rating != null && <Stars n={r.rating} />}
        <span className="font-medium">{r.authorName ?? "A Google user"}</span>
        <span className="text-xs text-muted-foreground">{r.postedAt ? day(r.postedAt) : ""}</span>
        {fresh && <span className="rounded bg-brand px-1.5 py-px text-[11px] font-semibold text-white">New</span>}
        {r.business.mapsUrl && (
          <a href={r.business.mapsUrl} target="_blank" rel="noreferrer" className="ml-auto inline-flex items-center gap-1 text-xs font-medium text-brand hover:underline">
            <ExternalLink className="h-3.5 w-3.5" aria-hidden /> On Google
          </a>
        )}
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
            <CopyButton text={forClient(r, reply)} label="Copy for client" />
            <CopyButton text={reply} label="Copy reply only" />
            <button type="button" onClick={draft} disabled={!!busy} className="inline-flex items-center gap-1.5 text-xs font-medium text-brand hover:underline disabled:opacity-60">
              {busy === "draft" ? <Spin on /> : <Sparkles className="h-3.5 w-3.5" aria-hidden />} Rewrite
            </button>
          </div>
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
