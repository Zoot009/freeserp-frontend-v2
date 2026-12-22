"use client"

import { useEffect, useState } from "react"
import { api, ApiError } from "@/lib/api"
import { Icon } from "@/components/dashboard/icons"
import { EditButton, Editable, InlineEditProvider, setIn, type Save } from "@/components/gbp-audit/inline-edit"
import { formatDistance, rankColor, SCAN_DEPTH, type DistanceUnit } from "./grid"
import type { PointDetail } from "./types"
import type { PointEdit } from "./scan-edits"

const MATCH_LABEL: Record<string, string> = {
  PLACE_ID: "Place ID",
  CID: "Google CID",
  FUZZY: "Business name",
}

/**
 * What Google actually returned at one coordinate.
 *
 * The target is NOT spliced into this list. The worker writes `rank` and
 * `topResults` from the same captured result set in one update, so the
 * business is already in `topResults` at `rankAbsolute === point.rank` —
 * inserting it again would list it twice. Marking the row that is already
 * there is also what makes the header rank and the list position incapable of
 * disagreeing.
 *
 * While the team edits (`onPoint`), the whole list shows and every listing can
 * be changed: its place moves it (the others making room), the x takes it out,
 * and the business's own rank moves it the same way.
 */
export function PointDrawer({
  scanId,
  pointId,
  keyword,
  unit,
  onClose,
  onPoint,
  version = 0,
}: {
  scanId: string
  pointId: string
  keyword: string
  unit: DistanceUnit
  onClose: () => void
  onPoint?: (pointId: string, body: PointEdit) => Promise<PointDetail>
  /** Moves on after each edit: the list is read again. */
  version?: number
}) {
  const [point, setPoint] = useState<PointDetail | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    // The same point read again after an edit stays on screen until the answer is in.
    setPoint((p) => (p?.id === pointId ? p : null))
    setError(null)
    api
      .get<{ point: PointDetail }>(`/api/maps-tracker/scans/${scanId}/points/${pointId}`)
      .then(({ point }) => {
        if (!cancelled) setPoint(point)
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof ApiError ? err.message : "Couldn't load this point.")
      })
    return () => {
      cancelled = true
    }
  }, [scanId, pointId, version])

  const results = point?.topResults ?? []
  // Enough of the pack to see where the business sits, without making the
  // reader scroll a full twenty every time they check a green point. All of
  // it while editing.
  const shown = onPoint ? results.length : point?.rank != null ? Math.max(8, Math.min(SCAN_DEPTH, point.rank + 2)) : 8
  const hidden = Math.max(0, results.length - shown)

  // ["rank"] the business's own; ["move", i] listing i to a place (null: out); ["row", i, field] a field; ["add"] a new one.
  const save: Save | null =
    onPoint && point
      ? async (path, value) => {
          const [head, i, field] = path as [string, number, string]
          const body: PointEdit =
            head === "rank"
              ? { rank: value as number | null }
              : head === "move"
                ? { at: results[i]!.rankAbsolute, rank: value as number | null }
                : head === "add"
                  ? { item: value as NonNullable<PointDetail["topResults"]>[number], rank: (value as { rankAbsolute: number }).rankAbsolute }
                  : { topResults: setIn(results, [i, field], value) as typeof results }
          setPoint(await onPoint(point.id, body))
        }
      : null
  const next = Math.min(SCAN_DEPTH, (results.at(-1)?.rankAbsolute ?? 0) + 1)

  return (
    <>
      <button className="mt-scrim" onClick={onClose} aria-label="Close" tabIndex={-1} />
      <aside className="mt-drawer" role="dialog" aria-label="Grid point detail">
        <div className="mt-drawer-h">
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 15, fontWeight: 600 }}>What Google showed here</div>
            <div className="tiny muted" style={{ marginTop: 2 }}>
              {point ? `${formatDistance(point.distanceFromCenterMeters, unit)} ${point.bearingFromCenter} · ` : ""}
              &ldquo;{keyword}&rdquo;
            </div>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><Icon.close /></button>
        </div>

        {error && <div className="tiny" style={{ padding: 20, color: "var(--neg)" }}>{error}</div>}
        {!point && !error && <div className="tiny muted" style={{ padding: 20 }}>Loading…</div>}

        {point && (
          <InlineEditProvider value={save}>
            <div className="mt-drawer-facts">
              <div>
                <div className="mt-drawer-k">YOUR RANK</div>
                <div
                  className="tabular"
                  style={{
                    fontSize: 22, fontWeight: 600, marginTop: 2,
                    color: point.rank != null ? rankColor(point.rank, "SUCCEEDED").bg : "var(--text-mute)",
                  }}
                >
                  <Editable path={["rank"]} value={point.rank} kind="number" placeholder="Not found">
                    {point.rank != null ? `#${point.rank}` : "Not found"}
                  </Editable>
                </div>
              </div>
              <div>
                <div className="mt-drawer-k">MATCHED ON</div>
                <div
                  className="tiny"
                  style={{ marginTop: 5, color: point.matchConfidence === "FUZZY" ? "var(--warn)" : undefined }}
                  // A name match is a weaker claim than a Place ID match, and
                  // the number above rests on it.
                  title={point.matchConfidence === "FUZZY" ? "Matched by name, not by Place ID — double-check this one." : undefined}
                >
                  {point.matchConfidence ? MATCH_LABEL[point.matchConfidence] ?? point.matchConfidence : "—"}
                </div>
              </div>
              <div>
                <div className="mt-drawer-k">COORDINATES</div>
                <div className="tiny tabular" style={{ marginTop: 6 }}>
                  {point.latitude.toFixed(5)}, {point.longitude.toFixed(5)}
                </div>
              </div>
            </div>

            <div className="mt-drawer-b" data-lenis-prevent>
              {results.length === 0 ? (
                <div className="tiny muted" style={{ padding: 10 }}>No results were captured at this point.</div>
              ) : (
                <>
                  {results.slice(0, shown).map((r, i) => {
                    const you = point.rank != null && r.rankAbsolute === point.rank
                    const c = rankColor(r.rankAbsolute, "SUCCEEDED")
                    return (
                      <div className={"mt-packrow" + (you ? " you" : "")} key={i}>
                        <span
                          className="mt-pos"
                          style={r.rankAbsolute <= 3 ? { background: c.bg, color: c.fg } : undefined}
                        >
                          {r.isAd ? r.rankAbsolute : <Editable path={["move", i]} value={r.rankAbsolute} kind="number">{r.rankAbsolute}</Editable>}
                        </span>
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{ fontSize: 13, fontWeight: you ? 600 : 500, lineHeight: 1.3 }}>
                            <Editable path={["row", i, "title"]} value={r.title} required>{r.title}</Editable>
                            {you && <span className="tiny" style={{ color: "var(--brand)" }}> You</span>}
                            {r.isAd && <span className="chip outline" style={{ marginLeft: 6, fontSize: 10 }}>Ad</span>}
                          </div>
                          <div className="tiny muted">
                            {save ? (
                              <>
                                <Editable path={["row", i, "category"]} value={r.category} placeholder="Category">{r.category}</Editable>
                                {" · "}
                                <Editable path={["row", i, "rating"]} value={r.rating} kind="number" placeholder="Rating">{r.rating}</Editable> ★ (
                                <Editable path={["row", i, "ratingCount"]} value={r.ratingCount} kind="number" placeholder="Reviews">{r.ratingCount}</Editable>)
                              </>
                            ) : (
                              <>
                                {r.category ?? "—"}
                                {r.rating != null && ` · ${r.rating} ★ (${r.ratingCount ?? 0})`}
                              </>
                            )}
                          </div>
                        </div>
                        {!r.isAd && <EditButton path={["move", i]} next={() => null} remove label={you ? "Take the business out of this list" : "Take out of this list"} />}
                      </div>
                    )
                  })}
                  {(hidden > 0 || point.rank == null) && (
                    <div className="tiny muted" style={{ padding: "10px 8px 0" }}>
                      {hidden > 0 && `${hidden} more result${hidden === 1 ? "" : "s"} captured at this point`}
                      {point.rank == null && `${hidden > 0 ? " — " : ""}you were not among them`}
                    </div>
                  )}
                </>
              )}
              <div style={{ padding: "10px 8px 0" }}>
                <EditButton path={["add"]} next={() => ({ title: "New business", rankAbsolute: next })} label="Add a business" />
              </div>
            </div>
          </InlineEditProvider>
        )}
      </aside>
    </>
  )
}
