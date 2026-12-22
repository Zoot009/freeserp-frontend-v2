"use client"

import type { ReactNode } from "react"
import { ChevronDown, ExternalLink, Map as MapIcon } from "lucide-react"
import { Editable, Figure, useFigures, useInlineEdit, type Path } from "@/components/gbp-audit/inline-edit"
import { AreaDifficultyPill, BusinessAvatar, RankBadge, RatingStars } from "./business-bits"
import { rankColor } from "./grid"
import type { AreaDifficulty, CompetitorRow as Row } from "./types"

/**
 * A Google Maps link for a business we did not resolve ourselves.
 *
 * `cid` is Google's own map-entity id and gives the most reliable deep link.
 * place_id needs the `query` parameter filled as well — Google rejects a
 * query_place_id on its own — so the name goes in as the query. With neither
 * id, a plain name+address search is still better than no link, because the
 * user's actual question is "who is this", not "open this exact record".
 */
export function googleMapsUrl(row: Row): string {
  if (row.cid) return `https://maps.google.com/?cid=${encodeURIComponent(row.cid)}`
  const query = encodeURIComponent([row.name, row.address].filter(Boolean).join(" "))
  if (row.placeId) {
    return `https://www.google.com/maps/search/?api=1&query=${query}&query_place_id=${encodeURIComponent(row.placeId)}`
  }
  return `https://www.google.com/maps/search/?api=1&query=${query}`
}

/**
 * One business in the report's competitor list, expanding in place.
 *
 * Laid out in columns on the report's full width — who they are, then where
 * they were found, how often they were top 3, and how visible they are across
 * the grid — so each figure sits straight under its header and the list reads
 * down a column rather than row by row. On a narrow screen the columns fold
 * back into the stacked layout (see the container query in position-map.css).
 *
 * The badge is the business's average rank, in the pins' own colours; the
 * order of the list is by share of top-3 spots (with any figures the team
 * typed, see asTyped in competitor-list). The visibility bar
 * is drawn on the same 0-100 scale on every row, so the shape of that column
 * answers "who actually owns this area" before any number is read.
 *
 * While the team edits, the open row shows the business's details to change:
 * they are saved to every list in the scan (the scan's own business: to this
 * report's header too). Its figures can be typed over in the open row, and
 * the row's head shows what was typed.
 */
export function CompetitorRowItem({
  figureKey,
  row,
  expanded,
  comparing,
  areaDifficulty,
  onToggle,
  onCompare,
}: {
  /** What this row's typed figures are saved under. */
  figureKey: string
  row: Row
  expanded: boolean
  comparing: boolean
  areaDifficulty: AreaDifficulty | null
  onToggle: () => void
  onCompare: () => void
}) {
  // Same colour the pins and the rank badge use, so a row's bar and its badge
  // can never tell different stories about the same business.
  const fill = rankColor(row.arp == null ? null : Math.round(row.arp), "SUCCEEDED").bg
  const pct = row.visibility ?? 0
  const editing = useInlineEdit() != null
  const typed = useFigures()
  const k = (name: string) => `${figureKey}:${name}`
  const top3 = row.solv != null ? `${Math.round(row.solv)}%` : "—"
  const visible = row.visibility != null ? `${Math.round(row.visibility)}%` : "—"
  const found = `${row.foundPoints}/${row.scoredPoints}`
  const at = (field: string): Path => ["business", row.key, field]

  return (
    <div className="mt-cmp" data-target={row.isTarget || undefined} data-expanded={expanded || undefined}>
      <button type="button" className="mt-cmp-head" aria-expanded={expanded} onClick={onToggle}>
        <RankBadge arp={row.arp} size={30} />
        <BusinessAvatar name={row.name} imageUrl={row.imageUrl} size={44} />

        <span className="mt-cmp-id">
          <span className="nm">
            {row.name}
            {row.isTarget && <span className="you">You</span>}
          </span>
          <span className="sub">
            {row.address && <span className="ad">{row.address}</span>}
            {row.category && <span className="ct">{row.category}</span>}
          </span>
          <RatingStars rating={row.rating} reviewCount={row.reviewCount} />
        </span>

        <span className="mt-cmp-num" data-label="Found in" title="Grid points where they appear in the top 20">
          {typed?.[k("found")] ?? (
            <>
              {row.foundPoints}
              <span className="of"> / {row.scoredPoints}</span>
            </>
          )}
        </span>
        <span className="mt-cmp-num" data-label="Top 3" title="Share of the grid where they rank in the top 3">
          {typed?.[k("top3")] ?? top3}
        </span>

        {/* The row's own visibility, on the same scale as every other row. */}
        <span className="mt-cmp-bar" title={`Visible at ${Math.round(pct)}% across this grid`}>
          <span className="track">
            <i style={{ width: `${Math.min(100, Math.max(0, pct))}%`, background: fill }} />
          </span>
          <span className="pct">{typed?.[k("visibility")] ?? visible}</span>
        </span>

        <ChevronDown size={15} className="chev" aria-hidden />
      </button>

      {expanded && (
        <div className="mt-cmp-body">
          {editing && (
            <div className="mb-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-[13px]">
              <Detail label="Name"><Editable path={at("name")} value={row.name} required>{row.name}</Editable></Detail>
              <Detail label="Address"><Editable path={at("address")} value={row.address}>{row.address}</Editable></Detail>
              <Detail label="Category"><Editable path={at("category")} value={row.category}>{row.category}</Editable></Detail>
              <Detail label="Rating"><Editable path={at("rating")} value={row.rating} kind="number">{row.rating}</Editable></Detail>
              <Detail label="Reviews"><Editable path={at("reviewCount")} value={row.reviewCount} kind="number">{row.reviewCount}</Editable></Detail>
              <Detail label="Website"><Editable path={at("website")} value={row.website}>{row.website}</Editable></Detail>
              <Detail label="Visibility"><Figure k={k("visibility")} text={visible} /></Detail>
            </div>
          )}
          <div className="mt-cmp-facts">
            <Fact label="Top 3" value={<Figure k={k("top3")} text={top3} />} />
            <Fact label="Found at" value={<Figure k={k("found")} text={found} />} />
            <Fact label="Avg rank" value={<Figure k={k("arp")} text={row.arp != null ? row.arp.toFixed(1) : "—"} />} />
            <Fact label="Coverage" value={<Figure k={k("coverage")} text={`${row.percentOfResults.toFixed(0)}%`} />} />
          </div>

          <div className="mt-cmp-diff">
            <AreaDifficultyPill difficulty={areaDifficulty} />
          </div>

          <div className="mt-cmp-acts">
            <a className="btn sm" href={googleMapsUrl(row)} target="_blank" rel="noopener noreferrer">
              <ExternalLink size={12} /> Open in Google Maps
            </a>
            {!row.isTarget && (
              <button
                type="button"
                className={comparing ? "btn sm primary" : "btn sm"}
                onClick={onCompare}
                aria-pressed={comparing}
              >
                <MapIcon size={12} /> {comparing ? "Showing on map" : "Compare on map"}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <span className="text-muted-foreground">{label}</span>
      <span className="min-w-0">{children}</span>
    </>
  )
}

function Fact({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="mt-cmp-fact">
      <span className="l">{label}</span>
      <span className="v">{value}</span>
    </div>
  )
}
