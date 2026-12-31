// The in-house team's queue of Google Maps and AEO audits (backend modules/audit-queue): what the panel shows of it.

import type { AuditProgress as AeoProgress } from "@/lib/aeo"
import { STEPS, type AuditStep } from "@/lib/gbp-audit"

export type AuditTool = "gbp" | "aeo"
export type QueuedAudit = {
  id: string
  input: { url: string; keyword?: string | null }
  addedAt: string
  startedAt?: string
  finishedAt?: string
  /** Set once it started: its report. */
  auditId?: string
  audit?: { status: string; error?: string | null; progress?: unknown; name?: string | null; score?: number | null; geoScore?: number | null }
}
export type AuditQueue = { atOnce: number; running: QueuedAudit[]; waiting: QueuedAudit[]; finished: QueuedAudit[] }

const AEO_PHASE: Record<string, string> = { CRAWLING: "Reading the site", CHECKING: "Checking the pages", ANALYZING: "Asking the AI engines", SCORING: "Working out the scores" }

/** What a running audit is doing. */
export function phaseOf(tool: AuditTool, audit: QueuedAudit["audit"]): string {
  if (!audit || audit.status === "QUEUED") return "Starting"
  if (tool === "gbp") return STEPS.find((s) => s.key === (audit.progress as { step?: AuditStep } | null)?.step)?.label ?? "Running"
  const p = audit.progress as AeoProgress | null
  if (p?.choosing) return "Open it to pick its questions, or it goes with unbranded in a minute"
  const n = audit.status === "CRAWLING" ? p?.pages : audit.status === "ANALYZING" ? p?.answers : undefined
  return (AEO_PHASE[audit.status] ?? "Running") + (n ? `: ${n[0]} of ${n[1]} ${audit.status === "CRAWLING" ? "pages" : "answers"}` : "")
}

/** How a finished one went. */
export function resultOf(tool: AuditTool, audit: QueuedAudit["audit"]): string {
  if (audit?.score == null) return "Ready"
  return tool === "gbp" ? `Score ${audit.score}/100` : `AEO ${audit.score} · GEO ${audit.geoScore ?? "–"}`
}

/** The business or site, as short as it can be said. */
export function nameOf(tool: AuditTool, { audit, input }: Pick<QueuedAudit, "audit" | "input">): string {
  if (audit?.name) return audit.name
  const place = tool === "gbp" ? /\/maps\/place\/([^/@?]+)/.exec(input.url)?.[1] : undefined
  try {
    if (place) return decodeURIComponent(place.replace(/\+/g, " "))
  } catch {
    /* a malformed link: shown as pasted */
  }
  return input.url.replace(/^https?:\/\//i, "").replace(/^www\./i, "").replace(/\/$/, "")
}
