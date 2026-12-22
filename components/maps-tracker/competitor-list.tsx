"use client"

import { useMemo, useRef, useState } from "react"
import { useVirtualizer } from "@tanstack/react-virtual"
import { formatDistance, type DistanceUnit } from "./grid"
import { CompetitorRowItem } from "./competitor-row"
import { Figure, useFigures } from "@/components/gbp-audit/inline-edit"
import type { CompetitorLeaderboard, CompetitorRow } from "./types"

/** Above this many rows the list windows itself; a 21x21 scan can surface a few hundred businesses. */
const VIRTUALIZE_ABOVE = 50
const COLLAPSED_ROW_PX = 92

/**
 * The ranked list of everyone in this grid.
 *
 * The target appears inline at its own position, marked "You": a leaderboard
 * that hides where you sit among the rows is harder to read than one that shows
 * you in place — the row answers "who is directly above me".
 */
export function CompetitorList({
  figureKey,
  leaderboard,
  rows,
  loading,
  unit,
  comparingKey,
  onCompare,
}: {
  /** What the team's typed figures here are saved under: one list per keyword. */
  figureKey: string
  leaderboard: CompetitorLeaderboard | null
  /** The leaderboard's rows, in the server's order (SoLV, then ARP); shown with the team's typed figures, see asTyped. */
  rows: CompetitorRow[]
  loading: boolean
  unit: DistanceUnit
  comparingKey: string | null
  onCompare: (row: CompetitorRow | null) => void
}) {
  const [expandedKey, setExpandedKey] = useState<string | null>(null)
  const scrollRef = useRef<HTMLDivElement | null>(null)

  const typed = useFigures()
  const shown = useMemo(() => asTyped(rows, typed, figureKey), [rows, typed, figureKey])
  const summary = useMemo(() => standingSentence(leaderboard, shown, unit), [leaderboard, shown, unit])

  if (loading && !leaderboard) {
    return <div className="mt-cmp-note">Working out who else appears here…</div>
  }
  if (!leaderboard) {
    return <div className="mt-cmp-note">Couldn&apos;t load the competitor comparison for this keyword.</div>
  }
  if (shown.length === 0) {
    return <div className="mt-cmp-note">No businesses showed up in this grid.</div>
  }

  const body =
    shown.length > VIRTUALIZE_ABOVE ? (
      <VirtualRows
        figureKey={figureKey}
        rows={shown}
        scrollRef={scrollRef}
        expandedKey={expandedKey}
        comparingKey={comparingKey}
        areaDifficulty={leaderboard.areaDifficulty}
        onToggle={setExpandedKey}
        onCompare={onCompare}
      />
    ) : (
      shown.map((row) => (
        <CompetitorRowItem
          key={row.key}
          figureKey={`${figureKey}:${row.key}`}
          row={row}
          expanded={expandedKey === row.key}
          comparing={comparingKey === row.key}
          areaDifficulty={leaderboard.areaDifficulty}
          onToggle={() => setExpandedKey((k) => (k === row.key ? null : row.key))}
          onCompare={() => onCompare(comparingKey === row.key ? null : row)}
        />
      ))
    )

  return (
    <>
      {/* What the standalone "Where you stand" card used to say, as one line. */}
      {summary && (
        <div className="mt-cmp-summary">
          <Figure k={`${figureKey}:standing`} long text={summary} />
        </div>
      )}
      <div className="mt-cmp-list" ref={scrollRef}>
        {/* Said once, on the same column grid as the rows, so each label sits
            straight over its figures. Hidden where the rows fold to a stack. */}
        <div className="mt-cmp-cols" aria-hidden>
          <span className="c-biz">Business</span>
          <span className="c-num">Found in</span>
          <span className="c-num">Top 3</span>
          <span className="c-vis">Visibility</span>
        </div>
        {body}
      </div>
    </>
  )
}

/**
 * Windowed rendering for long lists.
 *
 * Only ever measures the COLLAPSED height up front and lets `measureElement`
 * correct a row that expands — an expanded row is several times taller, and a
 * fixed estimate would leave it overlapping its neighbour.
 */
function VirtualRows({
  figureKey,
  rows,
  scrollRef,
  expandedKey,
  comparingKey,
  areaDifficulty,
  onToggle,
  onCompare,
}: {
  figureKey: string
  rows: CompetitorRow[]
  scrollRef: React.RefObject<HTMLDivElement | null>
  expandedKey: string | null
  comparingKey: string | null
  areaDifficulty: CompetitorLeaderboard["areaDifficulty"]
  onToggle: (key: string | null) => void
  onCompare: (row: CompetitorRow | null) => void
}) {
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => COLLAPSED_ROW_PX,
    overscan: 8,
    getItemKey: (i) => rows[i]!.key,
  })

  return (
    <div style={{ height: virtualizer.getTotalSize(), position: "relative" }}>
      {virtualizer.getVirtualItems().map((v) => {
        const row = rows[v.index]!
        return (
          <div
            key={row.key}
            ref={virtualizer.measureElement}
            data-index={v.index}
            style={{ position: "absolute", top: 0, left: 0, width: "100%", transform: `translateY(${v.start}px)` }}
          >
            <CompetitorRowItem
              figureKey={`${figureKey}:${row.key}`}
              row={row}
              expanded={expandedKey === row.key}
              comparing={comparingKey === row.key}
              areaDifficulty={areaDifficulty}
              onToggle={() => onToggle(expandedKey === row.key ? null : row.key)}
              onCompare={() => onCompare(comparingKey === row.key ? null : row)}
            />
          </div>
        )
      })}
    </div>
  )
}

/**
 * The rows as the report shows them. A figure the team typed over in a row (its
 * Top 3, average rank or visibility) is that business's own: its place in the
 * list, its badge and bar, and the standing sentence follow it. The order is
 * the server's: share of top-3 spots, then average rank.
 */
export function asTyped(rows: CompetitorRow[], typed: Record<string, string> | null | undefined, figureKey: string): CompetitorRow[] {
  if (!typed) return rows
  const num = (row: CompetitorRow, name: string) => {
    const m = typed[`${figureKey}:${row.key}:${name}`]?.replace(/,/g, "").match(/\d+(\.\d+)?/)
    return m ? Number(m[0]) : undefined
  }
  let changed = false
  const out = rows.map((r) => {
    const solv = num(r, "top3")
    const arp = num(r, "arp")
    const visibility = num(r, "visibility")
    if (solv === undefined && arp === undefined && visibility === undefined) return r
    changed = true
    return { ...r, solv: solv ?? r.solv, arp: arp ?? r.arp, visibility: visibility ?? r.visibility }
  })
  return changed ? out.sort((a, b) => (b.solv ?? -1) - (a.solv ?? -1) || (a.arp ?? Infinity) - (b.arp ?? Infinity)) : rows
}

/** The one-line replacement for the old "Where you stand" card, of the rows as shown. */
function standingSentence(leaderboard: CompetitorLeaderboard | null, all: CompetitorRow[], unit: DistanceUnit): string | null {
  if (!leaderboard) return null
  const place = all.findIndex((r) => r.isTarget) + 1
  if (place < 1) return null

  const { yourTop3DistanceMeters, marketAverageTop3DistanceMeters } = leaderboard.insights
  const topSolv = all.reduce((max, r) => Math.max(max, r.solv ?? 0), 0)
  const yours = all[place - 1]!.solv
  const isMarketLeader = yours != null && yours >= topSolv

  const lead = isMarketLeader
    ? `You lead this grid of ${all.length} businesses`
    : `You rank ${place} of ${all.length} businesses here, behind a leader holding ${Math.round(topSolv)}% of top-3 spots`

  if (yourTop3DistanceMeters != null && marketAverageTop3DistanceMeters != null) {
    return `${lead}. Your top-3 ring reaches ${formatDistance(yourTop3DistanceMeters, unit)} against a market average of ${formatDistance(marketAverageTop3DistanceMeters, unit)}.`
  }
  return `${lead}.`
}
