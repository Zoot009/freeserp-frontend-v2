"use client"

// The report queue: reports the server builds one after another, with the page closed or not
// (backend modules/report-builder/queue.ts).

import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { Check, Circle, ListOrdered, Loader2, X } from "lucide-react"
import { api, errorReason } from "@/lib/api"
import type { Inputs, RunKey } from "@/lib/report-builder"
import { domainOf } from "@/components/report-builder/runs"

type RunStatus = "waiting" | "running" | "done" | "failed"
export type QueuedReport = {
  id: string
  business: string | null
  inputs: Inputs
  runs: Partial<Record<RunKey, RunStatus>>
  errors: Partial<Record<RunKey, string>>
  addedAt: string
  startedAt?: string
  finishedAt?: string
}
type Queue = { queue: QueuedReport[]; finished: QueuedReport[] }

const RUN_LABEL: Record<RunKey, string> = {
  gbp: "Google Maps audit",
  site: "Website audit",
  page: "Homepage audit",
  aeo: "AEO & GEO audit",
  serp: "Google results",
  rank: "Rank tracker",
  maps: "Maps Tracker",
  llm: "AI assistants",
  ads: "Google Ads",
  comp: "Competitors",
  links: "Internal links",
  magic: "Keyword research",
  score: "Keyword score",
  yt: "YouTube",
}

/** How far a report is: tools settled (done or failed), of how many. */
export function queueProgress(r: Pick<QueuedReport, "runs">) {
  const all = Object.values(r.runs)
  return { total: all.length, settled: all.filter((s) => s === "done" || s === "failed").length, failed: all.filter((s) => s === "failed").length }
}

export function ago(iso: string, now = Date.now()) {
  const min = Math.max(0, Math.floor((now - Date.parse(iso)) / 60_000))
  if (min < 1) return "just now"
  return min < 60 ? `${min} min ago` : `${Math.floor(min / 60)} h ${min % 60} min ago`
}

const checks = (r: QueuedReport) => {
  const n = Object.keys(r.runs).length
  return `${n} ${n === 1 ? "check" : "checks"}`
}
const nameOf = (r: QueuedReport) => r.business ?? r.inputs.name ?? (domainOf(r.inputs.web) || "Google Maps listing")
const hrefOf = (r: QueuedReport) => `/dashboard/report-builder/report?id=${r.id}`

function RunIcon({ status }: { status: RunStatus }) {
  if (status === "done") return <Check className="h-3.5 w-3.5 text-green-600 dark:text-green-400" aria-hidden />
  if (status === "failed") return <X className="h-3.5 w-3.5 text-red-500" aria-hidden />
  if (status === "running") return <Loader2 className="h-3.5 w-3.5 animate-spin text-brand" aria-hidden />
  return <Circle className="h-3 w-3 text-muted-foreground" aria-hidden />
}

/** `version` changes when a report was added; `onChange` when one left the queue, so the history below reloads. */
export function QueuePanel({ version, onChange }: { version: number; onChange: () => void }) {
  const [q, setQ] = useState<Queue | null>(null)
  const [error, setError] = useState("")
  const [removing, setRemoving] = useState("")

  const load = useCallback(
    () =>
      api.get<Queue>("/api/report-builder/queue").then(
        (r) => {
          setQ(r)
          setError("")
        },
        (e) => setError(errorReason(e, "The queue couldn't be loaded.")),
      ),
    [],
  )
  const busy = !!q?.queue.length
  useEffect(() => {
    void load()
  }, [load, version])
  useEffect(() => {
    // Only while something is in line. A failed look is tried again too.
    if (!busy && !error) return
    const t = setInterval(() => void load(), 10_000)
    return () => clearInterval(t)
  }, [load, busy, error])
  const finishedCount = q?.finished.length ?? 0
  useEffect(() => {
    if (finishedCount) onChange()
  }, [finishedCount, onChange])

  const remove = async (id: string) => {
    setRemoving(id)
    try {
      await api.delete(`/api/report-builder/queue/${id}`)
    } catch {
      /* it had just finished: the reload shows where it is */
    }
    await load()
    setRemoving("")
    onChange()
  }

  if (!q) return error ? <p className="mb-6 text-xs text-red-500">{error}</p> : null
  // Before the first look at it, the head of the line shows as next, not as being built.
  const current = q.queue[0]?.startedAt ? q.queue[0] : null
  const waiting = current ? q.queue.slice(1) : q.queue
  const at = current && queueProgress(current)

  return (
    <section className="mb-8 rounded-2xl border border-border bg-card" aria-label="Report queue">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border px-4 py-3">
        <h2 className="flex items-center gap-2 text-[15px] font-semibold tracking-tight">
          <ListOrdered className="h-4 w-4 text-brand" aria-hidden /> Report queue
        </h2>
        <span className="text-xs text-muted-foreground" aria-live="polite">
          {q.queue.length ? `${current ? "1 being built, " : ""}${waiting.length} waiting. You can close this page.` : "Built one at a time, even with this page closed."}
        </span>
      </div>
      {error && <p className="px-4 pt-3 text-xs text-red-500">{error}</p>}

      {current && at && (
        <div className="space-y-3 px-4 py-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs font-medium text-brand">Being built now</div>
              <div className="text-sm font-semibold">{nameOf(current)}</div>
              <div className="text-xs text-muted-foreground">
                {current.inputs.kw ? `${current.inputs.kw} · ` : ""}started {ago(current.startedAt!)}
              </div>
            </div>
            <div className="flex items-center gap-4 text-[13px] font-medium">
              <Link href={hrefOf(current)} className="text-brand hover:underline">
                Open
              </Link>
              <button type="button" onClick={() => void remove(current.id)} disabled={removing === current.id} className="text-muted-foreground hover:text-foreground hover:underline disabled:opacity-50" title="Checks already running still finish; the others don't start">
                Stop
              </button>
            </div>
          </div>
          <div>
            <div className="mb-1 text-xs tabular-nums text-muted-foreground">
              {at.settled} of {at.total} checks finished{at.failed ? `, ${at.failed} failed` : ""}
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label="Checks finished" aria-valuenow={at.settled} aria-valuemin={0} aria-valuemax={at.total}>
              <div className="h-full rounded-full bg-brand transition-[width]" style={{ width: `${(100 * at.settled) / Math.max(1, at.total)}%` }} />
            </div>
          </div>
          <ul className="grid gap-x-6 gap-y-1.5 text-[13px] sm:grid-cols-2 lg:grid-cols-3">
            {(Object.entries(current.runs) as [RunKey, RunStatus][]).map(([k, s]) => (
              <li key={k} className="flex items-start gap-2">
                <span className="mt-0.5 grid h-4 w-4 shrink-0 place-items-center">
                  <RunIcon status={s} />
                </span>
                <span className="min-w-0">
                  {RUN_LABEL[k] ?? k} <span className="text-xs text-muted-foreground">{s}</span>
                  {s === "failed" && current.errors[k] && <span className="block text-xs text-red-500">{current.errors[k]}</span>}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {waiting.length > 0 && (
        <ol className="divide-y divide-border border-t border-border first:border-t-0">
          {waiting.map((r, i) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-2.5 text-[13px]">
              <span className="min-w-0">
                <span className="mr-2 tabular-nums text-muted-foreground">{i + 1}.</span>
                <span className="font-medium">{nameOf(r)}</span>
                {r.inputs.kw && <span className="text-muted-foreground"> · {r.inputs.kw}</span>}
              </span>
              <span className="flex items-center gap-4 text-xs text-muted-foreground">
                <span>
                  {!current && i === 0 ? "starting" : "waiting"} · {checks(r)} · added {ago(r.addedAt)}
                </span>
                <button type="button" onClick={() => void remove(r.id)} disabled={removing === r.id} className="font-medium hover:text-foreground hover:underline disabled:opacity-50" aria-label={`Remove ${nameOf(r)} from the queue`}>
                  Remove
                </button>
              </span>
            </li>
          ))}
        </ol>
      )}

      {!q.queue.length && <p className="px-4 py-4 text-[13px] text-muted-foreground">Nothing in the queue. Fill in a report below and choose “Add to queue” to line up several clients.</p>}

      {q.finished.length > 0 && (
        <div className="border-t border-border px-4 py-3">
          <div className="mb-1.5 text-xs font-medium text-muted-foreground">Finished in the last 24 hours</div>
          <ul className="space-y-1.5 text-[13px]">
            {q.finished.map((r) => {
              const { failed, total } = queueProgress(r)
              return (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-x-4">
                  <Link href={hrefOf(r)} className="font-medium text-brand hover:underline">
                    {nameOf(r)}
                  </Link>
                  <span className="text-xs text-muted-foreground">
                    {failed ? <span className="text-red-500">{failed} of {total} checks failed</span> : "Ready"} · {ago(r.finishedAt!)}
                  </span>
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </section>
  )
}
