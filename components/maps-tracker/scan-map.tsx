"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { Map, AdvancedMarker } from "@vis.gl/react-google-maps"
import { MapPinOff } from "lucide-react"
import { SafeMap } from "@/components/maps-tracker/safe-map"
import {
  bandKeyFor,
  deriveSpacingMeters,
  formatDistance,
  generateGrid,
  pointOffsetMeters,
  rankColor,
  type DistanceUnit,
  type PointStatus,
  type RankBandKey,
} from "./grid"

export interface MapPinData {
  row: number
  col: number
  lat: number
  lng: number
  status: PointStatus
  rank: number | null
  pointId?: string
}

/**
 * Google's publicly documented placeholder Map ID. It renders the full default
 * basemap: every POI icon, every business label, saturated parks and water.
 *
 * That is the wrong basemap for this tool. A rank pin is a coloured circle, and
 * so is a Google POI pin, so on a busy high street the two compete and the grid
 * is hard to read — which is why Local Falcon and the rest ship a desaturated,
 * label-light map.
 *
 * Fixing that is NOT a code change. Advanced Markers require a Map ID, and when
 * a Map ID is present the Maps JS API ignores an inline `styles` array
 * entirely — styling has to come from a cloud map style attached to the ID.
 * So: create a style in Google Cloud Console (Map Styles → new style →
 * turn Points of interest, Business and Transit labels/icons off, drop the
 * saturation), attach it to a Map ID, and set that ID as
 * NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID. Every map in the app picks it up from here.
 */
const DEFAULT_MAP_ID = "DEMO_MAP_ID"

/**
 * Anchor every marker on its own centre.
 *
 * The library's defaults are anchorLeft "-50%" and anchorTop "-100%", i.e. the
 * bottom tip of a teardrop pin. Our pins are circles, so the default parked
 * each one a full pin-height ABOVE the coordinate it was reporting — on a tool
 * whose entire premise is "this dot is that street corner", that is wrong.
 *
 * `anchorPoint` would say the same thing in one prop but is deprecated as of
 * @vis.gl/react-google-maps 1.9.
 */
const CENTRE_ANCHOR = { anchorLeft: "-50%", anchorTop: "-50%" } as const

function CenterMarker({
  lat,
  lng,
  onCenterChange,
}: {
  lat: number
  lng: number
  /** When set, the marker is draggable — dropping it moves the grid to preview
   *  ranking from that spot instead of the business's stored address. */
  onCenterChange?: (lat: number, lng: number) => void
}) {
  return (
    <AdvancedMarker
      position={{ lat, lng }}
      zIndex={10}
      {...CENTRE_ANCHOR}
      draggable={onCenterChange != null}
      onDragEnd={(e) => {
        const pos = e.latLng
        if (pos && onCenterChange) onCenterChange(pos.lat(), pos.lng())
      }}
    >
      {/* Brand blue, not the red it used to be: #DC2626 is also the "ranked
          16-20" colour on this very map, so a red centre marker was
          indistinguishable from a bad result sitting on top of the business. */}
      <div
        className="mt-pin mt-pin--centre"
        style={{ cursor: onCenterChange ? "grab" : "default" }}
        title={onCenterChange ? "Drag to preview ranking from a different spot" : undefined}
        aria-label="Business location"
      />
    </AdvancedMarker>
  )
}

/**
 * Pin diameter, by how many pins share the map.
 *
 * One fixed size cannot serve both ends of the grid range. 26px was chosen so
 * that 121 pins at 11x11 do not read as a wall of circles — but the same pin on
 * a 3x3, which spreads nine points over a mile and a half, is a speck sitting
 * on a city block, and the rank inside it is barely legible.
 *
 * So it scales with the grid. Small grids have the room and take it; dense
 * grids keep roughly what they had. The idle and live variants derive from the
 * same number at the ratios they already used (12/26 and 16/26), so the three
 * states stay in proportion at every size.
 */
function pinScale(gridSize: number, boost = 1): {
  scored: number
  font: number
  idle: number
  live: number
} {
  const base =
    gridSize <= 5 ? 38
    : gridSize <= 7 ? 34
    : gridSize <= 9 ? 30
    : gridSize <= 11 ? 28
    : gridSize <= 15 ? 26
    : 24
  // `boost` is for contexts with more room than the dashboard's map card —
  // the report, which gives the map the full sheet width and has no rail
  // beside it competing for attention.
  const scored = Math.round(base * boost)
  return {
    scored,
    // 0.42, not the 0.46 it was while the pin carried a 2-3px white ring.
    // box-sizing is border-box, so dropping the ring handed the fill those
    // pixels back; holding the old ratio would have left the number looking
    // crowded against the edge of its own circle.
    font: Math.round(scored * 0.42 * 10) / 10,
    idle: Math.round(scored * 0.46),
    live: Math.round(scored * 0.62),
  }
}

function GridPin({
  pin,
  rank,
  spacingMeters,
  gridSize,
  unit,
  dimmed,
  open,
  onClick,
  pinBoost,
}: {
  pin: MapPinData
  /** Whose rank is being drawn — the target's, or a compared competitor's. */
  rank: number | null
  spacingMeters: number
  gridSize: number
  unit: DistanceUnit
  dimmed: boolean
  open: boolean
  onClick?: () => void
  pinBoost?: number
}) {
  const color = rankColor(rank, pin.status)
  const idle = pin.status === "PENDING"
  const live = pin.status === "RUNNING"
  const scored = !idle && !live

  const { distanceMeters, bearing } = pointOffsetMeters(pin.row, pin.col, gridSize, spacingMeters)
  const where = `${formatDistance(distanceMeters, unit)} ${bearing}`
  const what =
    pin.status === "FAILED" ? "Search failed here"
    : rank != null ? `Rank #${rank}`
    : pin.status === "SUCCEEDED" ? "Not in the top 20"
    : "Not searched yet"

  const cls = [
    "mt-pin",
    idle ? "mt-pin--idle" : live ? "mt-pin--live" : "mt-pin--scored",
    dimmed ? "mt-pin--dim" : "",
    open ? "mt-pin--open" : "",
  ].filter(Boolean).join(" ")

  // The scale on :hover lives on this element, while the library applies the
  // anchor offset as a transform on the wrapper it renders around it. Putting
  // both on one node would make the pin jump off its coordinate on hover.
  // Size is inline rather than a CSS class because it varies per scan. The
  // stylesheet still carries the defaults, so a pin renders correctly even if
  // this is ever bypassed.
  const size = pinScale(gridSize, pinBoost)
  // "20+" is the only three-character label and the one a weak scan is full
  // of, so it gets a slightly smaller face rather than touching the edge.
  const fontSize = color.label.length >= 3 ? Math.round(size.font * 0.82 * 10) / 10 : size.font
  const content = (
    <span
      className={cls}
      style={
        scored
          ? {
              background: color.bg,
              color: color.fg,
              width: size.scored,
              height: size.scored,
              fontSize,
            }
          : idle
            ? { width: size.idle, height: size.idle }
            : { width: size.live, height: size.live }
      }
      title={`${what} · ${where}`}
    >
      {scored ? color.label : ""}
    </span>
  )

  return (
    <AdvancedMarker
      position={{ lat: pin.lat, lng: pin.lng }}
      zIndex={idle ? 1 : live ? 3 : open ? 6 : 5}
      {...CENTRE_ANCHOR}
      onClick={onClick}
    >
      {onClick ? (
        <button type="button" className="mt-pin-hit" onClick={onClick} aria-label={`${what}, ${where}`}
          style={{ border: "none", background: "none", padding: 0, cursor: "pointer" }}>
          {content}
        </button>
      ) : (
        content
      )}
    </AdvancedMarker>
  )
}

// Assumes an ancestor <APIProvider> (see page.tsx — it wraps the whole page so
// LocationPicker's useMapsLibrary("places") shares the same Maps JS context
// as this map, rather than each component loading/checking for its own).
export function ScanMap({
  centerLat,
  centerLng,
  gridSize,
  radiusMeters,
  pins,
  onPinClick,
  onPinDoubleClick,
  defaultZoom = 14,
  showCenterMarker = true,
  onCenterChange,
  dimBand = null,
  openPointId = null,
  unit = "IMPERIAL",
  interactive = true,
  rankOverride = null,
  framePadding = 0.08,
  pinBoost = 1,
  zoomable = false,
}: {
  centerLat: number
  centerLng: number
  gridSize: number
  radiusMeters: number
  /** When null, idle preview pins are generated locally (pre-scan). Once a scan exists, pass its live points. */
  pins: MapPinData[] | null
  onPinClick?: (pin: MapPinData) => void
  /** Given, a double-click on a scored pin calls it instead of zooming the map (the Maps audit's team edit). */
  onPinDoubleClick?: (pin: MapPinData) => void
  /** Initial zoom before any fitBounds call — lower before a location is picked so the map isn't zoomed into an arbitrary fallback point. */
  defaultZoom?: number
  /** False before a real business location is chosen — there's nothing to mark yet. */
  showCenterMarker?: boolean
  /** Makes the center pin draggable — provide only pre-scan; a running/completed scan's center is locked (it's what was actually scanned). */
  onCenterChange?: (lat: number, lng: number) => void
  /** When set, pins outside this rank band fade back so the band stands alone. */
  dimBand?: RankBandKey | null
  /** The pin whose drawer is open — gets a ring so the drawer has a visible source. */
  openPointId?: string | null
  /** Only affects the distance shown in a pin's tooltip. */
  unit?: DistanceUnit
  /** False on the report: a reader looks, they don't pan or click. */
  interactive?: boolean
  /**
   * "Compare on map": `row:col` -> that competitor's rank at the point. When
   * set, every pin is drawn from THIS instead of the target's own
   * rank. A key that is absent means the competitor was not in the top 20
   * there — a real not-found, drawn exactly as the target's would be.
   */
  /** Fraction of the map's smaller side left as margin when framing the grid.
   *  Lower frames tighter. The report uses a small value; the interactive map
   *  keeps more, since its corners hold Google's own controls. */
  framePadding?: number
  /** Multiplies pin diameter. For surfaces with more room than the dashboard card. */
  pinBoost?: number
  /** Lets a non-interactive map still be zoomed — a report is read-only but
   *  a reader still wants to look closer at a corner of the grid. */
  zoomable?: boolean
  rankOverride?: Map<string, number | null> | null
}) {
  const spacingMeters = deriveSpacingMeters(gridSize, radiusMeters)

  // A double-click is told from two clicks: the map takes a pin's own
  // dblclick before React sees it. One click can arrive twice (the marker's
  // gmp-click and its button's), so a repeat inside 60ms is the same click.
  const lastClick = useRef<{ key: string; at: number } | null>(null)
  const clickPin = (p: MapPinData) => {
    const key = `${p.row}:${p.col}`
    const now = performance.now()
    const prev = lastClick.current?.key === key ? now - lastClick.current.at : Infinity
    if (prev < 60) return
    lastClick.current = { key, at: now }
    if (onPinDoubleClick && prev < 450) {
      lastClick.current = null
      onPinDoubleClick(p)
    } else if (p.status === "SUCCEEDED") onPinClick?.(p)
  }

  // Stable identity so the pins don't re-render needlessly on each two-second
  // poll.
  const rankFor = useCallback(
    (pin: MapPinData): number | null =>
      rankOverride ? (rankOverride.get(`${pin.row}:${pin.col}`) ?? null) : pin.rank,
    [rankOverride],
  )

  const previewPins = useMemo<MapPinData[]>(() => {
    if (pins) return pins
    if (radiusMeters <= 0) return []
    return generateGrid(centerLat, centerLng, gridSize, radiusMeters)
      .filter((p) => !p.isCenter)
      .map((p) => ({ row: p.row, col: p.col, lat: p.lat, lng: p.lng, status: "PENDING" as PointStatus, rank: null }))
  }, [pins, centerLat, centerLng, gridSize, radiusMeters])

  const [mapInstance, setMapInstance] = useState<google.maps.Map | null>(null)
  // Set the moment the user drags the map. After that we never re-frame it —
  // yanking the view back while someone is examining a corner is worse than
  // an imperfect fit.
  const [userMoved, setUserMoved] = useState(false)
  const [sizeTick, setSizeTick] = useState(0)

  // The map card's height changes between screens: the tall setup rail is
  // replaced by three short progress cards when a scan starts, so the map gets
  // shorter. A fitBounds computed at the old height is never corrected, which
  // left the whole grid as a speck in the middle of a city while the scan ran
  // — exactly when the pins landing are the thing worth watching.
  useEffect(() => {
    if (!mapInstance || typeof ResizeObserver === "undefined") return
    const el = mapInstance.getDiv()
    if (!el) return
    const ro = new ResizeObserver(() => setSizeTick((t) => t + 1))
    ro.observe(el)
    return () => ro.disconnect()
  }, [mapInstance])

  // A new area to frame means the user's old pan no longer applies.
  useEffect(() => {
    setUserMoved(false)
  }, [centerLat, centerLng, gridSize, radiusMeters])

  // Framed from the grid's geometry rather than from `pins`, which is a fresh
  // array on every two-second poll — fitting off that would re-frame the map
  // continuously while a scan ran.
  useEffect(() => {
    // Nothing to fit yet (no location picked, radiusMeters is 0) — leave the
    // default center/zoom alone rather than collapsing to a single-point zoom.
    if (!mapInstance || radiusMeters <= 0 || userMoved) return
    const grid = generateGrid(centerLat, centerLng, gridSize, radiusMeters)
    if (grid.length === 0) return
    const bounds = new google.maps.LatLngBounds()
    for (const p of grid) bounds.extend({ lat: p.lat, lng: p.lng })
    // fitBounds snaps to a WHOLE zoom level unless fractional zoom is on, and
    // it always rounds down — so a grid that needs zoom 15.8 is drawn at 15,
    // i.e. framed almost a full level wider than asked for. That, more than
    // the padding, is why the grid used to sit small inside a lot of map.
    mapInstance.setOptions({ isFractionalZoomEnabled: true })
    // Padding scales with the viewport rather than the old flat 48px, which was
    // tuned when the map was a ~400px card. On the full-height canvas a fixed
    // 48 left a large grid as a speck with empty map all around it; on a phone
    // the same 48 ate most of the width. Proportional, then clamped.
    const el = mapInstance.getDiv()
    const smaller = el ? Math.min(el.clientWidth, el.clientHeight) : 400
    const pad = Math.round(
      Math.max(framePadding * 220, Math.min(96, smaller * framePadding)),
    )
    mapInstance.fitBounds(bounds, pad)
  }, [mapInstance, centerLat, centerLng, gridSize, radiusMeters, sizeTick, userMoved])

  // Every Maps Tracker map is this one: if Google refuses the key or the map throws,
  // its box says so and the page carries on (the report, the share page, the new-scan form).
  return (
    <SafeMap fallback={<MapUnavailable />}>
    <Map
      mapId={process.env.NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID || DEFAULT_MAP_ID}
      defaultCenter={{ lat: centerLat, lng: centerLng }}
      defaultZoom={defaultZoom}
      // "greedy" captured every mouse-wheel tick for map zoom, so scrolling
      // the page while the cursor happened to be over the map did nothing.
      // "cooperative" requires Ctrl/Cmd+scroll to zoom the map (shows a small
      // hint overlay) and passes a plain wheel-scroll through to the page —
      // the standard fix for an embedded map inside a scrollable page.
      gestureHandling={interactive || zoomable ? "cooperative" : "none"}
      disableDefaultUI={!interactive}
      // A read-only map with zoom still needs the +/- buttons: "cooperative"
      // gesture handling means a bare scroll wheel scrolls the PAGE, so
      // without the buttons there is no discoverable way to zoom at all.
      zoomControl={interactive || zoomable}
      // Google's POI pins are the same shape and size as our rank pins and sit
      // in the same places, so on a busy high street they compete with the
      // thing the map exists to show. This stops them being interactive; it
      // does NOT hide them — that needs a cloud map style, see DEFAULT_MAP_ID.
      clickableIcons={false}
      // A double-click on a pin edits it rather than zooming in.
      disableDoubleClickZoom={!!onPinDoubleClick}
      onIdle={(e) => setMapInstance(e.map)}
      onDragstart={() => setUserMoved(true)}
      style={{ width: "100%", height: "100%" }}
    >
      {showCenterMarker && (
        <CenterMarker lat={centerLat} lng={centerLng} onCenterChange={interactive ? onCenterChange : undefined} />
      )}
      {previewPins.map((p) => (
        <GridPin
          key={`${p.row}-${p.col}`}
          pin={p}
          rank={rankFor(p)}
          gridSize={gridSize}
          pinBoost={pinBoost}
          spacingMeters={spacingMeters}
          unit={unit}
          dimmed={dimBand != null && bandKeyFor(rankFor(p), p.status) !== dimBand}
          open={openPointId != null && p.pointId === openPointId}
          // Only SUCCEEDED pins have a top-results payload to show — only
          // those look/act clickable, so hover state doesn't lie.
          //
          // Deliberately NOT gated on `interactive`. That flag is about
          // driving the MAP — panning, zooming, the default controls — and a
          // report wants none of that while still letting a reader open a
          // point to see what ranked there. Whether pins are clickable is
          // decided by whether a caller passed onPinClick.
          onClick={
            (onPinClick && p.status === "SUCCEEDED") || (onPinDoubleClick && (p.status === "SUCCEEDED" || p.status === "FAILED")) ? () => clickPin(p) : undefined
          }
        />
      ))}
    </Map>
    </SafeMap>
  )
}

function MapUnavailable() {
  return (
    <div style={{ height: "100%", minHeight: 160, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 8, padding: 24, textAlign: "center", background: "var(--bg-inset)" }}>
      <MapPinOff size={22} style={{ color: "var(--text-mute)" }} aria-hidden />
      <span style={{ fontSize: 12, color: "var(--text-mute)" }}>Google Maps didn&apos;t load, so the map isn&apos;t shown. Everything else on this page still works.</span>
    </div>
  )
}
