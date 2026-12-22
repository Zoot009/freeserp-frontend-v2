"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import { RefreshCw, Sparkles, Trash2 } from "lucide-react"
import { api, errorReason } from "@/lib/api"
import { BASE, STARTERS, bizPath, day, fillTemplate, type Business, type Language, type Review, type ReviewsResponse, type Template } from "@/lib/gbp-manager"
import { ErrorLine, Loading, Notice, Spin, Stars, btn, btnPrimary, card, h2, input, textarea } from "./ui"

type Filter = "unanswered" | "all" | "low"
const FILTER_LABEL: Record<Filter, string> = { unanswered: "No reply", all: "All", low: "3★ or less" }

export function ReviewsTab({ business, language, onChanged }: { business: Business; language: Language; onChanged: () => void }) {
  const [data, setData] = useState<ReviewsResponse | null>(null)
  const [error, setError] = useState("")
  const [filter, setFilter] = useState<Filter>("unanswered")
  const [templates, setTemplates] = useState<Template[]>([])
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [bulk, setBulk] = useState<{ done: number; of: number } | null>(null)
  const [managing, setManaging] = useState(false)

  const load = useCallback(
    (refresh = false) => {
      setError("")
      api.get<ReviewsResponse>(bizPath(business.id, "/reviews"), { query: { refresh: refresh ? 1 : undefined } }).then(
        (r) => {
          setData(r)
          // A draft typed here wins over the stored AI one.
          setDrafts((d) => ({ ...Object.fromEntries(r.reviews.filter((x) => x.aiReplyDraft).map((x) => [x.id, x.aiReplyDraft!])), ...d }))
          if (refresh) onChanged()
        },
        (e) => {
          setError(errorReason(e, "The reviews couldn't be loaded."))
          setData((d) => d ?? { reviews: [], rating: null, reviewCount: 0, reviewUrl: null, problem: null })
        },
      )
    },
    [business.id, onChanged],
  )

  const loadTemplates = useCallback(() => {
    api.get<Template[]>(`${BASE}/templates`).then(setTemplates, () => setTemplates([]))
  }, [])

  useEffect(() => {
    load()
    loadTemplates()
  }, [load, loadTemplates])

  const shown = useMemo(
    () => (data?.reviews ?? []).filter((r) => (filter === "all" ? true : filter === "low" ? r.rating <= 3 : !r.repliedAt)),
    [data, filter],
  )
  const waiting = (data?.reviews ?? []).filter((r) => !r.repliedAt)

  const replyToAll = async () => {
    const todo = waiting.filter((r) => !drafts[r.id]).map((r) => r.id)
    if (!todo.length) return
    setBulk({ done: 0, of: todo.length })
    setError("")
    for (let i = 0; i < todo.length; i += 5) {
      try {
        const r = await api.post<{ drafts: { id: string; draft: string }[] }>(bizPath(business.id, "/reply-drafts"), { ids: todo.slice(i, i + 5), language })
        setDrafts((d) => ({ ...d, ...Object.fromEntries(r.drafts.map((x) => [x.id, x.draft])) }))
      } catch (e) {
        setError(errorReason(e, "Some drafts couldn't be written."))
        break
      }
      setBulk({ done: Math.min(i + 5, todo.length), of: todo.length })
    }
    setBulk(null)
    setFilter("unanswered")
  }

  const replied = (r: Review) => {
    setData((d) => d && { ...d, reviews: d.reviews.map((x) => (x.id === r.id ? r : x)) })
    setDrafts(({ [r.id]: _, ...rest }) => rest)
  }

  return (
    <div className="space-y-4">
      <section className={card}>
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <h2 className={h2}>Reviews</h2>
            <p className="text-[13px] text-muted-foreground">
              {data?.rating ? `${data.rating.toFixed(1)}★ from ${data.reviewCount} on Google · ` : ""}
              {waiting.length} without a reply
            </p>
          </div>
          <div className="ml-auto flex flex-wrap gap-2">
            <button type="button" className={btn} onClick={() => setManaging((m) => !m)}>
              Templates
            </button>
            <button type="button" className={btn} onClick={() => load(true)}>
              <RefreshCw className="h-4 w-4" aria-hidden /> Sync
            </button>
            <button type="button" className={btnPrimary} onClick={replyToAll} disabled={!!bulk || !waiting.some((r) => !drafts[r.id])}>
              {bulk ? <Spin on /> : <Sparkles className="h-4 w-4" aria-hidden />}
              {bulk ? `Drafting ${bulk.done}/${bulk.of}…` : "Reply to all with AI"}
            </button>
          </div>
        </div>
        <div className="mt-3 inline-flex rounded-xl border border-border p-1 text-[13px]">
          {(Object.keys(FILTER_LABEL) as Filter[]).map((f) => (
            <button key={f} type="button" onClick={() => setFilter(f)} className={`rounded-lg px-3 py-1 font-medium ${filter === f ? "bg-brand/10 text-brand" : "text-muted-foreground hover:text-foreground"}`}>
              {FILTER_LABEL[f]}
            </button>
          ))}
        </div>
        <div className="mt-2 space-y-2">
          <ErrorLine>{error}</ErrorLine>
          <Notice>{data?.problem && `Showing the reviews saved here: ${data.problem}`}</Notice>
        </div>
      </section>

      {managing && <Templates templates={templates} onChange={loadTemplates} />}

      {!data ? (
        <Loading>Reading reviews from Google…</Loading>
      ) : shown.length === 0 ? (
        <p className="text-[13px] text-muted-foreground">{filter === "unanswered" ? "Every review has a reply." : "No reviews here."}</p>
      ) : (
        shown.map((r) => (
          <ReviewCard
            key={r.id}
            business={business}
            review={r}
            language={language}
            templates={templates}
            draft={drafts[r.id] ?? ""}
            setDraft={(t) => setDrafts((d) => ({ ...d, [r.id]: t }))}
            onReplied={replied}
          />
        ))
      )}
    </div>
  )
}

function ReviewCard({
  business, review: r, language, templates, draft, setDraft, onReplied,
}: {
  business: Business
  review: Review
  language: Language
  templates: Template[]
  draft: string
  setDraft: (t: string) => void
  onReplied: (r: Review) => void
}) {
  const [busy, setBusy] = useState<"ai" | "post" | null>(null)
  const [error, setError] = useState("")
  const [editing, setEditing] = useState(false)
  const open = !r.repliedAt || editing
  const all = [...templates, ...STARTERS.filter((s) => (r.rating >= 4 ? s.happy : !s.happy))]

  const ai = async () => {
    setBusy("ai")
    setError("")
    try {
      const res = await api.post<{ draft: string }>(bizPath(business.id, `/reviews/${r.id}/draft`), { language })
      setDraft(res.draft)
    } catch (e) {
      setError(errorReason(e, "The AI couldn't write a reply."))
    } finally {
      setBusy(null)
    }
  }

  const post = async () => {
    setBusy("post")
    setError("")
    try {
      onReplied(await api.post<Review>(bizPath(business.id, `/reviews/${r.id}/reply`), { text: draft }))
      setEditing(false)
    } catch (e) {
      setError(errorReason(e, "The reply couldn't be posted."))
    } finally {
      setBusy(null)
    }
  }

  const discard = async () => {
    setDraft("")
    await api.delete(bizPath(business.id, `/reviews/${r.id}/draft`)).catch(() => undefined)
  }

  return (
    <article className={card}>
      <div className="flex items-start gap-3">
        {r.authorPhotoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={r.authorPhotoUrl} alt="" className="h-9 w-9 shrink-0 rounded-full" referrerPolicy="no-referrer" />
        ) : (
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-muted text-sm font-semibold">{r.authorName[0]}</div>
        )}
        <div className="min-w-0 flex-1 text-[13px]">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold">{r.authorName}</span>
            <Stars n={r.rating} />
            <span className="text-muted-foreground">{day(r.postedAt)}</span>
          </div>
          <p className="mt-1 whitespace-pre-line">{r.text || <span className="text-muted-foreground">No comment, only stars.</span>}</p>

          {r.replyText && !editing && (
            <div className="mt-2 rounded-xl bg-muted/60 p-3">
              <div className="mb-1 text-xs font-medium text-muted-foreground">Reply{r.repliedAt ? ` · ${day(r.repliedAt)}` : ""}</div>
              <p className="whitespace-pre-line">{r.replyText}</p>
              <button
                type="button"
                className="mt-1 text-xs font-medium text-brand hover:underline"
                onClick={() => {
                  setDraft(r.replyText ?? "")
                  setEditing(true)
                }}
              >
                Edit reply
              </button>
            </div>
          )}

          {open && (
            <div className="mt-3 space-y-2">
              <textarea className={textarea + " min-h-[110px]"} placeholder="Write a reply, or draft one with AI or a template" value={draft} onChange={(e) => setDraft(e.target.value)} />
              <ErrorLine>{error}</ErrorLine>
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" className={btn} onClick={ai} disabled={!!busy}>
                  {busy === "ai" ? <Spin on /> : <Sparkles className="h-4 w-4" aria-hidden />} {draft ? "Draft again" : "Draft with AI"}
                </button>
                <select
                  className="h-9 rounded-xl border border-border bg-background px-2 text-[13px]"
                  value=""
                  onChange={(e) => {
                    const t = all.find((x) => x.id === e.target.value)
                    if (t) setDraft(fillTemplate(t.text, r.authorName, business.name))
                  }}
                >
                  <option value="">Use a template…</option>
                  {all.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.title}
                    </option>
                  ))}
                </select>
                {draft && !editing && (
                  <button type="button" className={btn} onClick={discard} aria-label="Discard draft">
                    <Trash2 className="h-4 w-4" aria-hidden />
                  </button>
                )}
                {editing && (
                  <button type="button" className={btn} onClick={() => setEditing(false)}>
                    Cancel
                  </button>
                )}
                <button type="button" className={btnPrimary + " ml-auto"} onClick={post} disabled={!!busy || !draft.trim()}>
                  <Spin on={busy === "post"} /> Post reply to Google
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </article>
  )
}

function Templates({ templates, onChange }: { templates: Template[]; onChange: () => void }) {
  const [form, setForm] = useState<{ id?: string; title: string; text: string }>({ title: "", text: "" })
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)

  const save = async () => {
    setBusy(true)
    setError("")
    try {
      if (form.id) await api.patch(`${BASE}/templates/${form.id}`, { title: form.title, text: form.text })
      else await api.post(`${BASE}/templates`, { title: form.title, text: form.text })
      setForm({ title: "", text: "" })
      onChange()
    } catch (e) {
      setError(errorReason(e, "The template couldn't be saved."))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className={card}>
      <h2 className={h2}>Reply templates</h2>
      <p className="mb-3 mt-1 text-[13px] text-muted-foreground">
        Shared by the whole team. <code>{"{name}"}</code> becomes the reviewer&apos;s first name and <code>{"{business}"}</code> the business name.
      </p>
      {templates.length > 0 && (
        <ul className="mb-3 divide-y divide-border rounded-xl border border-border">
          {templates.map((t) => (
            <li key={t.id} className="flex items-start gap-2 px-3 py-2 text-[13px]">
              <div className="min-w-0 flex-1">
                <div className="font-medium">{t.title}</div>
                <div className="line-clamp-2 whitespace-pre-line text-muted-foreground">{t.text}</div>
              </div>
              <button type="button" className="text-xs font-medium text-brand hover:underline" onClick={() => setForm(t)}>
                Edit
              </button>
              <button
                type="button"
                className="text-xs font-medium text-red-600 hover:underline"
                onClick={async () => {
                  await api.delete(`${BASE}/templates/${t.id}`).catch(() => undefined)
                  onChange()
                }}
              >
                Delete
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="space-y-2">
        <input className={input} placeholder="Short name, e.g. Thanks for 5 stars" value={form.title} maxLength={40} onChange={(e) => setForm({ ...form, title: e.target.value })} />
        <textarea className={textarea + " min-h-[90px]"} placeholder={"Dear {name},\n\nThank you for visiting {business}!"} value={form.text} maxLength={1300} onChange={(e) => setForm({ ...form, text: e.target.value })} />
        <ErrorLine>{error}</ErrorLine>
        <div className="flex gap-2">
          <button type="button" className={btnPrimary} onClick={save} disabled={busy || !form.title.trim() || !form.text.trim()}>
            <Spin on={busy} /> {form.id ? "Save template" : "Add template"}
          </button>
          {form.id && (
            <button type="button" className={btn} onClick={() => setForm({ title: "", text: "" })}>
              Cancel
            </button>
          )}
        </div>
      </div>
    </section>
  )
}
