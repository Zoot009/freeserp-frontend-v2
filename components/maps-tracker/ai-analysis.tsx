"use client"

import { BarChart3, Info, Sparkles } from "lucide-react"
import { Hint } from "@/components/dashboard/widget"
import { EditButton, Editable, useInlineEdit, without, type Path } from "@/components/gbp-audit/inline-edit"
import type { AiReportContent, Scan } from "./types"

/** Signal-strength bars, so confidence reads at a glance rather than as one more grey pill. */
const CONFIDENCE: Record<AiReportContent["confidence"], { label: string; bars: number; tone: string }> = {
  HIGH: { label: "High confidence", bars: 3, tone: "pos" },
  MEDIUM: { label: "Medium confidence", bars: 2, tone: "warn" },
  LOW: { label: "Low confidence", bars: 1, tone: "mute" },
}

const sentence = (s: string) => s.charAt(0) + s.slice(1).toLowerCase()
const LEVELS = { options: ["HIGH", "MEDIUM", "LOW"] } as const
/** Where a value of the analysis is saved while the team edits (scan-edits.ts). */
const ai = (...path: Path): Path => ["ai", ...path]
/** The analysis keeps text, never null: a cleared field is saved empty. */
const text = (v: unknown) => v ?? ""

/**
 * "What this means" — the generated read of the scan.
 *
 * One per SCAN, not per keyword: the backend generates a report per keyword,
 * keeps only the one with the most complete data, and does not record which
 * keyword that was. So it reads the same under every keyword of the report,
 * and when a scan has several keywords the card says so instead of guessing.
 *
 * Everything the analysis carries is shown. The confidence reason and each
 * recommendation's evidence used to live in native title tooltips, and the
 * strengths and weaknesses weren't rendered at all — generated, paid for,
 * and unseen.
 *
 * While the team edits, every part of it can be changed in place, the lists
 * added to and taken from; the parts left empty show so they can be filled.
 */
export function AiAnalysis({ scan }: { scan: Scan }) {
  const editing = useInlineEdit() != null
  if (!scan.aiAnalysisRequested) return null
  const report = scan.aiReport

  if (!report || report.status === "PENDING" || report.status === "GENERATING") {
    return (
      <div className="mt-ai">
        <div className="row" style={{ gap: 10 }}>
          <span className="mt-spinner" aria-hidden />
          <span className="tiny muted">Writing up what this scan means…</span>
        </div>
      </div>
    )
  }
  if (report.status === "FAILED" || !report.content) {
    return (
      <div className="mt-ai">
        <div className="tiny muted">
          The analysis couldn&apos;t be generated for this scan. The measurements above are unaffected.
        </div>
      </div>
    )
  }

  const c = report.content
  const conf = CONFIDENCE[c.confidence] ?? CONFIDENCE.LOW
  const recs = c.recommendations.slice(0, 3)

  return (
    <div className="mt-ai">
      <div className="mt-ai-head">
        <span className="mt-ai-icon" aria-hidden>
          <Sparkles size={15} />
        </span>
        <div className="mt-ai-heading">
          <h3>What this means</h3>
          <p>
            {scan.keywords.length > 1
              ? "AI read of this scan — one analysis per scan, from the keyword with the most complete data"
              : "AI read of this scan"}
          </p>
        </div>
        <Hint text={c.confidenceReason}>
          <span className={`mt-ai-conf mt-ai-conf--${conf.tone}`} tabIndex={0}>
            <span className="mt-ai-bars" aria-hidden>
              {[1, 2, 3].map((n) => (
                <i key={n} className={n <= conf.bars ? "on" : undefined} />
              ))}
            </span>
            {conf.label}
          </span>
        </Hint>
      </div>

      {/* A low-confidence read says why up front, not only on hover. While
          editing, the confidence and its reason are here to change. */}
      {editing ? (
        <div className="mt-ai-caveat">
          <Info size={14} aria-hidden />
          <span>
            <Editable path={ai("confidence")} value={c.confidence} kind={LEVELS}>{conf.label}</Editable>
            {": "}
            <Editable path={ai("confidenceReason")} value={c.confidenceReason} kind="long" merge={text} placeholder="Why">{c.confidenceReason}</Editable>
          </span>
        </div>
      ) : (
        c.confidence === "LOW" &&
        c.confidenceReason && (
          <div className="mt-ai-caveat">
            <Info size={14} aria-hidden />
            <span>{c.confidenceReason}</span>
          </div>
        )
      )}

      <p className="mt-ai-lead">
        <Editable path={ai("summary")} value={c.summary} kind="long" block required>{c.summary}</Editable>
      </p>

      {(c.visibilityShape || editing) && (
        <div className="mt-ai-shape">
          <span className="mt-ai-k">Visibility pattern</span>
          <p>
            <Editable path={ai("visibilityShape")} value={c.visibilityShape} kind="long" merge={text} block>{c.visibilityShape}</Editable>
          </p>
        </div>
      )}

      {(c.strengths.length > 0 || c.weaknesses.length > 0 || editing) && (
        <div className="mt-ai-findings">
          <Findings title="Working for you" tone="pos" items={c.strengths} path={ai("strengths")} editing={editing} />
          <Findings title="Holding you back" tone="neg" items={c.weaknesses} path={ai("weaknesses")} editing={editing} />
        </div>
      )}

      {(recs.length > 0 || editing) && (
        <>
          <h4 className="mt-ai-k mt-ai-recs-k">What to do next</h4>
          <ol className="mt-recs">
            {recs.map((r, i) => (
              <li key={i} className={`mt-rec mt-rec--${r.priority.toLowerCase()}`}>
                <div className="mt-rec-meta">
                  <span className="mt-rec-prio">
                    <Editable path={ai("recommendations", i, "priority")} value={r.priority} kind={LEVELS}>{sentence(r.priority)}</Editable> priority
                  </span>
                  <span className="mt-rec-effort">
                    <Editable path={ai("recommendations", i, "effort")} value={r.effort} kind={LEVELS}>{sentence(r.effort)}</Editable> effort
                  </span>
                  <EditButton path={ai("recommendations")} next={() => without(c.recommendations, i)} remove label="Remove this step" />
                </div>
                <div className="t">
                  <Editable path={ai("recommendations", i, "title")} value={r.title} required>{r.title}</Editable>
                </div>
                <div className="d">
                  <Editable path={ai("recommendations", i, "detail")} value={r.detail} kind="long" merge={text} block>{r.detail}</Editable>
                </div>
                {/* What the recommendation rests on — the most convincing line on
                    the card, so it's printed, pinned to the card's foot. */}
                {(r.evidence || editing) && (
                  <div className="mt-rec-ev">
                    <BarChart3 size={13} aria-hidden />
                    <Editable path={ai("recommendations", i, "evidence")} value={r.evidence} kind="long" merge={text} placeholder="What it rests on">
                      <span>{r.evidence}</span>
                    </Editable>
                  </div>
                )}
              </li>
            ))}
          </ol>
          {/* Three are shown: a fourth would be saved and never seen. */}
          {recs.length < 3 && (
            <EditButton
              path={ai("recommendations")}
              next={() => [...c.recommendations, { title: "New step", detail: "", priority: "MEDIUM", effort: "MEDIUM", evidence: "" }]}
              label="Add a step"
            />
          )}
        </>
      )}
    </div>
  )
}

function Findings({
  title,
  tone,
  items,
  path,
  editing,
}: {
  title: string
  tone: "pos" | "neg"
  items: AiReportContent["strengths"]
  path: Path
  editing: boolean
}) {
  if (items.length === 0 && !editing) return null
  return (
    <div className={`mt-ai-find mt-ai-find--${tone}`}>
      <span className="mt-ai-k">{title}</span>
      <ul>
        {items.map((s, i) => (
          <li key={i}>
            <b>
              <Editable path={[...path, i, "title"]} value={s.title} required>{s.title}</Editable>
            </b>
            {(s.detail || editing) && (
              <span>
                {" — "}
                <Editable path={[...path, i, "detail"]} value={s.detail} kind="long" merge={text}>{s.detail}</Editable>
              </span>
            )}
            <EditButton path={path} next={() => without(items, i)} remove label="Remove" />
          </li>
        ))}
      </ul>
      <EditButton path={path} next={() => [...items, { title: "New point", detail: "" }]} label="Add" />
    </div>
  )
}
