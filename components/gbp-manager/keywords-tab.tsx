"use client"

import { useCallback, useEffect, useState } from "react"
import { Plus, RefreshCw, Trash2 } from "lucide-react"
import { api, errorReason } from "@/lib/api"
import { bizPath, type Business, type KeywordIdea, type MyKeywords } from "@/lib/gbp-manager"
import { ErrorLine, Loading, Notice, Spin, btn, card, h2, input } from "./ui"

const TIER: Record<string, string> = { LOW: "Low", MED: "Medium", HIGH: "High", EASY: "Easy", HARD: "Hard" }

/**
 * The search phrases posts, replies and the description are written to show up for, Google's own searches for the
 * profile, and the AI's ideas. Until some are picked, drafts use the AI's first ideas.
 */
export function KeywordsTab({ business }: { business: Business }) {
  const [mine, setMine] = useState<MyKeywords | null>(null)
  const [ideas, setIdeas] = useState<KeywordIdea[] | null>(null)
  const [error, setError] = useState("")
  const [ideasError, setIdeasError] = useState("")
  const [term, setTerm] = useState("")
  const [busy, setBusy] = useState(false)
  const [refreshing, setRefreshing] = useState(false)

  const loadMine = useCallback(() => {
    api.get<MyKeywords>(bizPath(business.id, "/my-keywords")).then(setMine, (e) => setError(errorReason(e, "The keywords couldn't be loaded.")))
  }, [business.id])

  const loadIdeas = useCallback(
    (refresh = false) => {
      setIdeasError("")
      setRefreshing(refresh)
      api
        .get<KeywordIdea[]>(bizPath(business.id, "/keywords"), { query: { refresh: refresh ? 1 : undefined } })
        .then(setIdeas, (e) => {
          setIdeasError(errorReason(e, "The AI's ideas couldn't be loaded."))
          setIdeas((x) => x ?? [])
        })
        .finally(() => setRefreshing(false))
    },
    [business.id],
  )

  useEffect(() => {
    loadMine()
    loadIdeas()
  }, [loadMine, loadIdeas])

  const add = async (t: string) => {
    if (!t.trim()) return
    setBusy(true)
    setError("")
    try {
      await api.post(bizPath(business.id, "/my-keywords"), { term: t })
      setTerm("")
      loadMine()
    } catch (e) {
      setError(errorReason(e, "The keyword couldn't be added."))
    } finally {
      setBusy(false)
    }
  }

  const toggle = async (id: string, field: "forPosts" | "forReviews", value: boolean) => {
    setMine((m) => m && { ...m, keywords: m.keywords.map((k) => (k.id === id ? { ...k, [field]: value } : k)) })
    await api.patch(bizPath(business.id, `/my-keywords/${id}`), { [field]: value }).catch((e) => setError(errorReason(e, "Couldn't save.")))
  }

  const remove = async (id: string) => {
    setMine((m) => m && { ...m, keywords: m.keywords.filter((k) => k.id !== id) })
    await api.delete(bizPath(business.id, `/my-keywords/${id}`)).catch((e) => setError(errorReason(e, "Couldn't remove it.")))
  }

  const have = new Set(mine?.keywords.map((k) => k.term) ?? [])
  const addButton = (t: string) =>
    have.has(t.toLowerCase()) ? (
      <span className="text-xs text-emerald-600">Added</span>
    ) : (
      <button type="button" className="text-xs font-medium text-brand hover:underline" onClick={() => add(t)}>
        Add
      </button>
    )

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <section className={card}>
        <h2 className={h2}>Target keywords</h2>
        <p className="mb-3 mt-1 text-[13px] text-muted-foreground">AI posts and replies are written to show up for these, word for word. Up to 25.</p>
        <form
          className="mb-3 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            add(term)
          }}
        >
          <input className={input} placeholder="e.g. dentist in koramangala" maxLength={80} value={term} onChange={(e) => setTerm(e.target.value)} />
          <button type="submit" className={btn + " h-10"} disabled={busy}>
            {busy ? <Spin on /> : <Plus className="h-4 w-4" aria-hidden />} Add
          </button>
        </form>
        <ErrorLine>{error}</ErrorLine>
        {!mine ? (
          <Loading />
        ) : mine.keywords.length === 0 ? (
          <p className="text-[13px] text-muted-foreground">None picked yet, so drafts use the AI&apos;s first ideas.</p>
        ) : (
          <table className="w-full text-[13px]">
            <thead>
              <tr className="text-xs text-muted-foreground">
                <th className="py-1 text-left font-medium">Keyword</th>
                <th className="py-1 font-medium">Posts</th>
                <th className="py-1 font-medium">Replies</th>
                <th className="py-1 text-right font-medium">Searches</th>
                <th />
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {mine.keywords.map((k) => (
                <tr key={k.id}>
                  <td className="py-1.5">
                    {k.term}
                    {k.posts > 0 && <span className="text-xs text-muted-foreground"> · {k.posts} post{k.posts === 1 ? "" : "s"}</span>}
                  </td>
                  <td className="text-center">
                    <input type="checkbox" checked={k.forPosts} onChange={(e) => toggle(k.id, "forPosts", e.target.checked)} aria-label={`Use ${k.term} in posts`} />
                  </td>
                  <td className="text-center">
                    <input type="checkbox" checked={k.forReviews} onChange={(e) => toggle(k.id, "forReviews", e.target.checked)} aria-label={`Use ${k.term} in replies`} />
                  </td>
                  <td className="text-right tabular-nums text-muted-foreground">{k.searches ? (k.searches.under ? `<${k.searches.count}` : k.searches.count) : "—"}</td>
                  <td className="w-8 text-right">
                    <button type="button" onClick={() => remove(k.id)} aria-label={`Remove ${k.term}`} className="text-muted-foreground hover:text-red-600">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        <h3 className="mb-1 mt-5 text-[13px] font-semibold">What people searched to find it on Google</h3>
        {!mine ? null : mine.found === null ? (
          <Notice>Google&apos;s search terms didn&apos;t load.</Notice>
        ) : mine.found.length === 0 ? (
          <p className="text-[13px] text-muted-foreground">Google has none for this profile yet.</p>
        ) : (
          <ul className="divide-y divide-border text-[13px]">
            {mine.found.map((s) => (
              <li key={s.term} className="flex items-center gap-2 py-1.5">
                <span>{s.term}</span>
                <span className="text-xs tabular-nums text-muted-foreground">{s.under ? `under ${s.count}` : s.count}</span>
                <span className="ml-auto">{addButton(s.term)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className={card + " h-fit"}>
        <div className="flex items-center gap-2">
          <h2 className={h2}>AI keyword ideas</h2>
          <button type="button" className={btn + " ml-auto h-8"} onClick={() => loadIdeas(true)} disabled={refreshing || !ideas}>
            {refreshing ? <Spin on /> : <RefreshCw className="h-4 w-4" aria-hidden />} New ideas
          </button>
        </div>
        <p className="mb-3 mt-1 text-[13px] text-muted-foreground">From Google&apos;s searches for this profile, refreshed monthly. Volume and difficulty are the AI&apos;s estimates.</p>
        <ErrorLine>{ideasError}</ErrorLine>
        {!ideas ? (
          <Loading>The AI is reading Google&apos;s searches…</Loading>
        ) : (
          <ul className="divide-y divide-border text-[13px]">
            {ideas.map((k) => (
              <li key={k.term} className="py-2">
                <div className="flex items-center gap-2">
                  <span className="font-medium">{k.term}</span>
                  <span className="text-xs text-muted-foreground">
                    volume {TIER[k.searchVolumeTier]} · {TIER[k.difficulty] ?? "Medium"}
                  </span>
                  <span className="ml-auto">{addButton(k.term)}</span>
                </div>
                <p className="text-muted-foreground">{k.reason}</p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
