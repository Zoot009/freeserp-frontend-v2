"use client"

/* eslint-disable @typescript-eslint/no-explicit-any -- run payloads are read loosely by the sections */
import { useCallback, useDeferredValue, useEffect, useRef, useState } from "react"
import Link from "next/link"
import { ArrowLeft, Check, History, ListOrdered, Loader2, Pencil, Printer, RefreshCw, Share2 } from "lucide-react"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { useAuth } from "@/lib/auth"
import { api, ApiError, errorReason, isTransient } from "@/lib/api"
import { def, inQueue, knownSections, readReport, runsFor, type AdjustedScores, type Deliverable, type GbpPost, type Inputs, type RunKey, type ScoreAdjust, type ScoreKey, type StoredReport } from "@/lib/report-builder"
import { RUNS, domainOf } from "@/components/report-builder/runs"
import { DownloadSections } from "@/components/report-builder/download-sections"
import { RankingBar } from "@/components/report-builder/ranking-bar"
import { ReportDocument, day, type RunState } from "@/components/report-builder/report-document"
import { ShareAuditDialog } from "@/components/gbp-audit/share-dialog"
import { useAuditSave, type Path } from "@/components/gbp-audit/inline-edit"
import { addEdit, editedData, type EditKey, type ReportEdits } from "@/lib/report-edits"

// Every run is checked at most once per tick, one after another: a dozen tools
// polled every few seconds from one browser would trip the API's per-IP limit.
const TICK_MS = 10_000
/** Starting a check is tried this many times when it fails on a blip, then it shows as failed. */
const START_TRIES = 3
/** A check still running this long after the page started following it is stuck: it shows as failed, with Try again.
 *  The Google Maps and AI audits wait in DataForSEO's cheap queue, and stop themselves after an hour. */
const RUN_LIMIT_MS = 100 * 60_000
/** No answer in time: the server may have started the check anyway, so it isn't started again by itself. */
const timedOut = (e: unknown) => ["ECONNABORTED", "ETIMEDOUT"].includes((e as { code?: string } | null)?.code ?? "")

type Plan = { id: string; createdAt: string; expiresAt: string; sel: Deliverable[]; inputs: Inputs; cached: boolean; hidden: Deliverable[]; shareToken: string | null; fresh: boolean; scores: AdjustedScores; edits: ReportEdits; shift: number; queue?: StoredReport["queue"] }

export default function ReportBuilderReport() {
  const { user, loading } = useAuth()
  const [plan, setPlan] = useState<Plan | null>(null)
  const [missing, setMissing] = useState("")
  const [runs, setRuns] = useState<Partial<Record<RunKey, RunState>>>({})
  const [posts, setPosts] = useState<GbpPost[]>([])
  const [writing, setWriting] = useState(false)
  const [rebuilding, setRebuilding] = useState(false)
  // Sections ticked off on screen; `plan.hidden` is what's saved.
  const [off, setOff] = useState<Deliverable[]>([])
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle")
  const [shareOpen, setShareOpen] = useState(false)
  const [freshOpen, setFreshOpen] = useState(false)
  // Inline editing of the whole report, on or off; the edits themselves are saved one by one as they're made.
  const [editing, setEditing] = useState(false)
  const editsRef = useRef<ReportEdits>({})
  // The ranking bar (plan.shift): saved a moment after it stops moving; the last value the server took, to go back to.
  const [shiftError, setShiftError] = useState("")
  const shiftTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const savedShift = useRef(0)
  // The report redraws behind the bar, so dragging it stays smooth.
  const shownShift = useDeferredValue(plan?.shift ?? 0)
  const runsRef = useRef(runs)
  runsRef.current = runs
  const started = useRef(new Set<RunKey>())
  // Tries at starting each check: a blip is retried, up to START_TRIES.
  const startTries = useRef(new Map<RunKey, number>())
  // Bumped to restart the checks' loop after it has settled (a section tried again).
  const [kick, setKick] = useState(0)
  const alive = useRef(true)
  const saving = useRef<Promise<unknown>>(Promise.resolve())

  // Open the stored report; an older link with everything in its address is stored first.
  useEffect(() => {
    alive.current = true // re-armed on every mount: React mounts twice in development
    if (!user?.inhouse) return
    const q = new URLSearchParams(window.location.search)
    const open = async () => {
      let report: StoredReport
      let cached = q.get("cached") === "1"
      if (q.get("id")) {
        report = (await api.get<{ report: StoredReport }>(`/api/report-builder/reports/${encodeURIComponent(q.get("id")!)}`)).report
      } else {
        const old = readReport(window.location.search)
        if (!old.sel.length) throw new ApiError("No report was chosen.", 404)
        const r = await api.post<{ report: StoredReport; reused: boolean }>("/api/report-builder/reports", old)
        report = r.report
        cached = r.reused
        window.history.replaceState(null, "", `${window.location.pathname}?id=${report.id}`)
      }
      if (!alive.current) return
      const initial: Partial<Record<RunKey, RunState>> = {}
      for (const [k, id] of Object.entries(report.ids) as [RunKey, string][]) {
        initial[k] = { id, state: "running", since: Date.now() }
        started.current.add(k)
      }
      // A run that couldn't start stays failed, rather than starting again on every visit.
      for (const [k, error] of Object.entries(report.errors) as [RunKey, string][]) {
        if (initial[k]) continue
        initial[k] = { state: "failed", error }
        started.current.add(k)
      }
      runsRef.current = initial
      setRuns(initial)
      const hidden = knownSections(report.hidden ?? [])
      setOff(hidden)
      editsRef.current = report.edits ?? {}
      savedShift.current = report.shift ?? 0
      setPlan({ id: report.id, createdAt: report.createdAt, expiresAt: report.expiresAt, sel: knownSections(report.sel), inputs: report.inputs, cached, hidden, shareToken: report.shareToken ?? null, fresh: report.fresh === true, scores: report.scores ?? {}, edits: editsRef.current, shift: report.shift ?? 0, queue: report.queue })
    }
    open().catch((e) => {
      if (alive.current) setMissing(e instanceof ApiError && e.status === 404 ? "This report has expired or doesn't exist. Reports are kept for 30 days." : errorReason(e, "The report couldn't be opened."))
    })
    return () => {
      alive.current = false
    }
  }, [user?.inhouse])

  const setRun = useCallback((k: RunKey, s: RunState) => {
    runsRef.current = { ...runsRef.current, [k]: s }
    setRuns(runsRef.current)
  }, [])

  // Store the runs' ids and outcomes with the report, one save after another so
  // an older view never lands last.
  // The queue's own report is saved by the server.
  const queued = !!plan && inQueue(plan)
  const persist = useCallback(() => {
    if (!plan || queued) return
    const ids: Record<string, string> = {}
    const status: Record<string, "done" | "failed"> = {}
    const errors: Record<string, string> = {}
    for (const [k, s] of Object.entries(runsRef.current) as [RunKey, RunState][]) {
      if (s.id) ids[k] = s.id
      if (s.state === "done" || s.state === "failed") status[k] = s.state
      if (s.state === "failed" && s.error) errors[k] = s.error.slice(0, 500)
    }
    const business = runsRef.current.gbp?.data?.facts?.business?.name ?? plan.inputs.name ?? null
    saving.current = saving.current.then(() => api.patch(`/api/report-builder/reports/${plan.id}`, { ids, status, errors, business }).catch(() => undefined))
  }, [plan, queued])

  useEffect(() => {
    if (!plan || !user?.inhouse) return
    const keys = runsFor(plan.sel)
    let timer: ReturnType<typeof setTimeout> | undefined
    let stopped = false
    const tick = async () => {
      let changed = false
      if (queued) {
        // The server starts the checks; this page follows them as they appear, and takes over once it's done.
        const report = await api.get<{ report: StoredReport }>(`/api/report-builder/reports/${plan.id}`).then((r) => r.report, () => null)
        if (!alive.current || stopped) return
        for (const k of report ? keys : []) {
          if (runsRef.current[k]?.id || runsRef.current[k]?.state === "failed") continue
          if (report!.ids[k]) setRun(k, { id: report!.ids[k], state: "running", since: Date.now() })
          else if (report!.status[k] === "failed") setRun(k, { state: "failed", error: report!.errors[k] })
          else if (runsRef.current[k]?.state !== "waiting") setRun(k, { state: "waiting" })
          if (report!.ids[k] || report!.status[k]) started.current.add(k)
        }
        if (report && (!inQueue(report) || report.queue?.startedAt !== plan.queue?.startedAt)) {
          setPlan((p) => (p ? { ...p, queue: report.queue } : p))
          return
        }
      }
      for (const k of keys) {
        if (!alive.current || stopped) {
          // Leaving mid-tick: what started so far is still saved.
          if (changed) persist()
          return
        }
        const r = runsRef.current[k]
        const runDef = RUNS[k]
        if (!r?.id) {
          if (queued || started.current.has(k)) continue
          const dep = runDef.after ? runsRef.current[runDef.after] : undefined
          if (runDef.after && dep?.state !== "done") {
            if (dep?.state === "failed") {
              setRun(k, { state: "failed", error: "It needed another check that didn't finish." })
              changed = true
            } else setRun(k, { state: "waiting" })
            continue
          }
          started.current.add(k)
          try {
            const deps = Object.fromEntries(Object.entries(runsRef.current).map(([key, s]) => [key, s?.data]))
            const id = await runDef.start(plan.inputs, deps, plan.fresh)
            setRun(k, { id, state: "running", since: Date.now() })
            // Saved at once: a reload before the tick ends must not start (and charge for) it again.
            persist()
          } catch (e) {
            if (e instanceof ApiError && e.code === "page_audit_busy") {
              // Two audits already running on the account: this one starts when a slot frees up.
              started.current.delete(k)
              continue
            }
            const tries = (startTries.current.get(k) ?? 0) + 1
            startTries.current.set(k, tries)
            if (isTransient(e) && !timedOut(e) && tries < START_TRIES) {
              // No connection, a timeout, a rate limit: start it again on the next tick.
              started.current.delete(k)
              continue
            }
            setRun(k, { state: "failed", error: errorReason(e, "This check couldn't start.") })
          }
          changed = true
          continue
        }
        if (r.state !== "running") continue
        const overdue = r.since != null && Date.now() - r.since > RUN_LIMIT_MS
        const tooLong = "This check is taking far longer than it should. Try again to start it over."
        try {
          const res = await runDef.poll(r.id, plan.inputs)
          if (res.state === "done") setRun(k, { ...r, state: "done", data: res.data })
          else if (res.state === "failed") setRun(k, { ...r, state: "failed", error: res.error })
          else if (overdue) setRun(k, { ...r, state: "failed", error: tooLong })
          changed ||= res.state !== "running" || overdue
        } catch (e) {
          // A refusal is final; a blip is retried on the next tick, until the time limit.
          if (!isTransient(e) || overdue) {
            setRun(k, { ...r, state: "failed", error: overdue ? tooLong : errorReason(e, "This check stopped answering.") })
            changed = true
          }
        }
      }
      if (changed) persist()
      const open = keys.some((k) => !runsRef.current[k] || ["waiting", "running"].includes(runsRef.current[k]!.state))
      if ((open || queued) && alive.current) timer = setTimeout(tick, TICK_MS)
    }
    void tick()
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [plan, queued, user?.inhouse, setRun, persist, kick])

  // The team's inline edits, saved whole with the report one after another, behind the page's other saves (the
  // server keeps the last). Shown at once; a refused save puts them back and says why, in place.
  const putEdits = useCallback(
    (edits: ReportEdits): Promise<void> => {
      if (!plan) return Promise.reject(new Error("The report isn't open."))
      const before = editsRef.current
      editsRef.current = edits
      setPlan((p) => (p ? { ...p, edits } : p))
      const done = saving.current.then(() => api.patch(`/api/report-builder/reports/${plan.id}`, { edits }))
      saving.current = done.catch(() => undefined)
      return done.then(
        () => undefined,
        (e) => {
          if (alive.current && editsRef.current === edits) {
            editsRef.current = before
            setPlan((p) => (p ? { ...p, edits: before } : p))
          }
          throw new Error(errorReason(e, "Couldn't save. Try again."))
        },
      )
    },
    [plan],
  )
  const saveEdit = useCallback((key: EditKey, path: Path, value: unknown) => putEdits({ ...editsRef.current, [key]: addEdit(editsRef.current[key], path, value) }), [putEdits])
  /** A run's edits dropped (all of them, or those under `under`): its data goes back to what the run returned. */
  const dropEdits = useCallback(
    (key: EditKey, under?: Path) => {
      const list = editsRef.current[key]
      if (!list?.length) return
      const kept = under ? list.filter(([p]) => !under.every((k, i) => p[i] === k)) : []
      if (kept.length === list.length) return
      const next = { ...editsRef.current }
      if (kept.length) next[key] = kept
      else delete next[key]
      putEdits(next).catch(() => {
        if (alive.current) setSaveState("error")
      })
    },
    [putEdits],
  )

  // The ranking bar moved: every ranking in the report shown that many places better or worse than the checks found
  // (with the team's edits), never changing them, so it can always go back. Saved with the report once it rests.
  const moveRankings = (n: number) => {
    if (!plan) return
    const id = plan.id
    setShiftError("")
    setPlan((p) => (p ? { ...p, shift: n } : p))
    clearTimeout(shiftTimer.current)
    shiftTimer.current = setTimeout(() => {
      const done = saving.current.then(() => api.patch(`/api/report-builder/reports/${id}`, { shift: n }))
      saving.current = done.catch(() => undefined)
      done.then(
        () => void (savedShift.current = n),
        (e) => {
          if (!alive.current) return
          setPlan((p) => (p && p.shift === n ? { ...p, shift: savedShift.current } : p))
          setShiftError(errorReason(e, "Couldn't save the bar. Try again."))
        },
      )
    }, 400)
  }

  // A failed section, tried again: its check starts over, as if it had never
  // run, with any check that was waiting on it, and the check it builds on when
  // that one failed (a hidden step, like the Maps audit behind Maps Tracker).
  // The team's edits of those runs go too: they were made to the results being replaced.
  const retry = useCallback(
    (d: Deliverable) => {
      const k = def(d).run
      const next = { ...runsRef.current }
      const dep = RUNS[k].after
      for (const key of Object.keys(RUNS) as RunKey[]) {
        const dependent = RUNS[key].after === k && next[key]?.state === "failed"
        const failedDep = key === dep && next[key]?.state === "failed"
        if (key !== k && !dependent && !failedDep) continue
        delete next[key]
        started.current.delete(key)
        startTries.current.delete(key)
        dropEdits(key)
      }
      runsRef.current = next
      setRuns(next)
      persist()
      setKick((n) => n + 1)
    },
    [persist, dropEdits],
  )

  // An edit to the Maps audit's data (the team's inline editing), saved to the audit itself: the section shows the
  // answer, keeping what the run added to it (the leaderboard).
  const gbpSave = useAuditSave(
    runs.gbp?.id,
    () => runsRef.current.gbp?.data,
    (res) => {
      const r = runsRef.current.gbp
      if (r) setRun("gbp", { ...r, data: { ...r.data, ...res } })
    },
  )

  // The AI posts, once the Maps audit they're written from is in. AI pictures, when on, are made on the server and fill in.
  const gbpRun = runs.gbp
  const postAsk = useRef(0)
  const loadPosts = useCallback(
    async (opts: { regenerate?: number; retryImages?: boolean; quiet?: boolean } = {}) => {
      if (!gbpRun?.id) return
      const { quiet, ...body } = opts
      // Only the latest ask counts: a check on the images, answered late, must not undo a rewrite.
      const n = ++postAsk.current
      if (!quiet) setWriting(true)
      try {
        const res = await api.post<{ posts: GbpPost[] }>("/api/report-builder/post", { gbpAuditId: gbpRun.id, web: plan?.inputs.web, ...body })
        // Unchanged, they stay the same array: a new one would send the shared copy again.
        if (alive.current && n === postAsk.current) setPosts((cur) => (JSON.stringify(cur) === JSON.stringify(res.posts) ? cur : (res.posts ?? [])))
      } catch {
        /* the section shows what it has, with a way to try again */
      } finally {
        if (!quiet && alive.current) setWriting(false)
      }
    },
    [gbpRun?.id, plan?.inputs.web],
  )
  useEffect(() => {
    if (gbpRun?.state === "done" && plan?.sel.includes("aiPost") && !posts.length && !writing) void loadPosts()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gbpRun?.state])
  const imagesPending = !writing && posts.some((p) => p.image === "pending")
  useEffect(() => {
    if (!imagesPending) return
    const t = setInterval(() => void loadPosts({ quiet: true }), 5000)
    return () => clearInterval(t)
  }, [imagesPending, loadPosts])

  // Once shared, the link follows the report: each section that finishes (and the sample post, once written) is
  // sent to it as it comes in, so a link handed over the moment the report started fills in by itself. An edit
  // to the Maps audit's data is sent too.
  const doneRuns = Object.entries(runs)
    .flatMap(([k, r]) => (r?.state === "done" ? [k] : []))
    .sort()
    .join(",")
  useEffect(() => {
    if (!plan?.shareToken || (!doneRuns && !posts.length)) return
    const t = setTimeout(() => {
      const data = Object.fromEntries(Object.entries(runsRef.current).flatMap(([k, r]) => (r?.state === "done" ? [[k, r.data]] : [])))
      api.post(`/api/report-builder/reports/${plan.id}/share`, { data, posts }).catch(() => undefined)
    }, 1500)
    return () => clearTimeout(t)
  }, [plan?.id, plan?.shareToken, doneRuns, posts, runs.gbp?.data])

  // Which sections go to the client, saved with the report.
  const saveSections = () => {
    if (!plan) return
    const hidden = off
    setSaveState("saving")
    // Queued behind the page's own saves: the server merges each into what it last stored.
    const done = saving.current.then(() => api.patch(`/api/report-builder/reports/${plan.id}`, { hidden }))
    saving.current = done.catch(() => undefined)
    done.then(
      () => {
        if (!alive.current) return
        setPlan((p) => (p ? { ...p, hidden } : p))
        setSaveState("saved")
        setTimeout(() => alive.current && setSaveState((s) => (s === "saved" ? "idle" : s)), 1800)
      },
      () => alive.current && setSaveState("error"),
    )
  }

  // An overall score adjusted (or, null, put back to the audit's), saved at once. The runs' data keeps the audit's own.
  const setScore = (k: ScoreKey, v: ScoreAdjust | null) => {
    if (!plan) return
    const before = plan.scores
    const scores = { ...before }
    if (v) scores[k] = v
    else delete scores[k]
    setPlan((p) => (p ? { ...p, scores } : p))
    const done = saving.current.then(() => api.patch(`/api/report-builder/reports/${plan.id}`, { scores }))
    saving.current = done.catch(() => undefined)
    done.catch(() => {
      if (!alive.current) return
      setPlan((p) => (p ? { ...p, scores: before } : p))
      setSaveState("error")
      setTimeout(() => alive.current && setSaveState((s) => (s === "error" ? "idle" : s)), 4000)
    })
  }

  // The same choices and details, run again from scratch as a new report: every
  // tool starts over, past its own cache (the crawl, the profile, the rankings).
  const rebuild = async () => {
    if (!plan) return
    setRebuilding(true)
    try {
      const r = await api.post<{ report: StoredReport }>("/api/report-builder/reports", { sel: plan.sel, inputs: plan.inputs, fresh: true })
      window.location.assign(`${window.location.pathname}?id=${r.report.id}`)
    } catch {
      setRebuilding(false)
    }
  }

  if (loading) return null
  if (!user?.inhouse) {
    return (
      <div className="page">
        <p className="text-[13px] text-muted-foreground">This page isn&apos;t available for this account.</p>
      </div>
    )
  }
  if (missing) {
    return (
      <div className="page space-y-3">
        <p className="text-[13px] text-muted-foreground">{missing}</p>
        <Link href="/dashboard/report-builder" className="inline-flex items-center gap-1.5 text-[13px] font-medium text-brand hover:underline">
          <ArrowLeft className="h-4 w-4" aria-hidden /> Build a report
        </Link>
      </div>
    )
  }
  if (!plan) return null

  const { sel, inputs } = plan
  const shownPosts = editedData("posts", posts, plan.edits.posts)
  const business = runs.gbp?.data?.facts?.business?.name ?? inputs.name ?? (domainOf(inputs.web) || "Your business")
  const runOf = (d: Deliverable) => runs[def(d).run]
  const allDone = runsFor(sel).every((k) => runs[k]?.state === "done" || runs[k]?.state === "failed")
  const shown = sel.filter((d) => !off.includes(d))
  const dirty = off.length !== plan.hidden.length || off.some((d) => !plan.hidden.includes(d))
  const toggle = (d: Deliverable) => {
    setSaveState("idle")
    setOff((cur) => (cur.includes(d) ? cur.filter((x) => x !== d) : [...cur, d]))
  }
  // What a shared link shows: every finished run's data, by run, and the sample posts.
  const shareCopy = () => ({
    data: Object.fromEntries(Object.entries(runs).flatMap(([k, r]) => (r?.state === "done" ? [[k, r.data]] : []))),
    posts,
  })

  return (
    <div className="page space-y-8 print:px-[3px]! print:py-0!">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link href="/dashboard/report-builder" className="inline-flex items-center gap-1.5 text-[13px] font-medium hover:underline">
          <ArrowLeft className="h-4 w-4" aria-hidden /> All reports
        </Link>
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-xs text-muted-foreground">{!allDone ? "Sections still running are left blank in the PDF." : "Untick a section to leave it out of the PDF."}</span>
          <button
            type="button"
            onClick={() => setFreshOpen(true)}
            disabled={rebuilding}
            className="inline-flex h-10 items-center gap-2 rounded-xl border border-border bg-card px-4 text-sm font-semibold transition-colors hover:bg-muted disabled:opacity-50"
            title="Crawl the website and run every check again, without saved results"
          >
            <RefreshCw className={`h-4 w-4 ${rebuilding ? "animate-spin" : ""}`} aria-hidden /> {rebuilding ? "Starting…" : "Run fresh"}
          </button>
          <button
            type="button"
            onClick={() => setEditing((v) => !v)}
            aria-pressed={editing}
            className={`inline-flex h-10 items-center gap-2 rounded-xl px-4 text-sm font-semibold transition-colors ${editing ? "bg-brand text-white hover:bg-brand-deep" : "border border-border bg-card hover:bg-muted"}`}
            title="Change any value in the report before sending it"
          >
            <Pencil className="h-4 w-4" aria-hidden /> {editing ? "Done editing" : "Edit report"}
          </button>
          <button
            type="button"
            onClick={() => setShareOpen(true)}

            className="inline-flex h-10 items-center gap-2 rounded-xl border border-border bg-card px-4 text-sm font-semibold transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
            title={allDone ? "A link the client can open without an account" : "Share now: the client's link fills in as each section finishes"}
          >
            <Share2 className="h-4 w-4" aria-hidden /> {plan.shareToken ? "Shared" : "Share"}
          </button>
          <DownloadSections
            client={business}
            posts={shownPosts}
            sections={shown.map((d) => ({ id: `section-${d}`, title: def(d).title, ready: runOf(d)?.state === "done" && (d !== "aiPost" || posts.length > 0) }))}
          />
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex h-10 items-center gap-2 rounded-xl bg-brand px-5 text-sm font-semibold text-white hover:bg-brand-deep"
            title="Save the whole report as a PDF: choose “Save as PDF” in the print window"
          >
            <Printer className="h-4 w-4" aria-hidden /> Print / PDF
          </button>
        </div>
      </div>

      {queued && (
        <p className="flex items-center gap-2 rounded-xl border border-border bg-card px-4 py-3 text-[13px] print:hidden" role="status">
          <ListOrdered className="h-4 w-4 shrink-0 text-brand" aria-hidden />
          {plan.queue?.startedAt ? "The queue is building this report. You can close the page." : "This report is waiting in the queue. It starts when the ones before it are done."}
        </p>
      )}

      {plan.cached && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-brand/30 bg-brand/5 px-4 py-3 text-[13px] print:hidden">
          <span className="flex items-center gap-2">
            <History className="h-4 w-4 shrink-0 text-brand" aria-hidden />
            Opened from history: this report was built on {day(plan.createdAt)} with the same details, so nothing ran again.
          </span>
          <button type="button" onClick={() => setFreshOpen(true)} disabled={rebuilding} className="font-medium text-brand hover:underline disabled:opacity-50">
            {rebuilding ? "Starting…" : "Run everything fresh"}
          </button>
        </div>
      )}

      {editing && (
        <div className="sticky top-2 z-40 space-y-2.5 rounded-[10px] border border-brand/40 bg-brand-soft/95 px-4 py-2.5 text-[13px] shadow-sm backdrop-blur print:hidden">
          {plan.shift ? (
            <p>
              <b className="font-medium">Editing.</b> The ranking bar is moving every ranking, so values can&apos;t be typed now: set it back to <b className="font-medium">As found</b>{" "}
              to change them, then move it again.
            </p>
          ) : (
            <p>
              <b className="font-medium">Editing.</b> Click any outlined value to change it, or double-click a pin on a map for its rank: Enter or clicking away saves, Esc cancels.
              Totals, averages and positions in lists follow what you change. Maps audit changes are saved to the audit itself; the rest to this report, and the shared link
              shows them.
            </p>
          )}
          <RankingBar value={plan.shift} onChange={moveRankings} error={shiftError} />
        </div>
      )}

      <ReportDocument
        id={plan.id}
        createdAt={plan.createdAt}
        sel={sel}
        inputs={inputs}
        business={business}
        runOf={runOf}
        posts={posts}
        off={off}
        onToggle={toggle}
        postActions={{
          regenerate: (i) => {
            // A post written again replaces the team's edits of it.
            dropEdits("posts", [i])
            void loadPosts({ regenerate: i })
          },
          retryImages: () => void loadPosts({ retryImages: true, quiet: true }),
          reload: () => void loadPosts(),
          busy: writing,
        }}
        // A failed check can be tried again once the queue is done with the report.
        onRetry={queued ? undefined : retry}
        scores={plan.scores}
        onScore={setScore}
        gbpSave={gbpSave}
        edits={plan.edits}
        // The bar moves typed rankings too: typing one while it's moved would be moved again.
        editing={editing && !plan.shift}
        onEdit={saveEdit}
        onResetEdits={dropEdits}
        shift={shownShift}
      />

      {/* Unsaved section choices: a bar floating at the foot of the screen until they're saved or reset. */}
      {(dirty || saveState !== "idle") && (
        <div className="pointer-events-none fixed inset-x-0 bottom-6 z-50 flex justify-center px-4 print:hidden">
          <div className="pointer-events-auto flex items-center gap-3 rounded-2xl border border-white/10 bg-zinc-900 py-2 pl-5 pr-2 text-white shadow-2xl animate-in fade-in slide-in-from-bottom-4 dark:bg-zinc-800">
            <span className="flex items-center gap-2 text-[13px] font-medium">
              {saveState === "saved" ? (
                <>
                  <Check className="h-4 w-4 text-green-400" aria-hidden /> Saved
                </>
              ) : saveState === "error" ? (
                "Couldn\u2019t save. Try again."
              ) : (
                <>
                  <span className="h-2 w-2 rounded-full bg-amber-400" aria-hidden />
                  Unsaved changes · {shown.length} of {sel.length} sections in the report
                </>
              )}
            </span>
            {dirty && (
              <>
                <button type="button" onClick={() => setOff(plan.hidden)} className="h-8 rounded-lg px-3 text-[13px] font-medium text-white/70 transition-colors hover:bg-white/10 hover:text-white">
                  Reset
                </button>
                <button
                  type="button"
                  onClick={saveSections}
                  disabled={saveState === "saving"}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-brand px-4 text-[13px] font-semibold text-white transition-colors hover:bg-brand-deep disabled:opacity-60"
                >
                  {saveState === "saving" && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />} Save
                </button>
              </>
            )}
          </div>
        </div>
      )}

      <AlertDialog open={freshOpen} onOpenChange={setFreshOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Run every check again from scratch?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2">
                <p>
                  This crawls {inputs.web ? domainOf(inputs.web) : "the website"} once again and re-runs every section of this report, the Google Business Profile, the
                  rankings and the rest, instead of using saved results.
                </p>
                <p>It builds a new report with a new ID and can take up to an hour. This report stays in the history.</p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={rebuild}>Yes, run everything again</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <ShareAuditDialog
        auditId={plan.id}
        apiPath="/api/report-builder/reports"
        sharePath="/share/report"
        body={shareCopy}
        expiresAt={plan.expiresAt}
        shareToken={plan.shareToken}
        open={shareOpen}
        onOpenChange={setShareOpen}
        onChange={(token) => setPlan((p) => (p ? { ...p, shareToken: token } : p))}
      />
    </div>
  )
}
