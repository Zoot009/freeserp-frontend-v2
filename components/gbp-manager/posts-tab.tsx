"use client"

import { useCallback, useEffect, useState } from "react"
import { CalendarDays, PartyPopper, Sparkles, Trash2 } from "lucide-react"
import { api, errorReason } from "@/lib/api"
import {
  ACTIONS, ACTION_LABEL, THEMES, THEME_LABEL, bizPath, dayTime, daysUntil, festivalPostTime, toLocalInput, upcomingFestivals,
  type Action, type Business, type Festival, type Language, type Photo, type Post, type Theme,
} from "@/lib/gbp-manager"
import { ErrorLine, Loading, Notice, Spin, btn, btnPrimary, card, h2, label, textarea } from "./ui"

type Draft = { theme: Theme; details: string; text: string; action: Action; photoId: string; when: string; keyword: string | null; replaces?: string }
const EMPTY: Draft = { theme: "UPDATE", details: "", text: "", action: "CALL", photoId: "", when: "", keyword: null }

const STATUS: Record<Post["status"], string> = {
  PUBLISHED: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300",
  SCHEDULED: "bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300",
  FAILED: "bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300",
}

export function PostsTab({ business, language }: { business: Business; language: Language }) {
  const [posts, setPosts] = useState<Post[] | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [error, setError] = useState("")
  const [draft, setDraft] = useState<Draft | null>(null)

  const load = useCallback(() => {
    api.get<{ posts: Post[]; problem: string | null }>(bizPath(business.id, "/posts")).then(
      (r) => {
        setPosts(r.posts)
        setProblem(r.problem)
      },
      (e) => {
        setError(errorReason(e, "The posts couldn't be loaded."))
        setPosts([])
      },
    )
  }, [business.id])

  useEffect(load, [load])

  const remove = async (p: Post) => {
    if (!confirm(p.status === "SCHEDULED" ? "Cancel this scheduled post?" : "Clear this failed post?")) return
    try {
      await api.delete(bizPath(business.id, `/posts/${p.id}`))
      load()
    } catch (e) {
      setError(errorReason(e, "The post couldn't be removed."))
    }
  }

  const fromFestival = (f: Festival) => {
    const at = festivalPostTime(f)
    setDraft({ ...EMPTY, theme: "FESTIVAL", details: f.idea, when: at ? toLocalInput(at) : "" })
  }

  const festivals = upcomingFestivals(30)

  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <div className="space-y-4 lg:col-span-2">
        {draft ? (
          <Composer business={business} language={language} initial={draft} onClose={() => setDraft(null)} onDone={load} />
        ) : (
          <section className={card + " flex flex-wrap items-center gap-3"}>
            <div>
              <h2 className={h2}>Posts</h2>
              <p className="text-[13px] text-muted-foreground">Twice a week earns full points in the score.</p>
            </div>
            <button type="button" className={btnPrimary + " ml-auto"} onClick={() => setDraft(EMPTY)}>
              <Sparkles className="h-4 w-4" aria-hidden /> New post
            </button>
          </section>
        )}

        <ErrorLine>{error}</ErrorLine>
        <Notice>{problem && `Showing only the posts made here: ${problem}`}</Notice>
        {!posts ? (
          <Loading />
        ) : posts.length === 0 ? (
          <p className="text-[13px] text-muted-foreground">No posts on this profile yet.</p>
        ) : (
          posts.map((p) => (
            <article key={p.id} className={card + " flex gap-3"}>
              {p.photoUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={p.photoUrl} alt="" className="h-20 w-20 shrink-0 rounded-xl object-cover" referrerPolicy="no-referrer" />
              )}
              <div className="min-w-0 flex-1 text-[13px]">
                <div className="mb-1 flex flex-wrap items-center gap-2">
                  <span className={`rounded-md px-1.5 py-0.5 text-xs font-medium ${STATUS[p.status]}`}>{p.status === "SCHEDULED" ? `Scheduled ${dayTime(p.publishAt)}` : p.status === "FAILED" ? "Failed" : dayTime(p.publishAt)}</span>
                  <span className="text-xs text-muted-foreground">{ACTION_LABEL[p.action as Action] ?? p.action}</span>
                  {p.keyword && <span className="text-xs text-muted-foreground">· for “{p.keyword}”</span>}
                  {p.status !== "PUBLISHED" && (
                    <span className="ml-auto flex gap-2">
                      {p.status === "FAILED" && (
                        <button
                          type="button"
                          className="text-xs font-medium text-brand hover:underline"
                          onClick={() => setDraft({ ...EMPTY, theme: (THEMES as readonly string[]).includes(p.theme) ? (p.theme as Theme) : "UPDATE", text: p.text, action: (p.action as Action) ?? "CALL", keyword: p.keyword, replaces: p.id })}
                        >
                          Try again
                        </button>
                      )}
                      <button type="button" onClick={() => remove(p)} aria-label="Remove" className="text-muted-foreground hover:text-red-600">
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </span>
                  )}
                </div>
                <p className="whitespace-pre-line">{p.text}</p>
                {p.error && <p className="mt-1 text-red-600 dark:text-red-400">{p.error}</p>}
              </div>
            </article>
          ))
        )}
      </div>

      <section className={card + " h-fit"}>
        <h2 className={h2 + " flex items-center gap-2"}>
          <PartyPopper className="h-4 w-4 text-brand" aria-hidden /> Festivals coming up
        </h2>
        <p className="mb-2 mt-1 text-[13px] text-muted-foreground">Indian festivals and holidays in the next 30 days. A post is best the day before.</p>
        {festivals.length === 0 ? (
          <p className="text-[13px] text-muted-foreground">None in the next 30 days.</p>
        ) : (
          <ul className="divide-y divide-border">
            {festivals.map((f) => {
              const d = daysUntil(f)
              return (
                <li key={f.date + f.name} className="py-2 text-[13px]">
                  <div className="flex items-center gap-2">
                    <span className="font-medium">{f.name}</span>
                    <span className="text-xs text-muted-foreground">{d === 0 ? "today" : d === 1 ? "tomorrow" : `in ${d} days`}</span>
                    <button type="button" className="ml-auto text-xs font-medium text-brand hover:underline" onClick={() => fromFestival(f)}>
                      Write post
                    </button>
                  </div>
                  {f.note && <div className="text-xs text-muted-foreground">{f.note}</div>}
                </li>
              )
            })}
          </ul>
        )}
      </section>
    </div>
  )
}

function Composer({ business, language, initial, onClose, onDone }: { business: Business; language: Language; initial: Draft; onClose: () => void; onDone: () => void }) {
  const [d, setD] = useState<Draft>(initial)
  const [photos, setPhotos] = useState<Photo[] | null>(null)
  const [concept, setConcept] = useState("")
  const [busy, setBusy] = useState<"ai" | "send" | null>(null)
  const [error, setError] = useState("")
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }))

  useEffect(() => {
    api.get<{ photos: Photo[] }>(bizPath(business.id, "/photos")).then((r) => setPhotos(r.photos.filter((p) => p.status === "LIVE")), () => setPhotos([]))
  }, [business.id])

  const write = async () => {
    setBusy("ai")
    setError("")
    try {
      const r = await api.post<{ post: string; imageConcept: string; keyword: string | null }>(bizPath(business.id, "/content"), { theme: d.theme, details: d.details, language, action: d.action })
      setD((x) => ({ ...x, text: r.post, keyword: r.keyword }))
      setConcept(r.imageConcept)
    } catch (e) {
      setError(errorReason(e, "The AI couldn't write the post."))
    } finally {
      setBusy(null)
    }
  }

  const send = async () => {
    setBusy("send")
    setError("")
    try {
      await api.post(bizPath(business.id, "/posts"), {
        theme: d.theme,
        text: d.text,
        action: d.action,
        keyword: d.keyword,
        photoId: d.photoId || undefined,
        publishAt: d.when ? new Date(d.when).toISOString() : undefined,
      })
      // Try again: the failed copy goes once the new one is accepted.
      if (d.replaces) await api.delete(bizPath(business.id, `/posts/${d.replaces}`)).catch(() => undefined)
      onDone()
      onClose()
    } catch (e) {
      setError(errorReason(e, "The post couldn't be sent."))
    } finally {
      setBusy(null)
    }
  }

  const min = toLocalInput(new Date(Date.now() + 5 * 60_000))
  return (
    <section className={card + " space-y-3"}>
      <h2 className={h2}>{d.replaces ? "Try the post again" : "New post"}</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className={label}>Kind of post</label>
          <select className="h-10 w-full rounded-xl border border-border bg-background px-2 text-sm" value={d.theme} onChange={(e) => set("theme", e.target.value as Theme)}>
            {THEMES.map((t) => (
              <option key={t} value={t}>
                {THEME_LABEL[t]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className={label}>Button</label>
          <select className="h-10 w-full rounded-xl border border-border bg-background px-2 text-sm" value={d.action} onChange={(e) => set("action", e.target.value as Action)}>
            {ACTIONS.map((a) => (
              <option key={a} value={a}>
                {ACTION_LABEL[a]}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div>
        <label className={label}>What to say (for the AI)</label>
        <div className="flex gap-2">
          <input className="h-10 flex-1 rounded-xl border border-border bg-background px-3 text-sm" placeholder="e.g. New winter menu from Monday, 20% off soups" value={d.details} maxLength={1000} onChange={(e) => set("details", e.target.value)} />
          <button type="button" className={btn + " h-10"} onClick={write} disabled={!!busy}>
            {busy === "ai" ? <Spin on /> : <Sparkles className="h-4 w-4" aria-hidden />} Write with AI
          </button>
        </div>
      </div>
      <div>
        <label className={label}>Post text</label>
        <textarea className={textarea + " min-h-[140px]"} value={d.text} maxLength={1500} onChange={(e) => set("text", e.target.value)} placeholder="Write the post, or let the AI write it" />
        <div className="mt-1 flex justify-between text-xs text-muted-foreground">
          <span>{d.keyword ? `Written to show up for “${d.keyword}”` : ""}</span>
          <span>{d.text.length}/1500</span>
        </div>
        {concept && <p className="mt-1 text-xs text-muted-foreground">Photo idea: {concept}</p>}
      </div>
      <div>
        <label className={label}>Photo from the profile (optional)</label>
        {!photos ? (
          <Loading />
        ) : photos.length === 0 ? (
          <p className="text-[13px] text-muted-foreground">No photos on the profile to use. Upload some on the Photos tab.</p>
        ) : (
          <div className="flex gap-2 overflow-x-auto pb-1">
            <button type="button" onClick={() => set("photoId", "")} className={`h-16 w-16 shrink-0 rounded-xl border text-xs ${!d.photoId ? "border-brand ring-2 ring-brand/30" : "border-border"}`}>
              None
            </button>
            {photos.slice(0, 40).map((p) => (
              <button key={p.id} type="button" onClick={() => set("photoId", p.id)} className={`h-16 w-16 shrink-0 overflow-hidden rounded-xl border ${d.photoId === p.id ? "border-brand ring-2 ring-brand/30" : "border-border"}`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {p.thumb && <img src={p.thumb} alt={p.caption} className="h-full w-full object-cover" referrerPolicy="no-referrer" />}
              </button>
            ))}
          </div>
        )}
      </div>
      <div>
        <label className={label}>
          <CalendarDays className="mr-1 inline h-3.5 w-3.5" aria-hidden /> Schedule (leave empty to post now; up to 60 days ahead)
        </label>
        <input type="datetime-local" className="h-10 rounded-xl border border-border bg-background px-3 text-sm" min={min} value={d.when} onChange={(e) => set("when", e.target.value)} />
      </div>
      <ErrorLine>{error}</ErrorLine>
      <div className="flex gap-2">
        <button type="button" className={btnPrimary} onClick={send} disabled={!!busy || !d.text.trim()}>
          <Spin on={busy === "send"} /> {d.when ? "Schedule post" : "Post to Google now"}
        </button>
        <button type="button" className={btn} onClick={onClose} disabled={busy === "send"}>
          Cancel
        </button>
      </div>
    </section>
  )
}
