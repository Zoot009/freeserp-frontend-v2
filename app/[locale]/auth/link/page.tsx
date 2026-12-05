"use client"

// Signed sign-in link from an email (backend auth/loginLink): single-use and
// short-lived. Redeemed by a POST from here, so a mail scanner that only
// fetches the page doesn't use it up. A link that is used or expired still
// knows its screen, so it goes through the normal login and on to it.

import { Suspense, useEffect, useRef } from "react"
import { useSearchParams } from "next/navigation"
import { useRouter } from "@/i18n/navigation"
import { useAuth } from "@/lib/auth"
import { ApiError } from "@/lib/api"

const wrap: React.CSSProperties = { minHeight: "60vh", display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }

function LinkInner() {
  const params = useSearchParams()
  const router = useRouter()
  const { loginWithLink } = useAuth()
  // StrictMode runs effects twice in dev; the link works once.
  const ran = useRef(false)

  useEffect(() => {
    if (ran.current) return
    ran.current = true
    const token = params.get("t")
    if (!token) {
      router.replace("/login")
      return
    }
    loginWithLink(token)
      .then(({ next }) => router.replace(next))
      .catch((e: unknown) => {
        const next = e instanceof ApiError ? (e.details as { next?: string } | undefined)?.next : undefined
        router.replace(next ? `/login?next=${encodeURIComponent(next)}` : "/login")
      })
  }, [params, router, loginWithLink])

  return (
    <div style={wrap}>
      <p style={{ color: "var(--text-mute, #8a93a4)" }}>Signing you in…</p>
    </div>
  )
}

export default function SignInLinkPage() {
  return (
    <Suspense fallback={<div style={wrap}><p>Signing you in…</p></div>}>
      <LinkInner />
    </Suspense>
  )
}
