"use client"

import { Suspense, useEffect, useState } from "react"
import { useSearchParams } from "next/navigation"
import { useTranslations } from "next-intl"
import { Link } from "@/i18n/navigation"
import { CANCEL_REASONS, type CancelReason } from "@/components/dashboard/cancel-plan-dialog"

/**
 * Answer page for the "why did you cancel?" email (backend billing/cancellationFeedback).
 *
 * Outside /dashboard: the person may be signed out, or on free by now. Authorised
 * by the HMAC in `t`, bound to the ask id `a`; both are passed back untouched.
 *
 * The reason they clicked in the email (`r`) is only PRE-SELECTED. Nothing is
 * saved until they press Send — mail scanners open every link in a message, and
 * saving on page load would record their visit as the customer's answer.
 */

type Status = "loading" | "ready" | "done" | "invalid" | "error"

function CancelFeedbackInner() {
  const t = useTranslations("cancelFeedback")
  const tb = useTranslations("dashBilling")
  const params = useSearchParams()
  const a = params.get("a") ?? ""
  const token = params.get("t") ?? ""
  const fromEmail = params.get("r") as CancelReason | null

  const [status, setStatus] = useState<Status>("loading")
  const [reason, setReason] = useState<CancelReason | null>(
    fromEmail && (CANCEL_REASONS as readonly string[]).includes(fromEmail) ? fromEmail : null,
  )
  const [details, setDetails] = useState("")
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!a || !token) {
      setStatus("invalid")
      return
    }
    fetch(`/api/public/cancel-feedback?a=${encodeURIComponent(a)}&t=${encodeURIComponent(token)}`, { headers: { Accept: "application/json" } })
      .then((r) => setStatus(r.ok ? "ready" : r.status === 404 ? "invalid" : "error"))
      .catch(() => setStatus("error"))
  }, [a, token])

  const send = async () => {
    if (!reason) return
    setBusy(true)
    try {
      const r = await fetch("/api/public/cancel-feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ a, t: token, reason, details: details.trim() || undefined }),
      })
      setStatus(r.ok ? "done" : r.status === 404 ? "invalid" : "error")
    } catch {
      setStatus("error")
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="min-h-screen flex items-center justify-center bg-slate-50 px-4 py-12">
      <div className="w-full max-w-md rounded-2xl bg-white p-8 shadow-sm ring-1 ring-slate-200">
        <h1 className="text-xl font-semibold text-slate-900">{t("title")}</h1>

        {status === "loading" && <p className="mt-4 text-slate-600">{t("loading")}</p>}
        {status === "invalid" && <p className="mt-4 text-slate-600">{t("invalid")}</p>}
        {status === "error" && <p className="mt-4 text-slate-600">{t("error")}</p>}

        {status === "ready" && (
          <>
            <p className="mt-2 text-sm text-slate-600">{t("body")}</p>
            <fieldset className="mt-5 space-y-2">
              <legend className="sr-only">{t("title")}</legend>
              {CANCEL_REASONS.map((r) => (
                <label
                  key={r}
                  className={
                    "flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2.5 text-sm transition " +
                    (reason === r ? "border-blue-600 bg-blue-50 text-slate-900" : "border-slate-200 text-slate-700 hover:bg-slate-50")
                  }
                >
                  <input type="radio" name="reason" value={r} checked={reason === r} onChange={() => setReason(r)} className="accent-blue-600" />
                  {tb(`cancelReason.${r}`)}
                </label>
              ))}
            </fieldset>
            <textarea
              value={details}
              onChange={(e) => setDetails(e.target.value)}
              maxLength={2000}
              rows={3}
              placeholder={tb("cancelDetailsPlaceholder")}
              className="mt-4 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-blue-600"
            />
            <button
              type="button"
              disabled={busy || !reason}
              onClick={send}
              className="mt-4 w-full rounded-lg bg-blue-600 px-4 py-2.5 font-medium text-white transition hover:bg-blue-700 disabled:opacity-60"
            >
              {busy ? t("sending") : t("send")}
            </button>
          </>
        )}

        {status === "done" && <p className="mt-4 text-slate-600">{t("thanks")}</p>}

        <Link href="/" className="mt-8 block text-sm text-blue-600 hover:underline">
          {t("backHome")}
        </Link>
      </div>
    </main>
  )
}

export default function CancelFeedbackPage() {
  // useSearchParams needs a Suspense boundary (see the unsubscribe page).
  return (
    <Suspense fallback={null}>
      <CancelFeedbackInner />
    </Suspense>
  )
}
