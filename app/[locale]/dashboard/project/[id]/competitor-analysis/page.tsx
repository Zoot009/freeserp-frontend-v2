"use client"

import { useState, useEffect, useRef, Suspense } from "react"
import { useParams, useRouter, useSearchParams } from "next/navigation"
import Link from "next/link"
import { useAuth } from "@/lib/auth"
import { useTutorial } from "@/lib/tutorial"
import { Icon } from "@/components/dashboard/icons"
import { Favicon } from "@/components/favicon"
import axios from "@/lib/axios"
import { useTranslations } from "next-intl"
import { CreditCost } from "@/components/dashboard/credit-cost"
import { BUY_CREDITS_HREF, CREDIT_ACTION_KEYS } from "@/lib/credits"

interface SerpCompetitor {
  position: number
  domain: string
  url: string
  title: string
  snippet: string
}

// Stable per-domain hue so the favicon-style swatch matches across renders
// and lines up visually with how the keyword-detail SERP tab colours its rows.
function domainColor(domain: string): string {
  const palette = ["#2D5BFF", "#F59E0B", "#10B981", "#EC4899", "#8B5CF6", "#06B6D4", "#F97316"]
  let h = 0
  for (let i = 0; i < domain.length; i++) h = (h * 31 + domain.charCodeAt(i)) >>> 0
  return palette[h % palette.length]
}

function hostOf(domain: string): string {
  return domain.toLowerCase().replace(/^www\./, "")
}

// Build a Google-style "host › path › to › page" breadcrumb from a URL.
// Falls back to the host + path stripped of protocol if parsing fails.
function breadcrumbFor(url: string): string {
  const stripped = url.replace(/^https?:\/\//, "")
  try {
    const u = new URL(url)
    const parts = u.pathname.split("/").filter(Boolean).slice(0, 3)
    const decoded = parts.map((p) => {
      try { return decodeURIComponent(p) } catch { return p }
    })
    const host = u.hostname.replace(/^www\./, "")
    return decoded.length > 0 ? `${host} › ${decoded.join(" › ")}` : host
  } catch {
    return stripped
  }
}

// Own-domain test reused by render + Select-Top-3 — normalise both sides
// (lowercase, strip leading www.) and accept subdomain matches so
// "blog.example.com" still reads as the user's site when their project is
// "example.com".
function isOwn(competitorDomain: string, yourDomain: string): boolean {
  if (!yourDomain) return false
  const a = competitorDomain.toLowerCase().replace(/^www\./, "")
  const b = yourDomain.toLowerCase().replace(/^www\./, "")
  return a === b || a.endsWith(`.${b}`) || a.includes(b)
}

// Turns a 429's rate-limit headers into a human wait time. express-rate-limit's
// draft-7 mode sends a combined `RateLimit: limit=10, remaining=0, reset=3542`
// (seconds until the window clears); older drafts send `Retry-After`. Both are
// only readable cross-origin because the API's CORS config exposes them.
// Returns null when neither is present, so callers can fall back to vaguer copy.
function retryAfterPhrase(headers: Record<string, unknown>): string | null {
  const combined = String(headers["ratelimit"] ?? "")
  const fromCombined = combined.match(/reset\s*=\s*(\d+)/i)?.[1]
  const seconds = Number.parseInt(fromCombined ?? String(headers["retry-after"] ?? ""), 10)
  if (!Number.isFinite(seconds) || seconds <= 0) return null
  if (seconds < 90) return "less than a minute"
  const minutes = Math.ceil(seconds / 60)
  if (minutes < 60) return `about ${minutes} minutes`
  const hours = Math.ceil(minutes / 60)
  return hours === 1 ? "about an hour" : `about ${hours} hours`
}

function CompetitorAnalysisContent() {
  const params = useParams()
  const router = useRouter()
  const searchParams = useSearchParams()
  const { user, loading: authLoading } = useAuth()
  const tc = useTranslations("credits")
  const { advanceFromStep } = useTutorial()

  // Project id comes from the path (/dashboard/project/[id]/competitor-analysis).
  // Keyword + keywordId still travel in the query string because they vary
  // per-call. Domain is fetched from the keyword-detail response below so the
  // URL only carries identifiers, not redundant data.
  const projectId = (params?.id as string) || ""
  const keyword = searchParams.get("keyword") || ""
  const keywordId = searchParams.get("keywordId") || ""
  const [domain, setDomain] = useState("")

  const [isAnalyzing, setIsAnalyzing] = useState(false)
  // Synchronous double-submit guard: the button's `disabled` only updates on the
  // next render, so a fast second click could slip a second POST through before
  // React repaints. This ref blocks that immediately (the backend rate-limits
  // repeat analyses, so a double-fire just errors).
  const submittingRef = useRef(false)
  const [error, setError] = useState("")
  // Set once the server reports the daily analysis quota is spent (402). Keeps
  // the button off for the rest of the session, since no retry can succeed until
  // the UTC day rolls over.
  const [quotaBlocked, setQuotaBlocked] = useState(false)
  // Out of CREDITS is the other 402, and the opposite case: a top-up lifts it
  // at once, so the button stays live and the error offers one.
  const [shortOfCredits, setShortOfCredits] = useState(false)
  const [serpCompetitors, setSerpCompetitors] = useState<SerpCompetitor[]>([])
  const [loadingSerpData, setLoadingSerpData] = useState(false)
  // Selection is keyed by each result's full ranking-page URL (c.url), not its
  // bare domain — the URL is what gets crawled, so picking "whatsmyserp.com ›
  // serp-check" must analyze /serp-check, not the home page.
  const [selectedSerpUrls, setSelectedSerpUrls] = useState<Set<string>>(new Set())

  useEffect(() => {
    if (!authLoading && !user) router.push("/login")
  }, [user, authLoading, router])

  // Fetch SERP competitors if keywordId is provided.
  useEffect(() => {
    const fetchSerpData = async () => {
      if (authLoading || !user || !keywordId || !projectId) return

      setLoadingSerpData(true)
      try {
        const apiUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001"
        const response = await axios.get(`${apiUrl}/api/projects/${projectId}/keywords/${keywordId}/detail`, {
          withCredentials: true,
        })

        if (response.status >= 200 && response.status < 300) {
          const data = response.data
          // The detail endpoint includes the keyword's project so we can hydrate
          // the domain without an extra round-trip / query param.
          if (data.project?.domain) setDomain(data.project.domain)
          if (data.latestCheck?.competitors) setSerpCompetitors(data.latestCheck.competitors)
        }
      } catch (err) {
        console.error("Failed to fetch SERP data:", err)
      } finally {
        setLoadingSerpData(false)
      }
    }

    fetchSerpData()
  }, [keywordId, projectId, user, authLoading])

  const toggleSerpUrl = (u: string) => {
    const newSelected = new Set(selectedSerpUrls)
    if (newSelected.has(u)) {
      newSelected.delete(u)
    } else {
      // Cap at 3 competitors. The CTA also disables until exactly 3 are
      // selected, but we still surface the cap inline if the user keeps
      // clicking past it.
      if (newSelected.size >= 3) {
        setError("You can only select up to 3 competitors.")
        return
      }
      newSelected.add(u)
    }
    setSelectedSerpUrls(newSelected)
    setError("")
  }

  const handleSelectAll = () => {
    // Acts as a Clear when already at the cap; otherwise picks the first
    // three non-self competitors.
    if (selectedSerpUrls.size >= 3) {
      setSelectedSerpUrls(new Set())
    } else {
      const competitorsOnly = serpCompetitors.filter((c) => !isOwn(c.domain, domain))
      setSelectedSerpUrls(new Set(competitorsOnly.slice(0, 3).map((c) => c.url)))
    }
    setError("")
  }

  const handleAnalyze = async () => {
    setError("")
    const selectedCompetitors = Array.from(selectedSerpUrls)
    if (selectedCompetitors.length !== 3) {
      setError("Please select exactly 3 competitors from the SERP results.")
      return
    }
    // Block a second run the instant the first starts — before the button's
    // disabled state has a chance to render.
    if (submittingRef.current) return
    submittingRef.current = true

    setIsAnalyzing(true)
    setShortOfCredits(false)
    try {
      const apiUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001"

      const response = await axios.post(`${apiUrl}/api/competitor-analysis`, {
        yourDomain: domain,
        keyword,
        // Full ranking-page URLs (not bare domains) so the worker crawls the
        // exact page that ranks, e.g. /serp-check rather than the home page.
        competitorUrls: selectedCompetitors,
        projectId,
        keywordId,
      }, {
        withCredentials: true,
      })

      if (response.status < 200 || response.status >= 300) {
        const body = response.data ?? {}
        // Backend errors come as { error: { code, message } }; tolerate a bare
        // string too.
        const raw = body.error?.message ?? body.error
        const serverMsg = typeof raw === "string" && raw ? raw : ""

        if (response.status === 402) {
          // The daily analysis quota is spent. Retrying cannot succeed until the
          // UTC day rolls over, so latch the button off instead of re-arming it.
          // Re-arming is what caused the 429s: users disbelieved the cap, retried,
          // and each rejected attempt still spent an hourly rate-limit token until
          // the honest 402 became a 429 claiming analyses had been "started".
          if (body.error?.code === "insufficient_credits") setShortOfCredits(true)
          else setQuotaBlocked(true)
          setError(serverMsg || "You've used all your AI analyses for today. Try again tomorrow.")
        } else if (response.status === 429) {
          // Genuinely started too many. Quote the real window from the server
          // rather than implying a short wait — this limiter's window is an hour.
          const wait = retryAfterPhrase(response.headers ?? {})
          setError(
            wait
              ? `You've started several analyses recently. Please try again in ${wait}.`
              : "You've started several analyses recently. Please wait before starting another.",
          )
        } else {
          setError(serverMsg || "Failed to start competitor analysis")
        }

        setIsAnalyzing(false)
        submittingRef.current = false
        return
      }

      const { analysis } = response.data
      const analysisId = analysis?.id ?? analysis?.analysisId

      // Tutorial step 6 → 7 (done)
      advanceFromStep(6)

      // Navigating away — deliberately leave submittingRef true so a stray
      // click during the route transition can't re-fire.
      router.push(`/dashboard/project/${projectId}/competitor-analysis/results?analysisId=${analysisId}&keyword=${encodeURIComponent(keyword)}`)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to start analysis")
      setIsAnalyzing(false)
      submittingRef.current = false // real failure → allow another attempt
    }
  }

  if (authLoading) {
    return (
      <div className="page" style={{ color: "var(--text-mute)", fontSize: 13, padding: 60, textAlign: "center" }}>
        Loading…
      </div>
    )
  }

  if (!user) return null

  const ownDomainPresent = serpCompetitors.some((c) => isOwn(c.domain, domain))

  return (
    <div className="page">
      {/* Header */}
      <div className="page-h" style={{ alignItems: "flex-start" }}>
        <div style={{ minWidth: 0 }}>
          <Link href={`/dashboard/project/${projectId}/keywords`} className="kd-back" style={{ display: "flex", width: "fit-content", marginBottom: 10 }}>
            ← Back to keywords
          </Link>
          <h1>Select competitors</h1>
          <div className="sub">
            Pick 3 SERP results for{" "}
            <span className="b" style={{ color: "var(--text)" }}>“{keyword}”</span>{" "}
            to compare against{" "}
            <span className="b mono" style={{ color: "var(--text)" }}>{domain || "your site"}</span>.
            {ownDomainPresent && " Your own site will be included automatically."}
          </div>
        </div>
        <div className="row" style={{ flexWrap: "wrap", justifyContent: "flex-end" }}>
          <button
            type="button"
            className="btn"
            onClick={() => router.push(`/dashboard/project/${projectId}/keywords`)}
            disabled={isAnalyzing}
          >
            Cancel
          </button>
          <button
            type="button"
            data-tutorial="analyze-btn"
            onClick={handleAnalyze}
            disabled={isAnalyzing || quotaBlocked || selectedSerpUrls.size !== 3 || serpCompetitors.length === 0}
            className="btn primary"
          >
            {isAnalyzing ? (
              "Analyzing…"
            ) : quotaBlocked ? (
              "Daily limit reached"
            ) : (
              <>
                <Icon.zap />
                {selectedSerpUrls.size > 0
                  ? `Analyze ${selectedSerpUrls.size} competitor${selectedSerpUrls.size === 1 ? "" : "s"}`
                  : "Analyze competitors"}
              </>
            )}
          </button>
          {/* The price, beside the button that spends it. */}
          <CreditCost action={CREDIT_ACTION_KEYS.competitorAnalysis} className="mt-2 w-full justify-end" />
          {/* Why the button is greyed out, said beside it rather than left to guesswork. */}
          {!isAnalyzing && !quotaBlocked && selectedSerpUrls.size !== 3 && (
            <p className="tiny muted" style={{ marginTop: 6, textAlign: "right" }} aria-live="polite">
              {serpCompetitors.length === 0
                ? "Find competitors from the search results first, then pick 3 to compare."
                : `Pick exactly 3 competitors to compare — ${selectedSerpUrls.size} of 3 selected.`}
            </p>
          )}
        </div>
      </div>

      {/* Context card — your site / target keyword */}
      <div className="card tight" style={{ marginBottom: 14 }}>
        <div className="grid g-2" style={{ gap: 14 }}>
          <div>
            <div className="tiny muted" style={{ textTransform: "uppercase", letterSpacing: "0.06em", fontSize: 10 }}>
              Your site
            </div>
            <div className="b mono" style={{ fontSize: 14, marginTop: 4 }}>{domain || "—"}</div>
          </div>
          <div>
            <div className="tiny muted" style={{ textTransform: "uppercase", letterSpacing: "0.06em", fontSize: 10 }}>
              Target keyword
            </div>
            <div className="b" style={{ fontSize: 14, marginTop: 4 }}>{keyword || "—"}</div>
          </div>
        </div>
      </div>

      {/* SERP results card */}
      <div data-tutorial="competitor-list" className="card" style={{ padding: 0, overflow: "hidden" }}>
        <div
          className="card-h"
          style={{ padding: "16px 18px", marginBottom: 0, borderBottom: "1px solid var(--border)" }}
        >
          <div>
            <div className="t">SERP results</div>
            <div className="tiny muted" style={{ marginTop: 2 }}>
              {serpCompetitors.length > 0
                ? `Pick 3 to compare against your site · ${serpCompetitors.length} ranking page${serpCompetitors.length === 1 ? "" : "s"} found`
                : "Pick 3 to compare against your site"}
            </div>
          </div>
          {serpCompetitors.length > 0 && (
            <button type="button" className="btn sm" onClick={handleSelectAll}>
              {selectedSerpUrls.size >= 3 ? "Clear selection" : "Select top 3"}
            </button>
          )}
        </div>

        {loadingSerpData ? (
          <div style={{ padding: 60, textAlign: "center", color: "var(--text-mute)", fontSize: 13 }}>
            Loading SERP results…
          </div>
        ) : serpCompetitors.length === 0 ? (
          <div style={{ padding: 60, textAlign: "center", color: "var(--text-mute)", fontSize: 13 }}>
            <div className="b" style={{ fontSize: 14, color: "var(--text)" }}>No SERP data available</div>
            <div className="tiny muted" style={{ marginTop: 6, maxWidth: 360, marginLeft: "auto", marginRight: "auto" }}>
              Run a rank check for this keyword from the project page to populate the
              SERP results, then come back here to pick competitors.
            </div>
          </div>
        ) : (
          <div className="cmp-list">
            {serpCompetitors.map((c) => {
              const isOwnSite = isOwn(c.domain, domain)
              const isSelected = selectedSerpUrls.has(c.url)
              const breadcrumb = breadcrumbFor(c.url)
              const swatch = isOwnSite ? "var(--brand)" : domainColor(c.domain)
              return (
                <div
                  key={c.url + c.position}
                  className={"cmp-card" + (isSelected ? " selected" : "") + (isOwnSite ? " mine" : "")}
                  onClick={() => !isOwnSite && toggleSerpUrl(c.url)}
                  role="button"
                  tabIndex={isOwnSite ? -1 : 0}
                  aria-disabled={isOwnSite}
                  aria-pressed={isSelected}
                  aria-label={`Select ${c.domain}`}
                  onKeyDown={(e) => {
                    if (isOwnSite) return
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault()
                      toggleSerpUrl(c.url)
                    }
                  }}
                >
                  <span className={"cmp-check" + (isSelected ? " on" : "")} aria-hidden>
                    {isSelected && <Icon.check size={13} />}
                  </span>
                  <div className="body" style={{ flex: 1, minWidth: 0 }}>
                    <div className="url-line" style={{ display: "flex", alignItems: "center", gap: 10, fontFamily: "var(--font-sans)" }}>
                      <Favicon domain={c.domain} fallbackColor={swatch} />
                      <div style={{ minWidth: 0, lineHeight: 1.25 }}>
                        <div
                          style={{
                            fontSize: 13,
                            color: "var(--text)",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {hostOf(c.domain)}
                        </div>
                        <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
                          <span
                            style={{
                              fontSize: 12,
                              color: "var(--text-mute)",
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                              whiteSpace: "nowrap",
                            }}
                          >
                            {breadcrumb}
                          </span>
                          {/* The only clickable redirect — keeps the (large) row safe to click for selection. */}
                          <a
                            href={c.url}
                            target="_blank"
                            rel="noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="cmp-open"
                            title="Open page in a new tab"
                            aria-label={`Open ${hostOf(c.domain)} in a new tab`}
                            style={{ display: "inline-flex", flexShrink: 0, color: "var(--text-mute)" }}
                          >
                            <Icon.external size={12} />
                          </a>
                        </div>
                      </div>
                      {isOwnSite && (
                        <span className="chip brand" style={{ marginLeft: 4, fontSize: 10 }} title="Your site">
                          Your site
                        </span>
                      )}
                    </div>
                    {/* Title is plain text (not a link) so clicking it just selects the
                        competitor — only the icon above redirects. */}
                    <div
                      className="title"
                      style={{
                        color: "var(--brand)",
                        fontSize: 16,
                        lineHeight: 1.3,
                        marginBottom: 4,
                      }}
                    >
                      {c.title || c.url}
                    </div>
                    {c.snippet && <div className="desc">{c.snippet}</div>}
                  </div>
                  {/* Ranking position, right-aligned like a Google result rank. */}
                  <span className={"cmp-rank" + (c.position <= 3 ? " top" : "")} title={`Ranks #${c.position}`}>
                    #{c.position}
                  </span>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* Selection-count hint — shows when partial selection but not yet at 3 */}
      {serpCompetitors.length > 0 && selectedSerpUrls.size > 0 && selectedSerpUrls.size !== 3 && (
        <div
          className="card tight"
          style={{
            marginTop: 14,
            borderColor: "var(--warn)",
            background: "var(--warn-soft)",
            color: "var(--warn)",
            fontSize: 12,
            display: "flex",
            alignItems: "center",
            gap: 10,
          }}
        >
          <span style={{ width: 8, height: 8, borderRadius: "50%", background: "var(--warn)" }} />
          {selectedSerpUrls.size < 3
            ? `Select ${3 - selectedSerpUrls.size} more to continue — exactly 3 required.`
            : `Deselect ${selectedSerpUrls.size - 3} to continue — exactly 3 required.`}
        </div>
      )}

      {error && (
        <div
          className="card tight"
          style={{
            marginTop: 14,
            borderColor: "var(--neg)",
            background: "var(--neg-soft)",
            color: "var(--neg)",
            fontSize: 12,
          }}
        >
          {error}
          {shortOfCredits && (
            <>
              {" "}
              <Link href={BUY_CREDITS_HREF} style={{ color: "inherit", textDecoration: "underline" }}>
                {tc("buyCredits")}
              </Link>
            </>
          )}
        </div>
      )}
    </div>
  )
}

export default function CompetitorAnalysisPage() {
  return (
    <Suspense
      fallback={
        <div className="page" style={{ color: "var(--text-mute)", fontSize: 13, padding: 60, textAlign: "center" }}>
          Loading…
        </div>
      }
    >
      <CompetitorAnalysisContent />
    </Suspense>
  )
}
