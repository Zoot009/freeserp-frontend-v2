"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import Image from "next/image"
import { useParams } from "next/navigation"
import { ArrowLeft, Pencil, RotateCcw, Share2 } from "lucide-react"
import { APIProvider } from "@vis.gl/react-google-maps"
import { Link, useRouter } from "@/i18n/navigation"
import { api, ApiError } from "@/lib/api"
import { ScanReport } from "@/components/maps-tracker/scan-report"
import { ScanMap, type MapPinData } from "@/components/maps-tracker/scan-map"
import { ScanProgress } from "@/components/maps-tracker/scan-progress"
import { KeywordChips } from "@/components/maps-tracker/keyword-chips"
import { useCompetitors } from "@/components/maps-tracker/use-competitors"
import { DownloadPdf } from "@/components/maps-tracker/download-pdf"
import { capturePdf, keepMapPictures } from "@/lib/capture"
import { saveOne } from "@/lib/save-images"
import { ShareAuditDialog } from "@/components/gbp-audit/share-dialog"
import { Figure, FigureProvider, InlineEditProvider } from "@/components/gbp-audit/inline-edit"
import { useScanEdits } from "@/components/maps-tracker/scan-edits"
import { RankingBar } from "@/components/report-builder/ranking-bar"
import { ConfirmDialog } from "@/components/dashboard/confirm-dialog"
import { useAuth } from "@/lib/auth"
import type { Scan } from "@/components/maps-tracker/types"
import { DemoBanner, useDemoGuard } from "@/components/dashboard/demo-banner"
import { DEMO_BRAND, DEMO_ID } from "@/lib/demo/shared"
import { MAPS_TRACKER_CREATE_HREF } from "@/lib/demo/maps-tracker"

const GOOGLE_MAPS_API_KEY = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY
const LIST = "/dashboard/google-maps-tracker"
const POLL_MS = 2000
const DEMO_STORE = DEMO_BRAND.store.name
/** How long a finished scan keeps polling for its AI report before leaving it to a reload. */
const AI_WAIT_MS = 5 * 60_000

// Before the report's map loads, so the PDF can draw it.
keepMapPictures()

function isTerminal(status: string): boolean {
  return status === "COMPLETED" || status === "PARTIAL" || status === "FAILED" || status === "CANCELLED"
}

/**
 * A scan, as its report — the ONE place a scan is read.
 *
 * Opening a scan from the list, from the report button, from the overview card
 * or straight after creating one all land here (the old dashboard scan url
 * forwards to it). A clean sheet with the FreeSERP letterhead, no dashboard
 * around it, so it reads and prints as a document. Owner-only: another account
 * gets a 404.
 *
 * The owner's controls sit in a bar above the letterhead — back to the scans,
 * download as PDF, scan again — with the keyword chips under the letterhead; both are
 * left out of print. While a scan is still running, the page shows its progress
 * and the map filling in, then becomes the report the moment the last point
 * lands.
 *
 * The in-house team can edit a finished scan's report in place ("Edit data"):
 * see scan-edits.ts. Other accounts, the shared link and the client report
 * builder read the edited scan.
 */
export default function ScanReportPage() {
  const router = useRouter()
  const params = useParams<{ scanId: string; keywordId: string }>()
  const isDemo = params.scanId === DEMO_ID
  // The demo scan is read-only: re-running it shows the demo prompt instead.
  const guard = useDemoGuard(isDemo, MAPS_TRACKER_CREATE_HREF)
  const [scan, setScan] = useState<Scan | null>(null)
  const [error, setError] = useState<string | null>(null)
  // Apart from `error`, which every good poll clears: a failed Cancel must stay
  // on screen while the scan it didn't stop carries on.
  const [cancelError, setCancelError] = useState<string | null>(null)
  // Several polls in a row have failed: what's on screen may no longer be live.
  const [unreachable, setUnreachable] = useState(false)
  const [notFound, setNotFound] = useState(false)
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const [shareOpen, setShareOpen] = useState(false)
  const sheetRef = useRef<HTMLDivElement>(null)
  const [pdfFailed, setPdfFailed] = useState(false)
  const { user } = useAuth()
  const [editing, setEditing] = useState(false)
  const [confirmReset, setConfirmReset] = useState(false)
  const [resetting, setResetting] = useState(false)
  // Moves on after every edit: the competitor list and an open point are read again.
  const [version, setVersion] = useState(0)
  const edits = useScanEdits(scan, (s) => {
    setScan(s)
    setVersion((v) => v + 1)
  })
  // The ranking bar where it was let go, until the scan saved at it comes back.
  const [bar, setBar] = useState<number | null>(null)
  const [barError, setBarError] = useState("")
  const barTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const shift = bar ?? scan?.reportEdits?.shift ?? 0
  // Every ranking shown that many places better or worse, never changing them;
  // saved once it rests. The AI analysis is rewritten for the new rankings.
  const moveRankings = (n: number) => {
    setBar(n)
    setBarError("")
    clearTimeout(barTimer.current)
    barTimer.current = setTimeout(() => {
      edits.shift(n).then(
        () => setBar((b) => (b === n ? null : b)),
        (err: Error) => {
          setBar((b) => (b === n ? null : b))
          setBarError(err.message)
        },
      )
    }, 400)
  }
  // The analysis being rewritten for the bar's place: read the scan again until it lands.
  const rewriting = !!scan?.reportEdits?.shift && scan.aiReport?.status === "GENERATING"
  useEffect(() => {
    if (!rewriting) return
    const t = setInterval(() => {
      // A failed read is tried again on the next tick.
      api.get<{ scan: Scan }>(`/api/maps-tracker/scans/${params.scanId}`).then(({ scan: s }) => setScan(s), () => undefined)
    }, 3000)
    return () => clearInterval(t)
  }, [rewriting, params.scanId])

  const stopPolling = useCallback(() => {
    if (pollRef.current) {
      clearInterval(pollRef.current)
      pollRef.current = null
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    // One request at a time: a slow one no longer stacks ten more behind it.
    let inFlight = false
    let terminalSince: number | null = null
    let failedPolls = 0

    const tick = async (first = false) => {
      if (inFlight) return
      inFlight = true
      try {
        const { scan: updated } = await api.get<{ scan: Scan }>(`/api/maps-tracker/scans/${params.scanId}`)
        if (cancelled) return
        // Never back from finished to running: that is only ever a slow,
        // older answer landing after the newer one.
        setScan((prev) => (prev && isTerminal(prev.status) && !isTerminal(updated.status) ? prev : updated))
        setError(null)
        failedPolls = 0
        setUnreachable(false)
        if (!isTerminal(updated.status)) return
        terminalSince ??= Date.now()
        // The AI report comes AFTER the scan finishes: its job is queued once
        // the status is final, and the report only exists once a worker picks
        // that up. So a finished scan with no report yet is still waiting on
        // it — treating that as settled stopped the polling for good and left
        // "Writing up…" spinning until a reload. Only a failed or cancelled
        // scan never gets one.
        const aiSettled =
          !updated.aiAnalysisRequested ||
          updated.status === "FAILED" ||
          updated.status === "CANCELLED" ||
          updated.aiReport?.status === "COMPLETED" ||
          updated.aiReport?.status === "FAILED"
        if (aiSettled || Date.now() - terminalSince > AI_WAIT_MS) stopPolling()
      } catch (err) {
        if (cancelled) return
        if (first) {
          if (err instanceof ApiError && err.status === 404) setNotFound(true)
          else setError(err instanceof ApiError ? err.message : "Couldn't load this report.")
          stopPolling()
        } else if (err instanceof ApiError && err.status === 404) {
          // Deleted since it loaded.
          setNotFound(true)
          stopPolling()
        } else if (++failedPolls >= 3) {
          // Keep polling, but stop letting the last good answer pass for a live
          // one: with the backend down this sat on "Scanning · 12 of 49" for good,
          // with nothing to say it had stopped updating.
          setUnreachable(true)
        }
      } finally {
        inFlight = false
      }
    }

    void tick(true)
    pollRef.current = setInterval(() => void tick(), POLL_MS)
    return () => {
      cancelled = true
      stopPolling()
    }
  }, [params.scanId, stopPolling])

  // The keyword on screen. Switching is local state plus a history.replaceState
  // of the url: routing to the new [keywordId] remounted the whole page — a
  // "Loading report…" flash and a fresh fetch of a scan already in hand.
  const [keywordId, setKeywordId] = useState(params.keywordId)
  // A url naming a keyword this scan doesn't have — an old ?k= link, a typo —
  // opens its first keyword rather than an error page.
  const keyword = scan?.keywords.find((k) => k.id === keywordId) ?? scan?.keywords[0] ?? null
  const running = scan != null && !isTerminal(scan.status)
  // Not CANCELLED: a cancelled scan is never finalised, so its keywords carry
  // no figures — as a report it read "0 searches" beside a map full of ranks.
  // It shows the points it reached instead, like a scan still running.
  const hasResults = scan?.status === "COMPLETED" || scan?.status === "PARTIAL"
  const isCancelled = scan?.status === "CANCELLED"

  // Its own fetch: the leaderboard is computed on demand, so a slow one never
  // holds up the rest of the report, and a failed one still leaves it readable.
  const { leaderboard, loading } = useCompetitors(params.scanId, keyword?.id ?? null, hasResults, version)
  // The keyword on screen and whether its leaderboard is still coming, once
  // drawn: the PDF download waits on it between keywords.
  const shownRef = useRef({ id: "", loading: true })
  useEffect(() => {
    shownRef.current = { id: keyword?.id ?? "", loading }
  })

  // The map while points are landing — above the early returns, so the hook
  // count never changes between renders.
  const livePins = useMemo<MapPinData[] | null>(
    () =>
      keyword
        ? keyword.points.map((p) => ({
            row: p.row, col: p.col, lat: p.latitude, lng: p.longitude,
            status: p.status, rank: p.rank, pointId: p.id,
          }))
        : null,
    [keyword],
  )

  async function resetEdits() {
    setResetting(true)
    try {
      await edits.reset()
      setConfirmReset(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't reset the scan.")
      setConfirmReset(false)
    } finally {
      setResetting(false)
    }
  }

  /** The chosen keywords' reports as one PDF, each from a new page: shown on screen in turn, then back to the one that was. */
  async function downloadPdf(ids: string[], onStep: (n: number) => void) {
    const sheet = sheetRef.current
    if (!scan || !keyword || !sheet) return
    const back = keyword.id
    const name = scan.location.name
    const chosen = scan.keywords.filter((k) => ids.includes(k.id))
    setPdfFailed(false)
    try {
      const blob = await capturePdf(
        chosen.map((kw, i) => ({
          el: sheet,
          footer: `${name} · “${kw.keyword}” · Prepared by FreeSERP`,
          before: async () => {
            onStep(i + 1)
            setKeywordId(kw.id)
            // ponytail: polled rather than awaited from React; 15s at most, then drawn as it stands.
            for (const end = Date.now() + 15_000; Date.now() < end && (shownRef.current.id !== kw.id || shownRef.current.loading); )
              await new Promise((ok) => setTimeout(ok, 100))
          },
        })),
        { title: chosen.length === 1 ? `${name} - ${chosen[0].keyword}` : `${name} - Google Maps rankings` },
      )
      saveOne(name, chosen.length === 1 ? chosen[0].keyword : `${chosen.length} keywords`, ".pdf", blob)
    } catch (err) {
      console.warn("[maps-tracker] PDF failed", err)
      setPdfFailed(true)
    } finally {
      setKeywordId(back)
    }
  }

  async function cancelScan() {
    if (!scan) return
    try {
      await api.post(`/api/maps-tracker/scans/${scan.id}/cancel`)
      stopPolling()
      router.push(LIST)
    } catch (err) {
      setCancelError(err instanceof ApiError ? err.message : "Couldn't cancel the scan.")
    }
  }

  const message = (text: string) => (
    <div className="mt-page mt-report">
      <div className="mt-sheet" style={{ textAlign: "center" }}>
        <div className="tiny muted" style={{ padding: "40px 0 16px" }}>{text}</div>
        <Link href={LIST} className="btn sm">All scans</Link>
      </div>
    </div>
  )

  if (notFound) return message("That scan isn't here. It may have been removed, or it belongs to another account.")
  if (!scan) {
    // On the report's own light sheet, so dark mode doesn't flash dark first.
    return error ? message(error) : (
      <div className="mt-page mt-report">
        <div style={{ padding: 60, textAlign: "center" }} className="tiny muted">Loading report…</div>
      </div>
    )
  }
  if (!keyword) return message("This scan has no keywords to report on.")

  // Counted from the points: pointsDone counts every point that finished,
  // failed ones included, so a partial scan read "49 of 49".
  const failedPoints = scan.keywords.reduce((n, k) => n + k.points.filter((p) => p.status === "FAILED").length, 0)

  const banner =
    scan.status === "PARTIAL" ? (
      <div className="mt-pm-banner" data-tone="warn">
        Finished with {scan.totalPoints - failedPoints} of {scan.totalPoints} points. The {failedPoints} that
        failed {failedPoints === 1 ? "was" : "were"} refunded.
      </div>
    ) : scan.status === "FAILED" ? (
      <div className="mt-pm-banner" data-tone="neg">
        This scan couldn&apos;t run. {scan.errorMessage ?? "Your credits were returned."}
      </div>
    ) : scan.status === "CANCELLED" ? (
      <div className="mt-pm-banner" data-tone="mute">
        Cancelled after {scan.pointsDone} of {scan.totalPoints} points. Unused credits were returned.
      </div>
    ) : null

  const canEdit = !!user?.inhouse && hasResults && !isDemo

  return (
    <InlineEditProvider value={canEdit && editing && !shift ? edits.save : null}>
    <FigureProvider value={scan.reportEdits?.text ?? null}>
    <div className="mt-page mt-report">
      <div className="mt-sheet" ref={sheetRef}>
        {isDemo && <DemoBanner createHref={MAPS_TRACKER_CREATE_HREF} subject={DEMO_STORE} />}
        {/* The owner's controls. Never printed: a printed report is the
            document, not the tool that made it. */}
        <div className="mt-rbar print:hidden">
          <Link href={LIST} className="mt-rbar-back">
            <ArrowLeft size={15} /> All scans
          </Link>
          <div className="mt-rbar-acts">
            {canEdit && (
              <button type="button" className={editing ? "btn primary sm" : "btn sm"} onClick={() => setEditing((v) => !v)} aria-pressed={editing}>
                <Pencil size={13} /> {editing ? "Done editing" : "Edit data"}
              </button>
            )}
            {hasResults && !isDemo && (
              <button type="button" className="btn sm" onClick={() => setShareOpen(true)} title="A link anyone can open, no account needed">
                <Share2 size={13} /> {scan.shareToken ? "Shared link" : "Share"}
              </button>
            )}
            {hasResults && <DownloadPdf keywords={scan.keywords} save={downloadPdf} />}
            {isTerminal(scan.status) &&
              (isDemo ? (
                <button type="button" className="btn primary sm" onClick={guard(() => undefined)}>Scan again</button>
              ) : (
                <Link href={`${LIST}/new?from=${scan.id}`} className="btn primary sm">Scan again</Link>
              ))}
          </div>
        </div>

        {canEdit && editing && (
          <div className="sticky top-2 z-20 mb-6 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-[10px] border border-brand/40 bg-brand-soft/95 px-4 py-2.5 text-[13px] shadow-sm backdrop-blur print:hidden">
            {shift ? (
              <span className="min-w-0 flex-1">
                <b className="font-medium">Editing.</b> The ranking bar is moving every ranking. Double-click a pin for its rank, or open one to change
                what Google showed there: a point you edit keeps what you type wherever the bar is. To change anything else, set the bar back to{" "}
                <b className="font-medium">As found</b>.
              </span>
            ) : (
              <span className="min-w-0 flex-1">
                <b className="font-medium">Editing.</b> Click any outlined value to change it, double-click a pin for its rank (while comparing, the
                compared business&apos;s), or open a pin or a business in the list to edit it; a point you edit keeps what you type when the
                ranking bar moves. Enter or clicking away saves, Esc cancels. The figures follow the data unless you type them yourself; clear a
                typed figure to get the worked-out one back.
              </span>
            )}
            {scan.editedAt && (
              <button type="button" className="inline-flex items-center gap-1 font-medium text-muted-foreground hover:text-foreground" onClick={() => setConfirmReset(true)}>
                <RotateCcw size={13} /> Reset to Google&apos;s data
              </button>
            )}
            <button type="button" className="btn primary sm" onClick={() => setEditing(false)}>
              Done
            </button>
            <div className="basis-full">
              <RankingBar
                value={shift}
                onChange={moveRankings}
                error={barError}
                note="Measured from what the scan found, so it never adds up, and points you edited stay as typed. The AI analysis is rewritten for each place; the shared link shows it."
              />
            </div>
          </div>
        )}

        <div className="row" style={{ justifyContent: "space-between", marginBottom: 40 }}>
          <div className="row" style={{ gap: 9 }}>
            {/* Same mark and wordmark as the dashboard sidebar. */}
            <Image src="/logo.png" alt="FreeSERP" width={32} height={32} className="mt-mark" priority />
            <span style={{ fontSize: 16, fontWeight: 600, letterSpacing: "-0.01em" }}>FreeSERP</span>
          </div>
          <div className="tiny muted tabular">
            <Figure k="date" text={new Date(scan.createdAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }).toUpperCase()} />
          </div>
        </div>

        {/* One report per keyword; a multi-keyword run switches between them. */}
        {scan.keywords.length > 1 && (
          <div className="mt-rbar-kws print:hidden">
            <KeywordChips
              keywords={scan.keywords}
              activeId={keyword.id}
              onChange={(id) => {
                setKeywordId(id)
                // The url's last segment is the keyword; the locale prefix, if
                // any, stays as it is.
                const path = window.location.pathname.replace(/[^/]+$/, encodeURIComponent(id))
                window.history.replaceState(null, "", path + window.location.search)
              }}
            />
          </div>
        )}

        {banner && <div className="mt-rbanner">{banner}</div>}
        {(cancelError ?? error) && (
          <div className="mt-pm-banner mt-rbanner" data-tone="neg" role="alert">{cancelError ?? error}</div>
        )}
        {pdfFailed && (
          <div className="mt-pm-banner mt-rbanner print:hidden" data-tone="neg" role="alert">Couldn&apos;t make the PDF. Please try again.</div>
        )}
        {unreachable && (
          <div className="mt-pm-banner mt-rbanner" data-tone="warn" role="status">
            Can&apos;t reach FreeSERP right now, so this page has stopped updating.
            {running ? " Your scan carries on regardless." : ""} It will catch up on its own once the connection is back.
          </div>
        )}

        {running || isCancelled ? (
          // Still scanning, or stopped part-way: the map with the points that
          // landed. Only a running scan has progress to show.
          <>
            <div style={{ maxWidth: 680, marginBottom: 24 }}>
              <div className="mt-eyebrow" style={{ marginBottom: 10 }}>Google Maps · &ldquo;{keyword.keyword}&rdquo;</div>
              <h2>{running ? "Scanning the neighbourhood…" : "Where it ranked before the scan was cancelled"}</h2>
            </div>
            {running && (
              <ScanProgress pointsDone={scan.pointsDone} totalPoints={scan.totalPoints} onCancel={() => void cancelScan()} />
            )}
            {GOOGLE_MAPS_API_KEY && livePins && (
              <div className="mt-rmap">
                <APIProvider apiKey={GOOGLE_MAPS_API_KEY}>
                  <ScanMap
                    centerLat={scan.centerLat}
                    centerLng={scan.centerLng}
                    gridSize={scan.gridSize}
                    radiusMeters={scan.radiusMeters}
                    pins={livePins}
                    unit={scan.displayUnit}
                    interactive={false}
                    zoomable
                    framePadding={0.045}
                    pinBoost={1.3}
                  />
                </APIProvider>
              </div>
            )}
          </>
        ) : hasResults ? (
          <>
            <ScanReport
              scan={scan}
              keyword={keyword}
              leaderboard={leaderboard}
              leaderboardLoading={loading}
              onPoint={canEdit && editing ? edits.point : undefined}
              version={version}
            />
            <div className="tiny muted" style={{ marginTop: 40, paddingTop: 18, borderTop: "1px solid var(--border)" }}>
              <Figure k={`${keyword.id}:footer`} text={`Prepared by FreeSERP · every figure measured from the ${keyword.scoredPoints} searches above`} />
            </div>
          </>
        ) : null}
        {hasResults && !isDemo && (
          <ShareAuditDialog
            auditId={scan.id}
            apiPath="/api/maps-tracker/scans"
            sharePath="/share/maps-tracker"
            shareToken={scan.shareToken ?? null}
            open={shareOpen}
            onOpenChange={setShareOpen}
            onChange={(token) => setScan((s) => (s ? { ...s, shareToken: token } : s))}
          />
        )}
        <ConfirmDialog
          open={confirmReset}
          title="Reset to Google's data?"
          body="Every edit to this scan is undone: its ranks and results, the businesses' details, typed figures and the AI analysis. The report, its shared link and the client report builder go back to what the scan returned."
          confirmLabel="Reset"
          danger
          busy={resetting}
          onConfirm={() => void resetEdits()}
          onClose={() => setConfirmReset(false)}
        />
      </div>
    </div>
    </FigureProvider>
    </InlineEditProvider>
  )
}
