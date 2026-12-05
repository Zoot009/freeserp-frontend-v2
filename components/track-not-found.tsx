"use client"

import { useEffect } from "react"
import { track } from "@/lib/analytics"

// page_not_found carries the missing path + referrer (track() adds both), so the
// admin can see which links send people to dead pages. app/not-found.tsx renders
// outside the locale layout, so no $pageview fires there — this is the only record.
export function TrackNotFound() {
  useEffect(() => track("page_not_found"), [])
  return null
}
