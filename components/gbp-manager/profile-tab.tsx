"use client"

import { useEffect, useState } from "react"
import { Plus, Sparkles, X } from "lucide-react"
import { api, errorReason } from "@/lib/api"
import { DAYS, bizPath, type Business, type DayHours, type Language, type Profile } from "@/lib/gbp-manager"
import { ErrorLine, Loading, Spin, btn, btnPrimary, card, h2, input, label, textarea } from "./ui"

/** The profile's details on Google. Only what changed is sent, so split shifts and services this page can't show survive. */
export function ProfileTab({ business, language, onChanged }: { business: Business; language: Language; onChanged: () => void }) {
  const [saved, setSaved] = useState<Profile | null>(null)
  const [form, setForm] = useState<Profile | null>(null)
  const [error, setError] = useState("")
  const [msg, setMsg] = useState("")
  const [busy, setBusy] = useState<"save" | "ai" | null>(null)
  const [service, setService] = useState("")

  useEffect(() => {
    api.get<Profile>(bizPath(business.id, "/profile")).then(
      (p) => {
        setSaved(p)
        setForm(p)
      },
      (e) => setError(errorReason(e, "The profile couldn't be loaded from Google.")),
    )
  }, [business.id])

  if (!form || !saved) return error ? <ErrorLine>{error}</ErrorLine> : <Loading>Reading the profile from Google…</Loading>

  const set = <K extends keyof Profile>(k: K, v: Profile[K]) => setForm({ ...form, [k]: v })
  const setDay = (i: number, h: DayHours) => set("hours", form.hours.map((x, j) => (j === i ? h : x)))
  // Hours Google has none of start as 9 to 6 once a day is opened.
  const dayOf = (i: number) => form.hours[i] ?? { open: false, from: "09:00", to: "18:00" }

  const changes = (Object.keys(form) as (keyof Profile)[]).filter((k) => k !== "attributeLabels" && JSON.stringify(form[k]) !== JSON.stringify(saved[k]))

  const save = async () => {
    setBusy("save")
    setError("")
    setMsg("")
    try {
      const body = Object.fromEntries(changes.map((k) => [k, form[k]]))
      const p = await api.patch<Profile>(bizPath(business.id, "/profile"), body)
      const next = { ...p, attributeLabels: saved.attributeLabels }
      setSaved(next)
      setForm(next)
      setMsg("Saved to Google. It can take a few minutes to show.")
      onChanged()
    } catch (e) {
      setError(errorReason(e, "Google didn't take the changes."))
    } finally {
      setBusy(null)
    }
  }

  const draft = async () => {
    setBusy("ai")
    setError("")
    try {
      const r = await api.post<{ description: string }>(bizPath(business.id, "/profile/description-draft"), { language })
      set("description", r.description)
    } catch (e) {
      setError(errorReason(e, "The AI couldn't write a description."))
    } finally {
      setBusy(null)
    }
  }

  const attrs = Object.keys(form.attributes).sort((a, b) => (form.attributeLabels[a] ?? a).localeCompare(form.attributeLabels[b] ?? b))

  return (
    <div className="space-y-4">
      <section className={card + " space-y-3"}>
        <h2 className={h2}>Details</h2>
        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <label className={label} htmlFor="p-cat">Main category</label>
            <input id="p-cat" className={input} value={form.category} onChange={(e) => set("category", e.target.value)} />
          </div>
          <div>
            <label className={label} htmlFor="p-phone">Phone</label>
            <input id="p-phone" className={input} value={form.phone} onChange={(e) => set("phone", e.target.value)} />
          </div>
          <div>
            <label className={label} htmlFor="p-web">Website</label>
            <input id="p-web" className={input} value={form.website} onChange={(e) => set("website", e.target.value)} />
          </div>
        </div>
        <p className="text-xs text-muted-foreground">The category must be one of Google&apos;s own names, e.g. &quot;Dentist&quot; or &quot;Indian restaurant&quot;. Extra categories are changed at business.google.com.</p>
        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <label className={label + " mb-0"} htmlFor="p-desc">Description</label>
            <button type="button" className={btn + " h-8"} onClick={draft} disabled={!!busy}>
              {busy === "ai" ? <Spin on /> : <Sparkles className="h-4 w-4" aria-hidden />} Write with AI
            </button>
          </div>
          <textarea id="p-desc" className={textarea + " min-h-[130px]"} maxLength={750} value={form.description} onChange={(e) => set("description", e.target.value)} />
          <div className="text-right text-xs text-muted-foreground">{form.description.length}/750 · 500 or more earns full points</div>
        </div>
      </section>

      <section className={card}>
        <h2 className={h2 + " mb-2"}>Opening hours</h2>
        <div className="space-y-2">
          {DAYS.map((name, i) => {
            const d = dayOf(i)
            return (
              <div key={name} className="flex flex-wrap items-center gap-3 text-[13px]">
                <label className="flex w-36 items-center gap-2">
                  <input type="checkbox" checked={d.open} onChange={(e) => setDay(i, { ...d, open: e.target.checked })} /> {name}
                </label>
                {d.open ? (
                  <>
                    <input type="time" className="h-9 rounded-xl border border-border bg-background px-2" value={d.from} onChange={(e) => setDay(i, { ...d, from: e.target.value })} />
                    <span>to</span>
                    <input type="time" className="h-9 rounded-xl border border-border bg-background px-2" value={d.to} onChange={(e) => setDay(i, { ...d, to: e.target.value })} />
                    {d.from === "00:00" && d.to === "23:59" && <span className="text-muted-foreground">open 24 hours</span>}
                  </>
                ) : (
                  <span className="text-muted-foreground">Closed</span>
                )}
              </div>
            )
          })}
        </div>
        <p className="mt-2 text-xs text-muted-foreground">A day with two shifts shows as first opening to last closing; it keeps both shifts unless you change it. 00:00 to 23:59 means open 24 hours.</p>
      </section>

      <section className={card}>
        <h2 className={h2 + " mb-2"}>Services</h2>
        <div className="mb-2 flex flex-wrap gap-2">
          {form.services.map((s) => (
            <span key={s} className="inline-flex items-center gap-1 rounded-lg border border-border px-2 py-1 text-[13px]">
              {s}
              <button type="button" aria-label={`Remove ${s}`} onClick={() => set("services", form.services.filter((x) => x !== s))} className="text-muted-foreground hover:text-foreground">
                <X className="h-3.5 w-3.5" />
              </button>
            </span>
          ))}
          {form.services.length === 0 && <span className="text-[13px] text-muted-foreground">None listed. 5 or more earns the point.</span>}
        </div>
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            const s = service.trim()
            if (s && !form.services.includes(s)) set("services", [...form.services, s])
            setService("")
          }}
        >
          <input className={input} placeholder="Add a service" maxLength={120} value={service} onChange={(e) => setService(e.target.value)} />
          <button type="submit" className={btn + " h-10"}>
            <Plus className="h-4 w-4" aria-hidden /> Add
          </button>
        </form>
      </section>

      {attrs.length > 0 && (
        <section className={card}>
          <h2 className={h2 + " mb-2"}>Highlights</h2>
          <p className="mb-2 text-[13px] text-muted-foreground">The yes/no highlights Google offers this kind of business.</p>
          <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
            {attrs.map((a) => (
              <label key={a} className="flex items-center gap-2 text-[13px]">
                <input type="checkbox" checked={form.attributes[a]} onChange={(e) => set("attributes", { ...form.attributes, [a]: e.target.checked })} />
                {form.attributeLabels[a] ?? a}
              </label>
            ))}
          </div>
        </section>
      )}

      <div className="sticky bottom-4 flex items-center gap-3 rounded-2xl border border-border bg-card p-3 shadow-sm">
        <button type="button" className={btnPrimary} onClick={save} disabled={!!busy || changes.length === 0}>
          <Spin on={busy === "save"} /> Save to Google
        </button>
        <button type="button" className={btn} onClick={() => setForm(saved)} disabled={!!busy || changes.length === 0}>
          Undo changes
        </button>
        <span className="text-[13px] text-muted-foreground">{changes.length ? `${changes.length} change${changes.length === 1 ? "" : "s"} not saved` : msg}</span>
        <div className="ml-auto">
          <ErrorLine>{error}</ErrorLine>
        </div>
      </div>
    </div>
  )
}
