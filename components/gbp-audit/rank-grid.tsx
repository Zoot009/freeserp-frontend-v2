"use client"

// The audit's 3×3 rank grid on the real Google map, drawn exactly as Google
// Maps Tracker draws a scan: its ScanMap, its pins, its rank colours and bands.
// The grid IS a Maps Tracker scan, so it is shown the tracker's way. Without a
// key, or when Google refuses the one there is, the box says so instead of
// letting a map error take the whole report down.
import { useState, type FormEvent } from "react"
import { APIProvider } from "@vis.gl/react-google-maps"
import { MapPinOff } from "lucide-react"
import { ScanMap, type MapPinData } from "@/components/maps-tracker/scan-map"
import { SafeMap } from "@/components/maps-tracker/safe-map"
import { formatDistance, RANK_BANDS, rankColor, type DistanceUnit } from "@/components/maps-tracker/grid"
import { pointPlace, withPointRowRank, withResultRank, withTargetRank, withoutResult, type Business, type Facts, type Grid, type GridPoint } from "@/lib/gbp-audit"
import { EditButton, Editable, useInlineEdit } from "@/components/gbp-audit/inline-edit"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"

const GOOGLE_MAPS_API_KEY = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY

const keyOf = (p: { row: number; col: number }) => `${p.row}:${p.col}`

/** The map box, and the band legend under it. */
export function RankGridView({
  grid,
  unit,
  selected,
  onSelect,
  size = "md",
  legend = true,
  onRankChange,
  whose = "Your business",
}: {
  grid: Grid
  unit: DistanceUnit
  selected: string | null
  onSelect: (key: string) => void
  /** sm: one of a row of small maps (the competitors' grids). */
  size?: "sm" | "md" | "lg"
  /** Off when several maps share one legend. */
  legend?: boolean
  /** Given (the team editing), a double-click on a pin opens a box to change its rank: 1 to 20, or empty for not in the top 20. */
  onRankChange?: (point: GridPoint, rank: number | null) => Promise<void>
  /** Whose ranks the grid shows, for that box: "Your business", or a competitor's name. */
  whose?: string
}) {
  const [editing, setEditing] = useState<string | null>(null)
  const editPoint = editing ? grid.points.find((p) => keyOf(p) === editing) : undefined
  // The grid card runs the full width of the report, so the map can be tall
  // enough for its nine pins to sit apart.
  const height = size === "lg" ? 440 : size === "sm" ? 250 : 360

  const unavailable = (
    <div className="flex h-full flex-col items-center justify-center gap-2 bg-muted/40 px-6 text-center">
      <MapPinOff className="h-6 w-6 text-muted-foreground" />
      <p className="text-xs text-muted-foreground">
        {GOOGLE_MAPS_API_KEY
          ? "Google Maps didn’t load — check the Maps API key."
          : "Map unavailable — NEXT_PUBLIC_GOOGLE_MAPS_API_KEY isn’t configured."}
      </p>
    </div>
  )

  return (
    <div className="space-y-3">
      <div className="relative overflow-hidden rounded-xl border border-border" style={{ height }}>
        {GOOGLE_MAPS_API_KEY ? (
          <SafeMap fallback={unavailable}>
            <APIProvider apiKey={GOOGLE_MAPS_API_KEY}>
              <ScanMap
                centerLat={grid.centerLat}
                centerLng={grid.centerLng}
                gridSize={grid.gridSize}
                radiusMeters={grid.radiusMeters}
                pins={grid.points.map<MapPinData>((p) => ({ row: p.row, col: p.col, lat: p.lat, lng: p.lng, status: p.status, rank: p.rank, pointId: keyOf(p) }))}
                unit={unit}
                showCenterMarker={false}
                interactive={false}
                zoomable
                openPointId={selected}
                onPinClick={(pin) => pin.pointId && onSelect(pin.pointId)}
                onPinDoubleClick={
                  onRankChange &&
                  ((pin) => {
                    if (!pin.pointId) return
                    onSelect(pin.pointId)
                    setEditing(pin.pointId)
                  })
                }

                framePadding={0.14}
                pinBoost={size === "lg" ? 1.3 : size === "sm" ? 0.95 : 1.1}
              />
            </APIProvider>
          </SafeMap>
        ) : (
          unavailable
        )}
      </div>
      {legend && <RankLegend spacing={formatDistance(grid.spacingMeters, unit)} />}
      {onRankChange && editPoint && (
        <RankDialog
          key={editing}
          point={editPoint}
          title={`${whose} · ${pointPlace(editPoint.row, editPoint.col, grid.gridSize)}`}
          onSave={(rank) => onRankChange(editPoint, rank)}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  )
}

/** A rank the team can type at a point: 1 to 20, or null for not in the top 20. */
const isRank = (r: unknown): r is number | null => r === null || (Number.isInteger(r) && (r as number) >= 1 && (r as number) <= 20)
const RANK_ERROR = "A rank from 1 to 20"

/** The box a double-clicked pin opens: its rank, saved or left as it was. Also the Maps Tracker report's. */
export function RankDialog({ point, title, onSave, onClose }: { point: Pick<GridPoint, "rank" | "status">; title: string; onSave: (rank: number | null) => Promise<void>; onClose: () => void }) {
  const [draft, setDraft] = useState(point.rank?.toString() ?? "")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const save = async (e: FormEvent) => {
    e.preventDefault()
    const s = draft.trim()
    const rank = s === "" ? null : Number(s)
    if (!isRank(rank)) return setError(RANK_ERROR)
    if (rank === point.rank && point.status === "SUCCEEDED") return onClose()
    setBusy(true)
    setError("")
    try {
      await onSave(rank)
      onClose()
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : "Couldn't save")
      setBusy(false)
    }
  }
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <form onSubmit={save} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Edit rank</DialogTitle>
            <DialogDescription>
              {title}. A rank from 1 to 20, or leave it empty for not in the top 20.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-1.5">
            <label htmlFor="pin-rank" className="text-sm font-medium">
              Rank
            </label>
            <Input
              id="pin-rank"
              autoFocus
              type="number"
              inputMode="numeric"
              min={1}
              max={20}
              step={1}
              placeholder="Not in the top 20"
              value={draft}
              disabled={busy}
              aria-invalid={!!error}
              onChange={(e) => setDraft(e.target.value)}
            />
            {error && <p className="text-xs text-red-500">{error}</p>}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** The rank bands' colours, and how far apart the points are. */
export function RankLegend({ spacing }: { spacing: string }) {
  return (
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-x-3 gap-y-1">
          {RANK_BANDS.map((b) => (
            <span key={b.key} className="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <span className="h-2.5 w-2.5 rounded-full" style={{ background: b.color }} />
              {b.label}
            </span>
          ))}
        </div>
        <span className="text-[11px] text-muted-foreground">{spacing} between points</span>
      </div>
  )
}

/**
 * One grid point opened: the business's rank there and the three that top the search. A rank typed moves that
 * row and shifts the others, the business's own rank with them. At the business's pin the list is the Maps
 * results there (one search, `vis`), so its edits go to them and the pin follows.
 */
export function PointDetail({ grid, pointKey, business, vis }: { grid: Grid; pointKey: string | null; business: Business; vis?: Facts["visibility"] }) {
  const point = grid.points.find((p) => keyOf(p) === pointKey) ?? grid.points.find((p) => p.isCenter)!
  const c = rankColor(point.rank, point.status)
  const edit = useInlineEdit()
  // The audit's own grid is facts.grid; these paths edit its points.
  const at = ["grid", "points", grid.points.indexOf(point)]
  const results = point.isCenter && vis ? vis : null
  /** The list's row `i` in the Maps results, at the business's pin; -1 elsewhere. */
  const resultOf = (i: number) => (results ? results.results.findIndex((r) => r.rank === point.top[i].rank && r.isTarget === point.top[i].isTarget) : -1)
  const rank = (r: unknown) => {
    if (!isRank(r)) throw new Error(RANK_ERROR)
    return r
  }
  const field = (i: number, k: "title" | "rating" | "reviewCount") => (resultOf(i) >= 0 ? ["visibility", "results", resultOf(i), k] : [...at, "top", i, k])
  return (
    <div className="rounded-xl border border-border bg-muted/30 p-3">
      <div className="flex items-center justify-between gap-2">
        <div className="text-xs font-semibold">{pointPlace(point.row, point.col, grid.gridSize)}</div>
        <span className="rounded-full px-2 py-0.5 text-[11px] font-bold" style={{ background: c.bg, color: c.fg }}>
          {point.status === "FAILED" ? (
            "No data"
          ) : (
            <>
              You:{" "}
              {/* The list below moves with it. */}
              <Editable
                path={results ? ["visibility"] : at}
                value={point.rank}
                kind="number"
                placeholder="20+"
                merge={(r) => (results ? withResultRank(results, results.results.findIndex((x) => x.isTarget), rank(r), business) : withTargetRank(point, rank(r), business))}
              >
                {point.rank ? `#${point.rank}` : "20+"}
              </Editable>
            </>
          )}
        </span>
      </div>
      {edit && (
        <div className="mt-1.5 text-[11px] text-muted-foreground">
          Search:{" "}
          <Editable path={[...at, "status"]} value={point.status} kind={{ options: ["SUCCEEDED", "FAILED"] }}>
            {point.status === "FAILED" ? "failed (left out of the numbers)" : "ran"}
          </Editable>
        </div>
      )}
      {point.status === "FAILED" ? (
        <p className="mt-2 text-xs text-muted-foreground">This point&apos;s search didn&apos;t run, so it&apos;s left out of the numbers.</p>
      ) : (
        <ol className="mt-2 space-y-1.5">
          {point.top.map((t, i) => (
            <li key={`${i}-${t.rank}-${t.title}`} className={`flex items-center gap-2 text-xs ${t.isTarget ? "font-semibold text-brand" : ""}`}>
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-card text-[10px] font-bold ring-1 ring-border">
                <Editable
                  path={resultOf(i) >= 0 ? ["visibility"] : at}
                  value={t.rank}
                  kind="number"
                  required
                  merge={(r) => (results && resultOf(i) >= 0 ? withResultRank(results, resultOf(i), rank(r), business) : withPointRowRank(point, i, rank(r)))}
                >
                  {t.rank}
                </Editable>
              </span>
              <span className="min-w-0 flex-1 truncate">
                <Editable path={field(i, "title")} value={t.title} required>
                  {t.title}
                </Editable>
              </span>
              {(t.rating !== null || edit) && (
                <span className="shrink-0 text-muted-foreground">
                  <Editable path={field(i, "rating")} value={t.rating} kind="number" placeholder="Rating">
                    {t.rating?.toFixed(1)}
                  </Editable>
                  ★ ·{" "}
                  <Editable path={field(i, "reviewCount")} value={t.reviewCount} kind="number" placeholder="Reviews">
                    {t.reviewCount?.toLocaleString()}
                  </Editable>
                </span>
              )}
              {/* Taken out, the ones below come up a place. */}
              {results && resultOf(i) >= 0 ? (
                <EditButton remove path={["visibility"]} next={() => withoutResult(results, resultOf(i))} />
              ) : (
                <EditButton remove path={at} next={() => withPointRowRank(point, i, null)} />
              )}
            </li>
          ))}
          {edit && (
            <li>
              {results ? (
                <EditButton
                  path={["visibility", "results"]}
                  next={() => [
                    ...results.results,
                    { rank: results.results.reduce((n, r) => Math.max(n, r.rank), 0) + 1, title: "New business", cid: null, placeId: null, rating: null, reviewCount: null, category: null, domain: null, website: null, address: null, imageUrl: null, isTarget: false },
                  ]}
                  label="Add a business"
                />
              ) : (
                <EditButton
                  path={[...at, "top"]}
                  next={() => [...point.top, { rank: point.top.reduce((n, t) => Math.max(n, t.rank), 0) + 1, title: "New business", rating: null, reviewCount: null, isTarget: false }]}
                  label="Add a business"
                />
              )}
            </li>
          )}
        </ol>
      )}
    </div>
  )
}

export { keyOf as gridPointKey }
