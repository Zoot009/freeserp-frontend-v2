"use client"

// The team's queue on the Google Maps and AEO audit pages: what runs, what waits, what finished today.
// The server runs it, with the page closed or not (backend modules/audit-queue).

import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { ListOrdered, Loader2 } from "lucide-react"
import { api, errorReason } from "@/lib/api"
import { nameOf, phaseOf, resultOf, type AuditQueue, type AuditTool, type QueuedAudit } from "@/lib/audit-queue"
import { ago } from "@/components/report-builder/queue-panel"

const PATH: Record<AuditTool, string> = { gbp: "/dashboard/google-maps-audit", aeo: "/dashboard/aeo-audit" }

/** `version` changes when an audit was added; `onFinish` is told how many have finished, so the page can reload its history. */
export function AuditQueuePanel({ tool, version, onFinish }: { tool: AuditTool; version: number; onFinish: (count: number) => void }) {
  const [q, setQ] = useState<AuditQueue | null>(null)
  const [error, setError] = useState("")
  const [removing, setRemoving] = useState("")

  const load = useCallback(
    () =>
      api.get<AuditQueue>("/api/audit-queue", { query: { tool } }).then(
        (r) => {
          setQ(r)
          setError("")
        },
        (e) => setError(errorReason(e, "The queue couldn't be loaded.")),
      ),
    [tool],
  )
  const busy = !!q && q.running.length + q.waiting.length > 0
  useEffect(() => {
    void load()
  }, [load, version])
  useEffect(() => {
    // Only while something is in line. A failed look is tried again too.
    if (!busy && !error) return
    const t = setInterval(() => void load(), 10_000)
    return () => clearInterval(t)
  }, [load, busy, error])
  const finished = q?.finished.length ?? 0
  useEffect(() => onFinish(finished), [finished, onFinish])

  const remove = async (id: string) => {
    setRemoving(id)
    try {
      await api.delete(`/api/audit-queue/${id}`)
    } catch {
      /* it had just started: the reload shows where it is */
    }
    await load()
    setRemoving("")
  }

  if (!q) return error ? <p className="mt-4 text-xs text-red-500">{error}</p> : null
  const link = (i: QueuedAudit, text: string) =>
    i.auditId ? (
      <Link href={`${PATH[tool]}/${i.auditId}`} className="font-medium text-brand hover:underline">
        {text}
      </Link>
    ) : (
      <span className="font-medium">{text}</span>
    )
  const keyword = (i: QueuedAudit) => i.input.keyword && <span className="text-muted-foreground"> · {i.input.keyword}</span>
  const row = "flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-2.5 text-[13px]"

  return (
    <section className="mt-5 rounded-2xl border border-border bg-card" aria-label="Audit queue">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border px-4 py-3">
        <h2 className="flex items-center gap-2 text-[15px] font-semibold tracking-tight">
          <ListOrdered className="h-4 w-4 text-brand" aria-hidden /> Audit queue
        </h2>
        <span className="text-xs text-muted-foreground" aria-live="polite">
          {busy ? `${q.running.length} running, ${q.waiting.length} waiting. You can close this page.` : `Runs ${q.atOnce} at a time, even with this page closed.`}
        </span>
      </div>
      {error && <p className="px-4 pt-3 text-xs text-red-500">{error}</p>}
      {!busy && <p className="px-4 py-4 text-[13px] text-muted-foreground">Nothing in the queue. Fill in the form and choose “Add to queue” to line up several.</p>}

      {busy && (
        <ol className="divide-y divide-border">
          {q.running.map((i) => (
            <li key={i.id} className={row}>
              <span className="flex min-w-0 items-center gap-2">
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-brand" aria-hidden />
                <span className="min-w-0 break-words">
                  {link(i, nameOf(tool, i))}
                  {keyword(i)}
                </span>
              </span>
              <span className="text-xs text-muted-foreground">
                {phaseOf(tool, i.audit)} · started {ago(i.startedAt!)}
              </span>
            </li>
          ))}
          {q.waiting.map((i, n) => (
            <li key={i.id} className={row}>
              <span className="min-w-0 break-words">
                <span className="mr-2 tabular-nums text-muted-foreground">{n + 1}.</span>
                <span className="font-medium">{nameOf(tool, i)}</span>
                {keyword(i)}
              </span>
              <span className="flex items-center gap-4 text-xs text-muted-foreground">
                <span>Waiting · added {ago(i.addedAt)}</span>
                <button type="button" onClick={() => void remove(i.id)} disabled={removing === i.id} className="font-medium hover:text-foreground hover:underline disabled:opacity-50" aria-label={`Remove ${nameOf(tool, i)} from the queue`}>
                  Remove
                </button>
              </span>
            </li>
          ))}
        </ol>
      )}

      {finished > 0 && (
        <div className="border-t border-border px-4 py-3">
          <div className="mb-1.5 text-xs font-medium text-muted-foreground">Finished in the last 24 hours</div>
          <ul className="space-y-1.5 text-[13px]">
            {q.finished.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center justify-between gap-x-4">
                <span className="min-w-0 break-words">
                  {link(i, nameOf(tool, i))}
                  {keyword(i)}
                </span>
                <span className="text-xs text-muted-foreground">
                  {i.audit?.status === "FAILED" ? <span className="text-red-500">Failed: {i.audit.error || "please add it again."}</span> : resultOf(tool, i.audit)} · {ago(i.finishedAt!)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}
