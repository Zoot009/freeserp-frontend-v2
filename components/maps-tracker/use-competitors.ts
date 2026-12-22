"use client"

import { useEffect, useRef, useState } from "react"
import { api } from "@/lib/api"
import type { CompetitorLeaderboard } from "./types"

/**
 * The competitor leaderboard for one keyword.
 *
 * Its own endpoint rather than part of the scan payload, so a slow leaderboard
 * never holds up the map or the headline number. Cached per keyword because
 * flipping between tabs shouldn't re-ask, and non-fatal on failure: the rest
 * of the results are still worth reading without it.
 */
export function useCompetitors(scanId: string | null, keywordId: string | null, enabled: boolean, version = 0) {
  // Kept with the keyword it answers, so switching keyword can never show the
  // last keyword's list for a render. `version` moves on after each of the
  // team's edits: the list is asked for again, the one before it staying on
  // screen until the answer is in.
  const [result, setResult] = useState<{ base: string; key: string; data: CompetitorLeaderboard } | null>(null)
  const [failedKey, setFailedKey] = useState<string | null>(null)
  const cache = useRef(new Map<string, CompetitorLeaderboard>())
  const base = enabled && scanId && keywordId ? `${scanId}:${keywordId}` : null
  const key = base && `${base}:${version}`

  useEffect(() => {
    if (!key || !base) return
    const hit = cache.current.get(key)
    if (hit) {
      setResult({ base, key, data: hit })
      return
    }
    let cancelled = false
    api
      .get<CompetitorLeaderboard>(`/api/maps-tracker/scans/${scanId}/keywords/${keywordId}/competitors`)
      .then((data) => {
        cache.current.set(key, data)
        if (!cancelled) setResult({ base, key, data })
      })
      .catch(() => {
        // Non-fatal — the results still render without the leaderboard.
        if (!cancelled) setFailedKey(key)
      })
    return () => {
      cancelled = true
    }
  }, [key, base, scanId, keywordId])

  const leaderboard = base && result?.base === base ? result.data : null
  // Derived rather than a flag set inside the effect: on the render the results
  // first arrived in, that flag was still false, and the list read "no
  // leaderboard, not loading" as a failure — a flash of "Couldn't load".
  const loading = key != null && leaderboard == null && failedKey !== key
  return { leaderboard, loading }
}
