"use client"

import { useCallback, useEffect, useState } from "react"
import { Check, Copy, RefreshCw, Sparkles } from "lucide-react"
import { api, errorReason } from "@/lib/api"
import {
  AREA_LABEL, AREA_MAX, AREA_TAB, bizPath, day, scoreTone, weeklyReport,
  type About, type Audit, type AuditArea, type AuditPlan, type Business, type PlanTask, type Language, type Performance, type Photo, type Post, type ReviewsResponse, type Tab,
} from "@/lib/gbp-manager"
import { ErrorLine, Loading, Spin, btn, btnPrimary, card, h2, input, label, textarea } from "./ui"

type Props = { business: Business; language: Language; onChanged: () => void; go: (t: Tab) => void }

export function OverviewTab({ business, language, onChanged, go }: Props) {
  const [audits, setAudits] = useState<Audit[] | null>(null)
  const [error, setError] = useState("")
  const [scoring, setScoring] = useState(false)

  const load = useCallback(() => {
    api.get<Audit[]>(bizPath(business.id, "/audits"), { query: { limit: 12 } }).then(setAudits, (e) => {
      setError(errorReason(e, "The scores couldn't be loaded."))
      setAudits([])
    })
  }, [business.id])

  useEffect(load, [load])

  const rescore = async () => {
    setScoring(true)
    setError("")
    try {
      await api.post(bizPath(business.id, "/audit"), {})
      load()
      onChanged()
    } catch (e) {
      setError(errorReason(e, "The audit couldn't be run."))
    } finally {
      setScoring(false)
    }
  }

  const latest = audits?.[0]

  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <div className="space-y-4 lg:col-span-2">
        <section className={card}>
          <div className="mb-3 flex items-center justify-between gap-3">
            <h2 className={h2}>Google Score</h2>
            <button type="button" className={btn} onClick={rescore} disabled={scoring}>
              {scoring ? <Spin on /> : <RefreshCw className="h-4 w-4" aria-hidden />} Check again
            </button>
          </div>
          <ErrorLine>{error}</ErrorLine>
          {!audits ? (
            <Loading />
          ) : !latest ? (
            <p className="text-[13px] text-muted-foreground">No score yet. Check again to read the profile from Google.</p>
          ) : (
            <div className="flex flex-wrap items-center gap-6">
              <div className="text-center">
                <div className={`text-5xl font-bold tabular-nums ${scoreTone(latest.score)}`}>{latest.score}</div>
                <div className="text-xs text-muted-foreground">of 100 · {day(latest.createdAt)}</div>
              </div>
              <div className="min-w-[240px] flex-1 space-y-2">
                {(Object.keys(AREA_MAX) as AuditArea[]).map((a) => (
                  <div key={a} className="text-[13px]">
                    <div className="mb-0.5 flex justify-between">
                      <span>{AREA_LABEL[a]}</span>
                      <span className="tabular-nums text-muted-foreground">
                        {latest.breakdown[a]}/{AREA_MAX[a]}
                      </span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                      <div className="h-full rounded-full bg-brand" style={{ width: `${(100 * latest.breakdown[a]) / AREA_MAX[a]}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        {latest && <Plan business={business} language={language} audit={latest} go={go} />}
        {audits && audits.length > 1 && (
          <section className={card}>
            <h2 className={h2 + " mb-2"}>Score history</h2>
            <div className="flex flex-wrap gap-2">
              {audits.map((a) => (
                <span key={a.id} className="rounded-lg border border-border px-2.5 py-1 text-[13px]">
                  <span className={`font-semibold ${scoreTone(a.score)}`}>{a.score}</span> <span className="text-muted-foreground">{day(a.createdAt)}</span>
                </span>
              ))}
            </div>
          </section>
        )}
      </div>

      <div className="space-y-4">
        <ReviewLink business={business} />
        <WeeklyReport business={business} audits={audits ?? []} />
        <AboutForm business={business} onSaved={onChanged} />
      </div>
    </div>
  )
}

/** The fixes, biggest gain first, with the AI's why and steps once it has written them. */
function Plan({ business, language, audit, go }: { business: Business; language: Language; audit: Audit; go: (t: Tab) => void }) {
  const [plan, setPlan] = useState<AuditPlan | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  useEffect(() => setPlan(null), [audit.id, language])

  const write = async () => {
    setBusy(true)
    setError("")
    try {
      setPlan(await api.get<AuditPlan>(bizPath(business.id, "/audit-plan"), { query: { language } }))
    } catch (e) {
      setError(errorReason(e, "The plan couldn't be written."))
    } finally {
      setBusy(false)
    }
  }

  const tasks: PlanTask[] = plan?.tasks ?? audit.fixes
  return (
    <section className={card}>
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className={h2}>What to fix</h2>
        {!plan && audit.fixes.length > 0 && (
          <button type="button" className={btn} onClick={write} disabled={busy}>
            {busy ? <Spin on /> : <Sparkles className="h-4 w-4" aria-hidden />} Write plan with AI
          </button>
        )}
      </div>
      <ErrorLine>{error}</ErrorLine>
      {plan?.summary && <p className="mb-3 text-[13px]">{plan.summary}</p>}
      {tasks.length === 0 ? (
        <p className="text-[13px] text-muted-foreground">Nothing to fix: every part of the score is full. Keep posting and replying every week.</p>
      ) : (
        <ol className="space-y-3">
          {tasks.map((t, i) => (
            <li key={i} className="rounded-xl border border-border p-3 text-[13px]">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold">{t.title}</span>
                <span className="rounded-md bg-brand/10 px-1.5 py-0.5 text-xs font-medium text-brand">+{t.estimatedScoreGain}</span>
                <span className="text-xs text-muted-foreground">
                  {t.status} · ~{t.minutes} min{t.ongoing ? ", then weekly" : ""}
                </span>
                <button type="button" onClick={() => go(AREA_TAB[t.area])} className="ml-auto text-xs font-medium text-brand hover:underline">
                  Open {AREA_TAB[t.area]}
                </button>
              </div>
              {t.why ? (
                <>
                  <p className="mt-1.5">{t.why}</p>
                  {!!t.steps?.length && (
                    <ul className="mt-1.5 list-disc space-y-0.5 pl-5">
                      {t.steps.map((s, j) => (
                        <li key={j}>{s}</li>
                      ))}
                    </ul>
                  )}
                  {t.outcome && <p className="mt-1.5 text-muted-foreground">{t.outcome}</p>}
                </>
              ) : (
                <p className="mt-1 text-muted-foreground">{t.action}</p>
              )}
            </li>
          ))}
        </ol>
      )}
      {plan && plan.done.length > 0 && <p className="mt-3 text-[13px] text-muted-foreground">Already done: {plan.done.join(", ")}.</p>}
    </section>
  )
}

function ReviewLink({ business }: { business: Business }) {
  const [copied, setCopied] = useState(false)
  if (!business.reviewUrl) return null
  const copy = async () => {
    await navigator.clipboard.writeText(business.reviewUrl!)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }
  const whatsapp = `https://wa.me/?text=${encodeURIComponent(`Thank you for choosing ${business.name}! Could you leave us a quick review on Google? ${business.reviewUrl}`)}`
  return (
    <section className={card}>
      <h2 className={h2}>Review link</h2>
      <p className="mb-2 mt-1 text-[13px] text-muted-foreground">Send it to happy customers: it opens Google&apos;s review box for this business.</p>
      <div className="flex gap-2">
        <button type="button" className={btn} onClick={copy}>
          {copied ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />} {copied ? "Copied" : "Copy link"}
        </button>
        <a href={whatsapp} target="_blank" rel="noopener noreferrer" className={btn}>
          WhatsApp message
        </a>
      </div>
    </section>
  )
}

/** The last 7 days as text for the client, built from what the other tabs load. */
function WeeklyReport({ business, audits }: { business: Business; audits: Audit[] }) {
  const [text, setText] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [copied, setCopied] = useState(false)

  const make = async () => {
    setBusy(true)
    setError("")
    try {
      // Google's numbers or photos failing still leaves a report from the rest.
      const [reviews, posts, photos, performance] = await Promise.all([
        api.get<ReviewsResponse>(bizPath(business.id, "/reviews")),
        api.get<{ posts: Post[] }>(bizPath(business.id, "/posts")),
        api.get<{ photos: Photo[] }>(bizPath(business.id, "/photos")).catch(() => ({ photos: [] })),
        api.get<Performance>(bizPath(business.id, "/performance")).catch(() => null),
      ])
      setText(weeklyReport(business, { audits, reviews: reviews.reviews, posts: posts.posts, photos: photos.photos, performance }))
    } catch (e) {
      setError(errorReason(e, "The report couldn't be made."))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className={card}>
      <h2 className={h2}>Weekly report</h2>
      <p className="mb-2 mt-1 text-[13px] text-muted-foreground">The last 7 days for the client: score, reviews, replies, posts, photos and Google&apos;s numbers.</p>
      <ErrorLine>{error}</ErrorLine>
      {text ? (
        <>
          <textarea className={textarea + " h-64 font-mono text-xs"} value={text} onChange={(e) => setText(e.target.value)} />
          <div className="mt-2 flex gap-2">
            <button
              type="button"
              className={btn}
              onClick={async () => {
                await navigator.clipboard.writeText(text)
                setCopied(true)
                setTimeout(() => setCopied(false), 2000)
              }}
            >
              {copied ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />} {copied ? "Copied" : "Copy"}
            </button>
            <button type="button" className={btn} onClick={make} disabled={busy}>
              <Spin on={busy} /> Refresh
            </button>
          </div>
        </>
      ) : (
        <button type="button" className={btn} onClick={make} disabled={busy}>
          <Spin on={busy} /> Make this week&apos;s report
        </button>
      )}
    </section>
  )
}

const EMPTY_ABOUT: About = { what: "", services: "", different: "", customers: "", areas: "", offers: "", hashtags: "", voice: "friendly" }
const ABOUT_FIELDS: [Exclude<keyof About, "voice">, string, string][] = [
  ["what", "What it does", "A family-run South Indian restaurant"],
  ["services", "Services and products", "Dosas, thalis, catering for events"],
  ["different", "What makes it different", "Everything made fresh, open till midnight"],
  ["customers", "Its customers", "Office workers, families, students"],
  ["areas", "Areas it serves", "Koramangala, HSR Layout"],
  ["offers", "Offers the owner is happy to mention", "10% off weekday lunches"],
  ["hashtags", "Hashtags for posts", "#Koramangala #SouthIndianFood"],
]

/** What the AI may say about the business. Every draft (replies, posts, description, plan) uses it. */
function AboutForm({ business, onSaved }: { business: Business; onSaved: () => void }) {
  const [about, setAbout] = useState<About>({ ...EMPTY_ABOUT, ...(business.about ?? {}) })
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState("")

  const save = async () => {
    setBusy(true)
    setMsg("")
    try {
      await api.put(bizPath(business.id, "/about"), about)
      setMsg("Saved.")
      onSaved()
    } catch (e) {
      setMsg(errorReason(e, "Couldn't save."))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className={card}>
      <h2 className={h2}>About this business, for the AI</h2>
      <p className="mb-3 mt-1 text-[13px] text-muted-foreground">Facts the AI may use in replies and posts. It never invents prices or offers that aren&apos;t here.</p>
      <div className="space-y-3">
        {ABOUT_FIELDS.map(([key, title, hint]) => (
          <div key={key}>
            <label className={label} htmlFor={`about-${key}`}>
              {title}
            </label>
            <input id={`about-${key}`} className={input} placeholder={hint} value={about[key]} onChange={(e) => setAbout({ ...about, [key]: e.target.value })} />
          </div>
        ))}
        <div>
          <label className={label} htmlFor="about-voice">
            Tone
          </label>
          <select id="about-voice" className={input} value={about.voice} onChange={(e) => setAbout({ ...about, voice: e.target.value as About["voice"] })}>
            <option value="friendly">Friendly</option>
            <option value="professional">Professional</option>
            <option value="fun">Fun</option>
          </select>
        </div>
        <div className="flex items-center gap-3">
          <button type="button" className={btnPrimary} onClick={save} disabled={busy}>
            <Spin on={busy} /> Save
          </button>
          <span className="text-[13px] text-muted-foreground">{msg}</span>
        </div>
      </div>
    </section>
  )
}
