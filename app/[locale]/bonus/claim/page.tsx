"use client"

import { Suspense, useEffect, useRef, useState } from "react"
import { useSearchParams } from "next/navigation"
import { useTranslations } from "next-intl"
import { Link, useRouter } from "@/i18n/navigation"
import { api, ApiError } from "@/lib/api"
import { useAuth } from "@/lib/auth"

/**
 * Bonus-credit claim link (from an email). Works signed out: the signed token
 * in `t` names the account, so the credits are added either way. Then it goes
 * on to the screen the email was about — through /login when signed out.
 * The API's GET fallback lands here with ?error= when a claim fails.
 */

interface Claim {
  credits: number
  expiresAt: string | null
  next: string
  alreadyClaimed: boolean
}

type ErrorKey = "invalid" | "expired" | "refusedTopup" | "refusedUpgrade" | "refusedLater" | "refused" | "error"

const DAY = 86_400_000
const LATER = new Set(["cooldown", "daily_cap", "disabled"])

function errorKey(code: string | null, reason: string | null): ErrorKey {
  if (code === "bonus_token_invalid") return "invalid"
  if (code === "bonus_token_expired") return "expired"
  if (code === "bonus_refused") {
    if (reason === "suggest_topup") return "refusedTopup"
    if (reason === "suggest_upgrade") return "refusedUpgrade"
    if (reason && LATER.has(reason)) return "refusedLater"
    return "refused"
  }
  return "error"
}

function ClaimInner() {
  const t = useTranslations("bonusClaim")
  const params = useSearchParams()
  const router = useRouter()
  const { user, loading } = useAuth()
  const token = params.get("t") ?? ""
  const [claim, setClaim] = useState<Claim | null>(null)
  const [error, setError] = useState<ErrorKey | null>(
    params.get("error") ? errorKey(params.get("error"), params.get("reason")) : token ? null : "invalid",
  )
  const sent = useRef(false)

  useEffect(() => {
    if (!token || error || sent.current) return
    sent.current = true // the claim is idempotent, but one request is enough
    api
      .post<Claim>("/api/bonus/claim", { t: token }, { skipAuth: true, skipAuthRedirect: true })
      .then(setClaim)
      .catch((e: unknown) => {
        const reason = e instanceof ApiError ? (e.details as { reason?: string } | undefined)?.reason ?? null : null
        setError(errorKey(e instanceof ApiError ? e.code : null, reason))
      })
  }, [token, error])

  const target = claim ? (user ? claim.next : `/login?next=${encodeURIComponent(claim.next)}`) : null

  // Let the message be read, then go on once the session check has settled.
  useEffect(() => {
    if (!target || loading) return
    const timer = setTimeout(() => router.replace(target), 2500)
    return () => clearTimeout(timer)
  }, [target, loading, router])

  const days = claim?.expiresAt ? Math.max(1, Math.round((new Date(claim.expiresAt).getTime() - Date.now()) / DAY)) : null

  return (
    <main className="min-h-screen flex items-center justify-center bg-slate-50 px-4 py-12">
      <div className="w-full max-w-md rounded-2xl bg-white p-8 shadow-sm ring-1 ring-slate-200">
        <h1 className="text-xl font-semibold text-slate-900">{t("title")}</h1>

        {!claim && !error && <p className="mt-4 text-slate-600">{t("claiming")}</p>}

        {claim && (
          <>
            <p className="mt-4 text-slate-900 font-medium">
              {days ? t("added", { credits: claim.credits, days }) : t("addedNoExpiry", { credits: claim.credits })}
            </p>
            <p className="mt-2 text-sm text-slate-500">{t("redirecting")}</p>
            {target && (
              <Link
                href={target}
                className="mt-6 block w-full rounded-lg bg-blue-600 px-4 py-2.5 text-center font-medium text-white transition hover:bg-blue-700"
              >
                {t("continue")}
              </Link>
            )}
          </>
        )}

        {error && (
          <>
            <p className="mt-4 text-slate-600">{t(error)}</p>
            <Link href="/dashboard" className="mt-8 block text-sm text-blue-600 hover:underline">
              {t("toDashboard")}
            </Link>
          </>
        )}
      </div>
    </main>
  )
}

export default function BonusClaimPage() {
  // useSearchParams needs a Suspense boundary.
  return (
    <Suspense fallback={null}>
      <ClaimInner />
    </Suspense>
  )
}
