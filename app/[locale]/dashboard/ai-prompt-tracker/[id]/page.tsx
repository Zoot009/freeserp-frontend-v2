"use client"

// One brand's prompts, their latest mention rate per platform, and "Run now".
//
// The rate is the product. Identical prompts measurably return different brand
// lists between runs, so every number here is "named in N of M answers" — never
// a tick or a cross, which would flip between runs and destroy trust.

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { setProjectCrumb } from "@/components/dashboard/crumb-store"
import Link from "next/link"
import { useParams, useRouter, useSearchParams } from "next/navigation"
import { api, ApiError } from "@/lib/api"
import { useAuth } from "@/lib/auth"
import { Icon } from "@/components/dashboard/icons"
import { StatTile } from "@/components/dashboard/primitives"
import { useTranslations } from "next-intl"
import {
  BUY_CREDITS_HREF,
  CREDIT_ACTION_KEYS,
  formatCredits,
  quotePromptRuns,
  useCreditRates,
  usePromptRunQuote,
  type CreditQuote,
  type PromptRunUnit,
} from "@/lib/credits"
import { CreditCostConfirm, CONFIRM_THRESHOLD } from "@/components/dashboard/credit-cost"
import { toast } from "sonner"
import { PlatformMark } from "@/components/dashboard/platform-marks"
import { Dropdown } from "@/components/dashboard/dropdown"
import {
  RunStateCell,
  RateCell,
  CitedCell,
  ProminenceCell,
} from "@/components/dashboard/ai-tracker/run-state-cell"
import {
  ACTIVE_STATUSES,
  deriveRunState,
  isWithinRunWindow,
  nextRunAllowedAt,
  clockTime,
  pct,
  PLATFORM_LABEL,
  PLATFORMS,
  FREQUENCY_OPTIONS,
  frequencyValue,
  runsPerMonth,
  SLUG_TO_PLATFORM,
  untilTime,
  type Platform,
  type PromptRow,
  type RunResult,
  type RunSummary,
} from "@/lib/ai-tracker"
import { ENGINES, ENGINE_NOTE, ENGINE_ORDER } from "@/lib/ai-engines"
import { BrandSettingsModal } from "@/components/dashboard/ai-tracker/brand-settings"
import { ConfirmDialog } from "@/components/dashboard/confirm-dialog"
import { DemoBanner, useDemoGuard } from "@/components/dashboard/demo-banner"
import { DEMO_ID } from "@/lib/demo/shared"
import { AI_TRACKER_CREATE_HREF } from "@/lib/demo/ai-prompt-tracker"

// ───── Types (mirror /api/llm-tracker/projects/:id) ─────────────────────────
// Platform, RunSummary, PromptRow and the status vocabulary live in
// lib/ai-tracker so this page and the prompt-detail page cannot drift apart —
// which is how PENDING and PROCESSING ended up rendering identically here.

type Project = {
  id: string
  name: string
  brandName: string
  brandDomain: string | null
  competitorNames: string[]
  /**
   * The rest of the editable configuration. Optional so a frontend deployed
   * ahead of the backend still typechecks against the older payload — the
   * settings modal simply opens with empty lists rather than crashing.
   */
  brandAliases?: string[]
  competitorDomains?: string[]
  /**
   * What the scorer will and will not match on, derived server-side by
   * withBrandTerms(). `ignored` is why a brand made of ordinary words reports 0%,
   * and the settings modal is where that gets explained and fixed.
   */
  brandTerms?: { matched: string[]; ignored: string[] }
}



/** How often to ask where a run has got to. Samples take 15-75s each. */
const RUN_POLL_MS = 3000

/**
 * Stop polling after this long without the wave settling.
 *
 * Generous, because a full project on a scraper platform genuinely takes many
 * minutes at worker concurrency 8 — but not unbounded, or a wedged run leaves
 * the page polling forever.
 */
const RUN_POLL_TIMEOUT_MS = 10 * 60_000
/** The in-house account's ChatGPT and Gemini answers wait in a cheaper queue, for an hour at most. */
const TEAM_POLL_TIMEOUT_MS = 65 * 60_000

export default function LlmPromptListPage() {
  const router = useRouter()
  const params = useParams<{ id: string }>()
  const searchParams = useSearchParams()
  const projectId = params.id
  const isDemo = projectId === DEMO_ID
  // The demo brand is read-only: every edit, run or schedule change shows the demo prompt.
  const guard = useDemoGuard(isDemo, AI_TRACKER_CREATE_HREF)
  const { user, loading: authLoading } = useAuth()

  const [project, setProject] = useState<Project | null>(null)
  const [prompts, setPrompts] = useState<PromptRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  /**
   * A persistent line for the "nothing happened" outcome, which a toast cannot
   * carry: it scrolls away, and this is precisely the case the user reads as a
   * broken button.
   */
  const [notice, setNotice] = useState("")
  /** Prompt ids with a run POST in flight — the visible half of duplicate prevention. */
  const inflight = useRef<Set<string>>(new Set())
  const [showAdd, setShowAdd] = useState(false)
  /** Prompt id whose platform editor is open — the "also ask Claude this one"
   *  path, which did not exist while platforms were fixed at creation. */
  const [editPlatforms, setEditPlatforms] = useState<string | null>(null)
  /** The prompt the delete dialog is asking about, by id. */
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [showSettings, setShowSettings] = useState(false)
  /**
   * Set while the server is re-scoring this brand's history after a settings
   * change. Purely informational — the rates on screen are still the OLD ones
   * until the rescore lands, and saying so beats letting the user read stale
   * numbers as the result of their edit.
   */
  const [rescoring, setRescoring] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())

  useEffect(() => {
    if (!authLoading && !user) router.push("/login")
  }, [authLoading, user, router])

  const load = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true)
      try {
        const data = await api.get<{ project: Project; prompts: PromptRow[] }>(
          `/api/llm-tracker/projects/${projectId}`,
        )
        setProject(data.project)
        setPrompts(data.prompts)
        // The breadcrumb only has a cuid to work with until the page says what
        // that id is called. Mirrored to sessionStorage by the store, so a hard
        // refresh deep in a brand still shows its name rather than stopping at
        // the section above it.
        setProjectCrumb(projectId, data.project.name)
      } catch (err: unknown) {
        if (err instanceof ApiError && err.status === 404) {
          router.replace("/dashboard/ai-prompt-tracker")
          return
        }
        // Background polls must never surface an error banner over good data.
        if (!silent) setError(err instanceof Error ? err.message : "Failed to load")
      } finally {
        if (!silent) setLoading(false)
      }
    },
    [projectId, router],
  )

  useEffect(() => {
    if (user) void load()
  }, [user, load])

  /**
   * Refresh a few times while a rescore is running.
   *
   * A rescore has no status endpoint and does not need one: it is a bounded
   * recompute over rows we already hold, typically well under a second, and the
   * only observable is that the rates change. So this polls briefly rather than
   * inventing a job-status API for a job nobody needs to watch.
   *
   * The ceiling matters more than the interval. If a rescore is somehow slower
   * than this, the banner clears and the page carries on showing real (if
   * momentarily stale) numbers — which is strictly better than a spinner that
   * never resolves.
   */
  useEffect(() => {
    if (!rescoring) return
    let elapsed = 0
    const RESCORE_POLL_MS = 2000
    const RESCORE_TIMEOUT_MS = 30_000
    const id = setInterval(() => {
      elapsed += RESCORE_POLL_MS
      void load(true)
      if (elapsed >= RESCORE_TIMEOUT_MS) setRescoring(false)
    }, RESCORE_POLL_MS)
    return () => clearInterval(id)
  }, [rescoring, load])

  // Poll while any run is in flight. A sample can take up to ~2 minutes, so this
  // runs for a while — hence `silent`, which never raises a banner.
  //
  // Two independent starters, deliberately. This one catches a run that was
  // already in flight when the page loaded (started in another tab, or before a
  // refresh). `runNow` starts the other one from the run ids the POST returns,
  // because waiting to OBSERVE a PENDING row is exactly the race that used to
  // leave the table frozen: the old code refetched once after 1200ms and, if the
  // row had not committed yet, `hasActive` stayed false and no interval was ever
  // installed.
  const hasActive = useMemo(
    () => prompts.some((p) => p.runs.some((r) => ACTIVE_STATUSES.has(r.status))),
    [prompts],
  )
  useEffect(() => {
    if (!hasActive) return
    const id = setInterval(() => void load(true), RUN_POLL_MS)
    return () => clearInterval(id)
  }, [hasActive, load])

  // The explicit poller, owned by runNow. Stops itself once nothing is active
  // and the deadline guards a wave that dies without ever reporting.
  const pollTimer = useRef<ReturnType<typeof setInterval> | null>(null)
  const pollDeadline = useRef(0)
  const stopPolling = useCallback(() => {
    if (pollTimer.current) clearInterval(pollTimer.current)
    pollTimer.current = null
  }, [])
  useEffect(() => stopPolling, [stopPolling])

  const startPolling = useCallback(() => {
    pollDeadline.current = Date.now() + (user?.inhouse ? TEAM_POLL_TIMEOUT_MS : RUN_POLL_TIMEOUT_MS)
    stopPolling()
    pollTimer.current = setInterval(() => {
      if (Date.now() > pollDeadline.current) {
        stopPolling()
        return
      }
      void load(true)
    }, RUN_POLL_MS)
    // Fire once immediately rather than waiting a full interval to show anything.
    void load(true)
  }, [load, stopPolling, user?.inhouse])

  // Hand back to the state-derived poller once every run has settled.
  useEffect(() => {
    if (pollTimer.current && !hasActive) stopPolling()
  }, [hasActive, stopPolling])

  /**
   * ?new=1 opens the add-prompts dialog.
   *
   * It used to open only when the brand had NO prompts — written for the one
   * caller that existed then, "brand just created, don't make them find the
   * button". Every other caller is now an explicit "Add prompts" click (the
   * assistant pages' header and board actions, the coverage panel, the empty
   * states), and for a brand that already tracks something those navigated here
   * and then did nothing at all. The parameter means what it says: open it.
   *
   * The ref guards against reopening on a re-render; `project` gates it until
   * the page has something to add to.
   */
  const openedNew = useRef(false)
  useEffect(() => {
    if (searchParams.get("new") === "1" && !openedNew.current && project && !isDemo) {
      openedNew.current = true
      setShowAdd(true)
    }
  }, [searchParams, project, isDemo])

  /**
   * Close, and drop the ?new= / ?platform= that opened it.
   *
   * Cleared on close rather than on open: the modal reads `platform` for its
   * initial selection as it mounts, so stripping the query in the same tick
   * would race it and land the user on ChatGPT after they asked for Gemini.
   */
  const closeAdd = useCallback(() => {
    setShowAdd(false)
    if (searchParams.get("new") === "1") {
      router.replace(`/dashboard/ai-prompt-tracker/${projectId}`, { scroll: false })
    }
  }, [searchParams, router, projectId])

  // What "Run all" will cost: every chosen prompt on every assistant it tracks,
  // each at that assistant's own rate. One total rather than a label per rate,
  // which would leave the addition to the reader right as they decide.
  const runUnits = useMemo<PromptRunUnit[]>(() => {
    const chosen = selected.size > 0 ? prompts.filter((p) => selected.has(p.id)) : prompts
    return chosen.flatMap((p) =>
      (p.platforms.length ? p.platforms : (["chat_gpt"] as Platform[])).map((platform) => ({
        platform,
        samples: p.samplesPerRun,
      })),
    )
  }, [prompts, selected])
  const runQuote = usePromptRunQuote(runUnits)
  const { rates } = useCreditRates()
  const tc = useTranslations("credits")
  const [confirmRun, setConfirmRun] = useState(false)

  /**
   * Report what the 202 actually said.
   *
   * The response body was previously discarded entirely, which is why "already
   * run this hour" reached the user as a button that flashed and did nothing.
   * The server dedupes on (prompt, platform, calendar hour), so a re-run inside
   * the hour returns `{runIds: [], skipped: n}` — a success, with no work done.
   */
  const reportRunOutcome = useCallback((res: RunResult) => {
    const started = res.runIds?.length ?? 0
    if (started > 0) {
      toast.success(`Started ${started} run${started === 1 ? "" : "s"}.`, {
        description: user?.inhouse ? "Answers usually arrive in a few minutes." : "Answers arrive in about a minute.",
      })
    }
    if (res.refused > 0) {
      toast.error(`${res.refused} run${res.refused === 1 ? "" : "s"} skipped — not enough credits.`)
    }
    if (res.skipped > 0) {
      const at = res.outcomes?.find((o) => o.status === "skipped")?.existingRunAt
      const when = at ? ` You can run them again after ${clockTime(nextRunAllowedAt(at))}.` : ""
      if (started === 0 && res.refused === 0) {
        // Nothing happened at all. This is the case that read as a broken button,
        // so it gets a persistent notice rather than a toast that scrolls away.
        setNotice(
          `Already run in the last hour — nothing was charged, and the numbers below are the same ones.${when}`,
        )
      } else {
        toast.info(
          `${res.skipped} already ran in the last hour — nothing was charged for those.${when}`,
        )
      }
    }
  }, [])

  const runNow = async (promptIds?: string[]) => {
    const ids = promptIds ?? prompts.map((p) => p.id)
    // Client-side duplicate guard. The server's hour bucket makes a double-click
    // free, but it also makes it INVISIBLE — the second click would just report
    // "skipped". Refusing here means the guard is something the user can see.
    if (ids.some((id) => inflight.current.has(id))) return
    ids.forEach((id) => inflight.current.add(id))

    setBusy(true)
    setNotice("")
    try {
      const res = await api.post<RunResult>(
        `/api/llm-tracker/projects/${projectId}/run`,
        promptIds ? { promptIds } : {},
      )
      setSelected(new Set())
      reportRunOutcome(res)
      // Poll from the ids we were handed, not from a hopeful refetch.
      if ((res.runIds?.length ?? 0) > 0) startPolling()
      else void load(true)
    } catch (err: unknown) {
      // 402 is handled globally by the quota upsell modal via the api client.
      if (!(err instanceof ApiError && err.status === 402)) {
        setError(err instanceof Error ? err.message : "Failed to start run")
      }
    } finally {
      ids.forEach((id) => inflight.current.delete(id))
      setBusy(false)
    }
  }

  /**
   * Change one prompt's cadence.
   *
   * Optimistic, because the dropdown must not sit on the old value while the
   * request flies — that reads as the click not registering. On failure the row
   * is resynced from the server rather than left showing a lie.
   */
  const updateSchedule = async (promptId: string, checkFrequency: number | null) => {
    setPrompts((prev) =>
      prev.map((p) =>
        p.id === promptId
          ? {
              ...p,
              autoRunEnabled: checkFrequency != null,
              checkFrequency: checkFrequency ?? p.checkFrequency,
              // Cleared rather than guessed: the server decides the next run, and
              // showing a countdown we invented would be wrong by whatever the
              // round-trip took.
              nextScheduledRun: null,
            }
          : p,
      ),
    )
    try {
      const updated = await api.patch<PromptRow>(
        `/api/llm-tracker/projects/${projectId}/prompts/${promptId}`,
        { checkFrequency },
      )
      setPrompts((prev) => prev.map((p) => (p.id === promptId ? { ...p, ...updated } : p)))
    } catch (err: unknown) {
      toast.error(err instanceof ApiError ? err.message : "Couldn't change the schedule.")
      void load(true)
    }
  }

  /**
   * Change which assistants a prompt runs on.
   *
   * The add endpoint uses skipDuplicates, so re-submitting the same question
   * with Claude ticked silently kept the original platforms — the prompt was
   * "already tracked" and nothing changed. This is the path that was missing:
   * it widens the existing prompt rather than making a second one, so the
   * ChatGPT history stays attached to the question it belongs to.
   *
   * Optimistic like updateSchedule, and for the same reason — the table's rows
   * ARE the platform list, so a new row has to appear on the click rather than
   * a round-trip later. On failure the previous set is put back rather than
   * leaving the table claiming an assistant the server never accepted.
   */
  const updatePlatforms = async (promptId: string, platforms: Platform[]) => {
    const before = prompts.find((p) => p.id === promptId)?.platforms
    setPrompts((prev) => prev.map((p) => (p.id === promptId ? { ...p, platforms } : p)))
    try {
      const updated = await api.patch<PromptRow>(
        `/api/llm-tracker/projects/${projectId}/prompts/${promptId}`,
        { platforms },
      )
      setPrompts((prev) => prev.map((p) => (p.id === promptId ? { ...p, ...updated } : p)))
    } catch (err: unknown) {
      if (before) {
        setPrompts((prev) => prev.map((p) => (p.id === promptId ? { ...p, platforms: before } : p)))
      }
      toast.error(err instanceof ApiError ? err.message : "Couldn't change the platforms.")
      throw err
    }
  }

  /**
   * Delete a prompt, and put it back if the server refuses.
   *
   * The optimistic removal was already here; what was missing is the other half
   * of it. There was no catch, so a failed delete left the row gone from the
   * table with nothing said -- it reappeared a moment later when load() finished
   * and looked like a glitch rather than a refusal. And because the caller did
   * `void deletePrompt(...)`, the rejection had nowhere to go at all.
   */
  const deletePrompt = async (promptId: string) => {
    const before = prompts
    setPrompts((prev) => prev.filter((p) => p.id !== promptId))
    try {
      await api.delete(`/api/llm-tracker/projects/${projectId}/prompts/${promptId}`)
      toast.success("Prompt deleted.")
    } catch (err: unknown) {
      setPrompts(before)
      toast.error(err instanceof ApiError ? err.message : "Couldn't delete the prompt.")
    } finally {
      void load(true)
    }
  }

  // Looked up rather than held in state, so the editor closes by itself if the
  // prompt is deleted (or vanishes on a poll) while it is open.
  const editing = useMemo(
    () => prompts.find((p) => p.id === editPlatforms) ?? null,
    [prompts, editPlatforms],
  )
  // Same reason: if a poll removes the row out from under an open dialog, the
  // dialog goes rather than confirming a delete of something already gone.
  const pendingDelete = useMemo(
    () => prompts.find((p) => p.id === confirmDelete) ?? null,
    [prompts, confirmDelete],
  )

  const summary = useMemo(() => {
    const latest = prompts
      .map((p) => p.runs.find((r) => r.status === "COMPLETED"))
      .filter((r): r is RunSummary => !!r)
    if (latest.length === 0) return null
    const mentioned = latest.filter((r) => (r.mentionRate ?? 0) > 0).length
    const avg = latest.reduce((s, r) => s + (r.mentionRate ?? 0), 0) / latest.length
    return { tracked: prompts.length, mentioned, of: latest.length, avg }
  }, [prompts])

  if (authLoading || loading || !project) {
    return (
      <div className="page" style={{ color: "var(--text-mute)", fontSize: 13, padding: 60, textAlign: "center" }}>
        Loading…
      </div>
    )
  }

  return (
    <div className="page">
      {isDemo && <DemoBanner createHref={AI_TRACKER_CREATE_HREF} />}
      <div className="page-h">
        <div>
          <div className="tiny muted">
            <Link href="/dashboard/ai-prompt-tracker">AI Prompt Tracker</Link> · {project.brandName}
          </div>
          <h1>{project.name}</h1>
        </div>
        <div className="row" style={{ gap: 8 }}>
          <button className="btn" onClick={guard(() => setShowSettings(true))}>
            <Icon.settings /> Brand settings
          </button>
          <button className="btn" onClick={guard(() => setShowAdd(true))}>
            <Icon.plus /> Add prompts
          </button>
          <button
            className="btn primary"
            disabled={busy || prompts.length === 0}
            onClick={guard(() => {
              // A whole project across the dear assistants runs to dozens of
              // credits, so a big run is confirmed rather than just labelled.
              if (runQuote.applies && (runQuote.cost ?? 0) >= CONFIRM_THRESHOLD) setConfirmRun(true)
              else void runNow(selected.size > 0 ? [...selected] : undefined)
            })}
          >
            <Icon.refresh /> {selected.size > 0 ? `Run ${selected.size}` : "Run all"}
          </button>
        </div>
      </div>

      <RunCost quote={runQuote} />
      <CreditCostConfirm
        action={CREDIT_ACTION_KEYS.llmPromptSample}
        cost={runQuote.cost}
        title={selected.size > 0 ? `Run ${selected.size}` : "Run all"}
        open={confirmRun}
        onOpenChange={setConfirmRun}
        onConfirm={() => void runNow(selected.size > 0 ? [...selected] : undefined)}
      />

      {summary && (
        <div className="grid g-3" style={{ marginBottom: 16 }}>
          <StatTile lbl="Prompts tracked" val={summary.tracked} />
          <StatTile
            lbl="Prompts you appear in"
            val={`${summary.mentioned} of ${summary.of}`}
            tip="at least one answer named you"
          />
          <StatTile lbl="Average mention rate" val={pct(summary.avg)} tip="across completed runs" />
        </div>
      )}

      <div className="card tight" style={{ marginBottom: 12 }}>
        <div className="tiny muted" style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
          <Icon.info size={13} />
          <span>
            AI answers vary between runs, so each prompt is asked {prompts[0]?.samplesPerRun ?? 3} times
            per platform and scored as a rate. A single tick would flip run to run.
          </span>
        </div>
      </div>

      {rescoring && (
        <div className="card tight" style={{ marginBottom: 12 }}>
          <div className="row" style={{ gap: 8, alignItems: "flex-start" }}>
            <Icon.refresh />
            <div className="tiny" style={{ flex: 1 }}>
              <span className="b">Rechecking your history. </span>
              <span className="muted">
                Every answer already collected is being re-read against the new
                settings, so the rates below may still show the old ones for a
                moment. Nothing is being re-run and nothing is charged.
              </span>
            </div>
          </div>
        </div>
      )}

      {notice && (
        <div className="card tight" style={{ marginBottom: 12 }}>
          <div className="row" style={{ gap: 8, alignItems: "flex-start" }}>
            <Icon.info size={13} />
            <div className="tiny" style={{ flex: 1 }}>
              <span className="b">Already run — nothing was charged. </span>
              <span className="muted">{notice}</span>
            </div>
            <button type="button" className="icon-btn" aria-label="Dismiss" onClick={() => setNotice("")}>
              <Icon.close />
            </button>
          </div>
        </div>
      )}
      {error && (
        <div className="card" style={{ padding: 16, marginBottom: 16, color: "var(--neg)", fontSize: 13 }}>
          {error}
          <div style={{ marginTop: 10 }}>
            <button type="button" className="btn sm" onClick={() => void load()}>
              Try again
            </button>
          </div>
        </div>
      )}

      <div className="card" style={{ padding: 0 }}>
        {prompts.length === 0 ? (
          <div style={{ padding: "40px 32px", textAlign: "center", color: "var(--text-mute)", fontSize: 13 }}>
            No prompts yet — add the questions your buyers ask AI.
          </div>
        ) : (
          <div className="tbl-scroll">
            {/* `flush` because this table fills a padding:0 card. Without it the
                table draws its own frame just inside the card's — and, worse, the
                first/last-child side borders land on the CONTINUATION rows of a
                rowSpan'd group, boxing the second platform of a prompt in a
                stray rectangle mid-table. Invisible until a prompt tracked more
                than one assistant, which is now the point of the page. */}
            <table className="tbl flush" style={{ minWidth: 900 }}>
              <thead>
                <tr>
                  <th style={{ width: 40 }}>
                    <input
                      type="checkbox"
                      checked={selected.size > 0 && selected.size === prompts.length}
                      onChange={(e) => setSelected(e.target.checked ? new Set(prompts.map((p) => p.id)) : new Set())}
                      aria-label="Select all"
                    />
                  </th>
                  <th>Prompt</th>
                  <th>Platform</th>
                  {/* Status was never a column: it was smuggled into Mention
                      rate, where PENDING and PROCESSING rendered identically. */}
                  {/* Widths and alignment come from the .llm-c-* classes in
                      dashboard.css, which reserve each column's widest SETTLED
                      state so a run finishing mid-poll cannot re-measure the
                      table. Prompt carries no floor — it is the flex column
                      that absorbs whatever the others give up. */}
                  <th className="llm-c-status">Status</th>
                  <th className="llm-c-rate">Mention rate</th>
                  <th className="llm-c-cited">Cited</th>
                  <th className="llm-c-prom">Prominence</th>
                  <th className="llm-c-sched">Schedule</th>
                  <th style={{ width: 150 }} />
                </tr>
              </thead>
              <tbody>
                {prompts.flatMap((p) => {
                  const tracked = p.platforms.length ? p.platforms : (["chat_gpt"] as Platform[])
                  // "Run now" is one button per PROMPT, but the hour bucket the
                  // server dedupes on is per (prompt, platform). Gating it on the
                  // first platform's run — which is what it did — left an
                  // assistant added minutes ago unrunnable for up to an hour,
                  // because ChatGPT happened to have answered already. Blocked
                  // only when there is nothing left to run.
                  const runNowIn = tracked.filter((pl) => {
                    const r = p.runs.find((x) => x.platform === pl)
                    return !(r && ACTIVE_STATUSES.has(r.status)) && !isWithinRunWindow(r)
                  })
                  const groupActive = tracked.some((pl) => {
                    const r = p.runs.find((x) => x.platform === pl)
                    return !!r && ACTIVE_STATUSES.has(r.status)
                  })
                  // The earliest moment any tracked assistant opens up again —
                  // what the disabled button should promise.
                  const opensAt = tracked
                    .map((pl) => p.runs.find((x) => x.platform === pl))
                    .filter((r): r is RunSummary => !!r && isWithinRunWindow(r))
                    .map((r) => nextRunAllowedAt(r.runAt).getTime())
                    .sort((a, b) => a - b)[0]
                  // Run now and Retry both re-run the prompt on whatever is not
                  // already in this hour's bucket, so both are priced on that.
                  const rowCost = runQuote.applies
                    ? quotePromptRuns(rates, runNowIn.map((pl) => ({ platform: pl, samples: p.samplesPerRun })))
                    : null
                  const priced = (label: string) =>
                    rowCost ? tc("withCost", { label, count: rowCost, n: formatCredits(rowCost) }) : label

                  return tracked.map((platform, idx) => {
                    const run = p.runs.find((r) => r.platform === platform)
                    const state = deriveRunState(run)
                    return (
                      <tr key={`${p.id}-${platform}`} className={idx === 0 ? "llm-grp" : undefined}>
                        {idx === 0 ? (
                          <td rowSpan={tracked.length}>
                            <input
                              type="checkbox"
                              checked={selected.has(p.id)}
                              onChange={(e) =>
                                setSelected((prev) => {
                                  const next = new Set(prev)
                                  if (e.target.checked) next.add(p.id)
                                  else next.delete(p.id)
                                  return next
                                })
                              }
                              aria-label="Select prompt"
                            />
                          </td>
                        ) : null}
                        {idx === 0 ? (
                          // `.kw` goes on the link, not on the <td>. It carries
                          // `display: block`, and a table-cell forced to block is
                          // pulled out of the row by CSS table fixup — which is
                          // what drew that stray rule under the prompt column,
                          // sized to the cell rather than to the row.
                          <td rowSpan={tracked.length}>
                            <Link
                              className="kw llm-prompt-link"
                              href={`/dashboard/ai-prompt-tracker/${projectId}/${p.id}`}
                              title={p.prompt}
                            >
                              {p.prompt}
                            </Link>
                          </td>
                        ) : null}
                        <td>
                          <span className="llm-plat">
                            <PlatformMark id={platform} size={15} />
                            {PLATFORM_LABEL[platform]}
                          </span>
                          {/* Under the LAST assistant of the group, because that
                              is where the list of them visibly ends — and the
                              list was previously a dead end: a prompt created
                              against ChatGPT could never be asked of Claude. */}
                          {idx === tracked.length - 1 && (
                            <button
                              type="button"
                              className="llm-plat-add"
                              onClick={guard(() => setEditPlatforms(p.id))}
                              title={`Choose which AI assistants answer "${p.prompt}"`}
                            >
                              {p.platforms.length >= PLATFORMS.length ? (
                                "Edit AIs"
                              ) : (
                                <>
                                  <Icon.plus /> Add AI
                                </>
                              )}
                            </button>
                          )}
                        </td>
                        <td className="llm-c-status">
                          <RunStateCell
                            state={state}
                            onRetry={state.kind === "failed" ? guard(() => void runNow([p.id])) : undefined}
                            retryTitle={rowCost ? priced("Retry") : undefined}
                          />
                        </td>
                        <td className="llm-c-rate">
                          <RateCell
                            state={state}
                            rate={run?.mentionRate ?? null}
                            change={run?.change ?? null}
                          />
                        </td>
                        <td className="llm-c-cited">
                          <CitedCell state={state} rate={run?.citationRate ?? null} />
                        </td>
                        <td className="llm-c-prom">
                          <ProminenceCell state={state} value={run?.avgProminence ?? null} />
                        </td>
                        {/* Cadence is a per-prompt property, so it belongs with the
                            other per-prompt cells in the rowSpan'd group — not
                            repeated once per platform row. */}
                        {idx === 0 ? (
                          <td rowSpan={tracked.length} className="llm-c-sched">
                            <Dropdown
                              ariaLabel={`Run frequency for "${p.prompt}"`}
                              value={frequencyValue(p)}
                              options={FREQUENCY_OPTIONS}
                              onChange={guard((v: string) => void updateSchedule(p.id, v === "off" ? null : Number(v)))}
                              /* The table lives in .tbl-scroll, which clips an
                                 absolutely positioned menu. */
                              portal
                            />
                            {p.autoRunEnabled && p.nextScheduledRun ? (
                              <div className="tiny muted llm-next-run">
                                Next {untilTime(p.nextScheduledRun)}
                              </div>
                            ) : null}
                          </td>
                        ) : null}
                        {idx === 0 ? (
                          <td rowSpan={tracked.length}>
                            <div className="row" style={{ gap: 4 }}>
                              {/* The prompt text has always linked here, but a
                                  link that looks like body copy is not an
                                  affordance — the row now says where it goes. */}
                              <Link
                                className="btn sm"
                                href={`/dashboard/ai-prompt-tracker/${projectId}/${p.id}`}
                                title={`Open "${p.prompt}" — every answer, run by run`}
                              >
                                View
                              </Link>
                              <button
                                className="icon-btn"
                                title={
                                  groupActive && runNowIn.length === 0
                                    ? "Already running"
                                    : runNowIn.length === 0 && opensAt
                                      ? `Already run on every assistant this hour — re-runs open at ${clockTime(new Date(opensAt))}`
                                      : priced(
                                          runNowIn.length < tracked.length
                                            ? `Run now on ${runNowIn.map((pl) => PLATFORM_LABEL[pl]).join(", ")}`
                                            : "Run now",
                                        )
                                }
                                disabled={busy || runNowIn.length === 0}
                                onClick={guard(() => void runNow([p.id]))}
                              >
                                <Icon.refresh />
                              </button>
                              {/* Asks first. This button used to delete on the
                                  single click, and it sits directly beside Run
                                  now in a dense table -- so the cheapest misclick
                                  in the product destroyed a prompt and every
                                  answer collected for it. */}
                              <button
                                className="icon-btn"
                                title="Remove"
                                onClick={guard(() => setConfirmDelete(p.id))}
                              >
                                <Icon.trash size={13} />
                              </button>
                            </div>
                          </td>
                        ) : null}
                      </tr>
                    )
                  })
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* What deleting actually costs is the history, not the row: the answers
          were paid for once and there is no way to collect them again for a
          date that has passed. So the dialog counts them rather than asking
          "are you sure?" about nothing in particular. */}
      <ConfirmDialog
        open={!!pendingDelete}
        danger
        busy={deleting}
        title="Delete this prompt?"
        confirmLabel="Delete prompt"
        body={
          pendingDelete ? (
            <>
              &ldquo;{pendingDelete.prompt}&rdquo;
              {(() => {
                const done = pendingDelete.runs.filter((r) => r.status === "COMPLETED").length
                return done > 0
                  ? ` — this also deletes ${done} completed run${done === 1 ? "" : "s"} and the answers behind them. Credits already spent aren't refunded, and a past date can't be collected again.`
                  : " — it hasn't been run yet, so there's no history to lose."
              })()}
            </>
          ) : null
        }
        onClose={() => setConfirmDelete(null)}
        onConfirm={async () => {
          if (!pendingDelete) return
          setDeleting(true)
          await deletePrompt(pendingDelete.id)
          setDeleting(false)
          setConfirmDelete(null)
        }}
      />

      {editing && (
        <PlatformsModal
          prompt={editing}
          onClose={() => setEditPlatforms(null)}
          onSave={async (next) => {
            await updatePlatforms(editing.id, next)
            setEditPlatforms(null)
          }}
        />
      )}

      {showSettings && project && (
        <BrandSettingsModal
          project={project}
          onClose={() => setShowSettings(false)}
          onSaved={(updated, isRescoring) => {
            setShowSettings(false)
            // Take the server's copy: it carries the freshly derived brandTerms,
            // so reopening the modal shows what is now ignored rather than what
            // was ignored before the edit.
            setProject((prev) => (prev ? { ...prev, ...updated } : prev))
            setRescoring(isRescoring)
            toast.success(
              isRescoring ? "Saved — rechecking your history" : "Brand settings saved",
            )
            if (!isRescoring) void load(true)
          }}
          onDeleted={() => {
            setShowSettings(false)
            toast.success("Brand deleted")
            router.replace("/dashboard/ai-prompt-tracker")
          }}
        />
      )}

      {showAdd && (
        <AddPromptsModal
          projectId={projectId}
          initialPlatform={SLUG_TO_PLATFORM[searchParams.get("platform") ?? ""]}
          onClose={closeAdd}
          onAdded={({ runIds }) => {
            closeAdd()
            setNotice("")
            // Runs already started, so poll from their ids rather than hoping a
            // refetch happens to observe a PENDING row.
            if (runIds && runIds.length > 0) startPolling()
            else void load(true)
          }}
        />
      )}
    </div>
  )
}

// Labels and notes come from lib/ai-engines.ts rather than being restated here.
// This list used to carry its own copy and drifted: it claimed Perplexity and
// Claude have "no prominence", which was a capability flag that no longer
// exists — prominence is derived from where the brand appears in the answer
// TEXT (llmMetrics.ts scoreSample) and is computed on all four.
const ALL_PLATFORMS: { key: Platform; label: string; note: string }[] = ENGINE_ORDER.map((key) => ({
  key,
  label: ENGINES[key].label,
  note: ENGINE_NOTE[key],
}))

/**
 * Which assistants answer one prompt.
 *
 * The gap this fills: platforms were chosen once, when the prompt was created,
 * and POST /prompts skips duplicates — so a user who later wanted the same
 * question asked of Claude had no move except deleting the prompt and losing
 * its ChatGPT history. Runs are keyed by (prompt, platform), so widening the
 * set starts a fresh history beside the existing one and disturbs nothing.
 *
 * Removing is deliberately allowed too, and deliberately explained: the runs
 * are NOT deleted, they stop being shown, and putting the assistant back brings
 * them straight back. That is worth a sentence — "remove" next to a number the
 * user paid for otherwise reads as destroying it.
 */
function PlatformsModal({
  prompt,
  onClose,
  onSave,
}: {
  prompt: PromptRow
  onClose: () => void
  onSave: (platforms: Platform[]) => Promise<void>
}) {
  // Kept in PLATFORMS order rather than click order, matching what the server
  // stores — otherwise the table's rows reshuffle after a save.
  const [chosen, setChosen] = useState<Platform[]>(prompt.platforms)
  const [saving, setSaving] = useState(false)

  const toggle = (k: Platform) =>
    setChosen((prev) =>
      prev.includes(k) ? prev.filter((x) => x !== k) : PLATFORMS.filter((x) => prev.includes(x) || x === k),
    )

  const added = chosen.filter((k) => !prompt.platforms.includes(k))
  const removed = prompt.platforms.filter((k) => !chosen.includes(k))
  /** Assistants this prompt has actually been run on — what "remove" hides. */
  const measured = new Set(prompt.runs.map((r) => r.platform))

  // Only what is being ADDED has a price: the assistants already tracked are
  // already in the "Run all" quote at the top of the page.
  const addQuote = usePromptRunQuote(added.map((platform) => ({ platform, samples: prompt.samplesPerRun })))

  const submit = async () => {
    setSaving(true)
    try {
      await onSave(chosen)
    } catch {
      // updatePlatforms has already rolled the table back and raised a toast.
      // Staying open leaves the user's selection intact to try again.
      setSaving(false)
    }
  }

  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-h">
          <div className="t">Track on other AI</div>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <Icon.close />
          </button>
        </div>
        <div className="modal-b" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div className="llm-q" style={{ fontSize: 15 }}>
            {prompt.prompt}
          </div>
          <div className="tiny muted">
            Each assistant answers this question separately and keeps its own history, so the same
            prompt can be compared across them.
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {ALL_PLATFORMS.map((pl) => {
              const on = chosen.includes(pl.key)
              return (
                <button
                  key={pl.key}
                  type="button"
                  className={`llm-plat-card ${on ? "on" : ""}`}
                  aria-pressed={on}
                  onClick={() => toggle(pl.key)}
                >
                  <PlatformMark id={pl.key} size={17} />
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span className="n">{pl.label}</span>
                    <span className="d">{pl.note}</span>
                  </span>
                  {/* "Already has results" is the fact that decides whether
                      un-ticking this box is cheap or throws a chart away. */}
                  {measured.has(pl.key) && !on && (
                    <span className="tiny" style={{ color: "var(--warn)", whiteSpace: "nowrap" }}>
                      hides history
                    </span>
                  )}
                </button>
              )
            })}
          </div>

          {chosen.length === 0 && (
            <div className="tiny" style={{ color: "var(--warn)" }}>
              A prompt has to run on at least one assistant. Delete it from the table instead.
            </div>
          )}
          {removed.length > 0 && chosen.length > 0 && (
            <div className="tiny muted">
              {removed.map((k) => PLATFORM_LABEL[k]).join(", ")} will stop running. Past runs are
              kept — turn the assistant back on and its history reappears.
            </div>
          )}
          {added.length > 0 && (
            <div className="tiny muted">
              {added.map((k) => PLATFORM_LABEL[k]).join(", ")} starts empty. Hit Run now on the row
              to get the first answers.
            </div>
          )}
        </div>
        <div className="modal-f split">
          <RunCost quote={addQuote} />
          <div className="row" style={{ gap: 8 }}>
            <button type="button" className="btn" onClick={onClose} disabled={saving}>
              Cancel
            </button>
            <button
              type="button"
              className="btn primary"
              disabled={saving || chosen.length === 0 || (added.length === 0 && removed.length === 0)}
              onClick={() => void submit()}
            >
              {saving ? "Saving…" : "Save"}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

function AddPromptsModal({
  projectId,
  initialPlatform,
  onClose,
  onAdded,
}: {
  projectId: string
  /** From ?platform= — the assistant whose page sent the user here. */
  initialPlatform?: Platform
  onClose: () => void
  /** `runIds` is non-empty when the user chose "Add & run" and runs started. */
  onAdded: (result: { runIds?: string[] }) => void
}) {
  const [text, setText] = useState("")
  const [platforms, setPlatforms] = useState<Platform[]>([initialPlatform ?? "chat_gpt"])
  const [samples, setSamples] = useState(3)
  // "off" by default: adding prompts and committing to recurring spend are two
  // different decisions, and the second should be opted into.
  const [freq, setFreq] = useState("off")
  const [busyMode, setBusyMode] = useState<"add" | "run" | null>(null)
  const loading = busyMode !== null
  const [error, setError] = useState("")

  const prompts = useMemo(
    () => Array.from(new Set(text.split("\n").map((l) => l.trim()).filter(Boolean))),
    [text],
  )
  const tooLong = prompts.filter((p) => p.length > 500)
  const disabled =
    loading || prompts.length === 0 || platforms.length === 0 || tooLong.length > 0

  // Each prompt on each assistant at that assistant's own rate, summed.
  const addQuote = usePromptRunQuote(prompts.flatMap(() => platforms.map((platform) => ({ platform, samples }))))
  const [confirmRun, setConfirmRun] = useState(false)

  const toggle = (p: Platform) =>
    setPlatforms((prev) => (prev.includes(p) ? prev.filter((x) => x !== p) : [...prev, p]))

  /**
   * Add, and optionally run what was just added.
   *
   * Two calls rather than a server-side `autoRun` flag: the prompts ARE created
   * even if the run is refused for credits, so a 402 status on the combined
   * request would misreport what happened — and would bypass the global upsell
   * modal that the api client fires on a 402 from the run endpoint.
   */
  const submit = async (mode: "add" | "run") => {
    setError("")
    setBusyMode(mode)
    try {
      const res = await api.post<{
        added: number
        requested: number
        /** Prompts that already existed and gained one of the chosen assistants. */
        widened?: number
        prompts?: { id: string }[]
      }>(
        `/api/llm-tracker/projects/${projectId}/prompts`,
        { prompts, platforms, samplesPerRun: samples, checkFrequency: freq === "off" ? null : Number(freq) },
      )
      const widened = res.widened ?? 0
      // "Already tracked" used to be the whole story for a duplicate, which was
      // wrong the moment re-submitting one started adding assistants to it —
      // that is a real change and reporting it as nothing is how the feature
      // reads as broken.
      if (widened > 0) {
        toast.success(
          `${widened} ${widened === 1 ? "prompt is" : "prompts are"} now tracked on ${platforms
            .map((x) => PLATFORM_LABEL[x])
            .join(" and ")} too.`,
        )
      }
      const dupes = res.requested - res.added - widened
      if (dupes > 0) {
        toast.info(
          `${dupes} ${dupes === 1 ? "prompt was" : "prompts were"} already tracked on ${
            platforms.length === 1 ? "that assistant" : "those assistants"
          }.`,
        )
      }

      const ids = (res.prompts ?? []).map((x) => x.id)
      if (mode === "add" || ids.length === 0) {
        toast.success(`Added ${res.added} prompt${res.added === 1 ? "" : "s"}.`)
        onAdded({})
        return
      }

      // Close first: the prompts are saved either way, so a run failure must
      // never make it look as though the add failed.
      onAdded({})
      try {
        const run = await api.post<RunResult>(`/api/llm-tracker/projects/${projectId}/run`, {
          promptIds: ids,
        })
        onAdded({ runIds: run.runIds })
      } catch (err) {
        if (!(err instanceof ApiError && err.status === 402)) {
          toast.error(
            err instanceof ApiError ? err.message : "Prompts were added, but the run didn't start.",
          )
        }
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to add prompts")
    } finally {
      setBusyMode(null)
    }
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (disabled) return
    // Enter fires the primary action, which is Add & run — confirmed first
    // when the run it starts is a big one.
    if (addQuote.applies && (addQuote.cost ?? 0) >= CONFIRM_THRESHOLD) setConfirmRun(true)
    else void submit("run")
  }

  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-h">
          <div className="t">Add prompts</div>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <Icon.close />
          </button>
        </div>
        <form onSubmit={handleSubmit}>
          <div className="modal-b" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div className="field">
              <label htmlFor="llm-prompts">Prompts (one per line, up to 100)</label>
              <textarea
                id="llm-prompts"
                className="input"
                rows={7}
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder={"what are the best free rank tracker tools?\nbest ahrefs alternative for a small team"}
                required
              />
              <div className="tiny muted" style={{ marginTop: 6 }}>
                Write them the way a buyer would ask. Max 500 characters each.
              </div>
            </div>

            <div className="field">
              <label>Platforms</label>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                {ALL_PLATFORMS.map((p) => (
                  <button
                    key={p.key}
                    type="button"
                    className={`chip ${platforms.includes(p.key) ? "brand" : "outline"}`}
                    onClick={() => toggle(p.key)}
                    title={p.note}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="field">
              <label htmlFor="llm-samples">Samples per platform</label>
              <select
                id="llm-samples"
                className="input"
                value={samples}
                onChange={(e) => setSamples(Number(e.target.value))}
              >
                {[1, 3, 5].map((n) => (
                  <option key={n} value={n}>
                    {n}
                    {n === 3 ? " (recommended)" : ""}
                  </option>
                ))}
              </select>
              <div className="tiny muted" style={{ marginTop: 6 }}>
                AI answers differ run to run. Asking {samples} time{samples === 1 ? "" : "s"} turns a
                coin-flip into a rate — 1 is fast but the result will look unstable.
              </div>
            </div>

            <div className="field">
              <label htmlFor="llm-freq">Run automatically</label>
              <Dropdown
                ariaLabel="Run frequency"
                value={freq}
                options={FREQUENCY_OPTIONS}
                onChange={setFreq}
                block
                /* The menu is inside .modal-b, which scrolls — an absolutely
                   positioned one would be clipped by it. */
                portal
              />
              <div className="tiny muted" style={{ marginTop: 6 }}>
                {freq === "off"
                  ? "You'll run these yourself. You can turn on a schedule later."
                  : `${runsPerMonth(Number(freq))} runs a month. AI answers drift slowly — weekly is enough to see a trend without paying for noise.`}
              </div>
            </div>

            {prompts.length > 0 && (
              <div className="tiny muted">
                {prompts.length} prompt{prompts.length === 1 ? "" : "s"} × {platforms.length} platform
                {platforms.length === 1 ? "" : "s"} × {samples} = {prompts.length * platforms.length * samples}{" "}
                answers per run.
              </div>
            )}
            {tooLong.length > 0 && (
              <div className="tiny" style={{ color: "var(--warn)" }}>
                {tooLong.length} prompt{tooLong.length === 1 ? " is" : "s are"} over 500 characters and
                will be rejected.
              </div>
            )}
            {error && <div className="tiny" style={{ color: "var(--neg)" }}>{error}</div>}
          </div>
          <div className="modal-f split">
            {/* The price of the run this button would start. The modal decided
                the spend and showed no cost at all until now. */}
            <RunCost quote={addQuote} everyHours={freq === "off" ? null : Number(freq)} />
            <CreditCostConfirm
              action={CREDIT_ACTION_KEYS.llmPromptSample}
              cost={addQuote.cost}
              title="Add & run"
              open={confirmRun}
              onOpenChange={setConfirmRun}
              onConfirm={() => void submit("run")}
            />
            <div className="row" style={{ gap: 8 }}>
              <button type="button" className="btn" onClick={onClose} disabled={loading}>
                Cancel
              </button>
              <button type="button" className="btn" disabled={disabled} onClick={() => void submit("add")}>
                {busyMode === "add" ? "Adding…" : "Add only"}
              </button>
              <button type="submit" className="btn primary" disabled={disabled}>
                {busyMode === "run" ? "Starting…" : "Add & run"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  )
}

/**
 * The price of the run the button next to it would start.
 *
 * Renders nothing for a grandfathered worker subscriber, who spends daily checks
 * rather than credits, and nothing while the rate card is loading — the same
 * rules <CreditCost> follows. It exists instead of <CreditCost> only because a
 * run can span two rates at once.
 */
function RunCost({
  quote,
  everyHours,
}: {
  quote: CreditQuote
  /** Set when a cadence is chosen, to also price the recurring commitment. */
  everyHours?: number | null
}) {
  const t = useTranslations("credits")
  const { cost, balance, short, applies } = quote
  if (!applies || !cost) return null

  return (
    <div className="tiny" style={{ marginBottom: 12, color: short ? "var(--warn)" : "var(--muted)" }}>
      {t("costUses", { count: cost, n: formatCredits(cost) })}
      {balance != null && ` ${t(short ? "costOnlyLeft" : "costLeft", { n: formatCredits(balance) })}`}
      {short && (
        <>
          {" "}
          <Link href={BUY_CREDITS_HREF} style={{ color: "inherit", textDecoration: "underline" }}>
            {t("buyCredits")}
          </Link>
        </>
      )}
      {/* The number above prices ONE run, which is the right one next to a button
          that starts one run. A schedule is a standing commitment, so it gets its
          own line rather than quietly changing what the first number means. */}
      {everyHours ? (
        <div style={{ marginTop: 2 }}>
          {t("monthlyWhileScheduled", { n: formatCredits(cost * runsPerMonth(everyHours)) })}
        </div>
      ) : null}
    </div>
  )
}
