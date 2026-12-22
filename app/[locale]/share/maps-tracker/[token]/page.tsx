"use client"

/**
 * A shared Google Maps Tracker scan, for anyone with the link: no account needed.
 *
 * Reads /api/maps-tracker/scans/shared/<token>, which only resolves finished
 * scans their owner shared and leaves out the owner's account. The competitor
 * list and a pin's results come from the same token (scanPath "shared/<token>"),
 * so the report reads exactly as the owner's does, minus the owner's controls.
 */
import { useEffect, useState } from "react"
import Image from "next/image"
import Link from "next/link"
import { useParams } from "next/navigation"
import { api, ApiError } from "@/lib/api"
import { ScanReport } from "@/components/maps-tracker/scan-report"
import { KeywordChips } from "@/components/maps-tracker/keyword-chips"
import { useCompetitors } from "@/components/maps-tracker/use-competitors"
import type { Scan } from "@/components/maps-tracker/types"
import { Figure, FigureProvider } from "@/components/gbp-audit/inline-edit"

export default function SharedMapsTrackerPage() {
  const token = String(useParams().token ?? "")
  const scanPath = `shared/${encodeURIComponent(token)}`
  const [scan, setScan] = useState<Scan | null>(null)
  const [error, setError] = useState<"gone" | "unavailable" | null>(null)
  const [keywordId, setKeywordId] = useState<string | null>(null)

  useEffect(() => {
    if (!token) return
    let cancelled = false
    api
      .get<{ scan: Scan }>(`/api/maps-tracker/scans/${scanPath}`)
      .then(({ scan }) => !cancelled && setScan(scan))
      .catch((err) => !cancelled && setError(err instanceof ApiError && (err.status === 404 || err.status === 400) ? "gone" : "unavailable"))
    return () => {
      cancelled = true
    }
  }, [token, scanPath])

  const keyword = scan?.keywords.find((k) => k.id === keywordId) ?? scan?.keywords[0] ?? null
  const { leaderboard, loading } = useCompetitors(scanPath, keyword?.id ?? null, !!keyword)

  const message = (text: string) => (
    <div className="fs-app">
      <div className="mt-page mt-report">
        <div className="mt-sheet" style={{ textAlign: "center" }}>
          <div className="tiny muted" style={{ padding: "40px 0 16px" }}>{text}</div>
        </div>
      </div>
    </div>
  )
  if (error === "gone") return message("This shared report is no longer available. Its owner may have stopped sharing it.")
  if (error === "unavailable") return message("This report can't be loaded right now. Please try again in a moment.")
  if (!scan) return message("Loading report…")
  if (!keyword) return message("This scan has no keywords to report on.")

  return (
    // The figures as the team typed them, where they did.
    <FigureProvider value={scan.reportEdits?.text ?? null}>
    <div className="fs-app">
      <div className="mt-page mt-report">
        <div className="mt-sheet">
          <div className="row" style={{ justifyContent: "space-between", marginBottom: 40 }}>
            <div className="row" style={{ gap: 9 }}>
              <Image src="/logo.png" alt="FreeSERP" width={32} height={32} className="mt-mark" priority />
              <span style={{ fontSize: 16, fontWeight: 600, letterSpacing: "-0.01em" }}>FreeSERP</span>
            </div>
            <div className="tiny muted tabular">
              <Figure k="date" text={new Date(scan.createdAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }).toUpperCase()} />
            </div>
          </div>

          {scan.keywords.length > 1 && (
            <div className="mt-rbar-kws">
              <KeywordChips keywords={scan.keywords} activeId={keyword.id} onChange={setKeywordId} />
            </div>
          )}

          <ScanReport scan={scan} keyword={keyword} leaderboard={leaderboard} leaderboardLoading={loading} scanPath={scanPath} />

          <div className="tiny muted" style={{ marginTop: 40, paddingTop: 18, borderTop: "1px solid var(--border)" }}>
            <Figure k={`${keyword.id}:footer`} text={`Prepared by FreeSERP · every figure measured from the ${keyword.scoredPoints} searches above`} />
          </div>

          <div className="row print:hidden" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: 12, marginTop: 24 }}>
            <span className="tiny">
              <b>Want this map for your own business?</b> <span className="muted">Track your Google Maps rankings on FreeSERP.</span>
            </span>
            <Link href="/signup" className="btn primary sm">Create a free account</Link>
          </div>
        </div>
      </div>
    </div>
    </FigureProvider>
  )
}
