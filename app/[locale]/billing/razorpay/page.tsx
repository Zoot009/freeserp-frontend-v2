"use client"

import { useEffect, useState } from "react"
import { useTranslations } from "next-intl"
import { useRouter } from "@/i18n/navigation"
import { Loader2 } from "lucide-react"
import { api } from "@/lib/api"

// Indian checkout: the API creates a Razorpay subscription and sends the browser
// here (?sub=sub_...). This page opens Razorpay Checkout on our own domain, so the
// customer never sees the API's address. On success the API is asked to apply the
// subscription now (it re-reads it from Razorpay; the webhook is the backstop).

type RazorpayCheckout = { open: () => void }
declare global {
  interface Window {
    Razorpay?: new (options: object) => RazorpayCheckout
  }
}

function loadCheckoutScript(): Promise<void> {
  if (window.Razorpay) return Promise.resolve()
  return new Promise((resolve, reject) => {
    const s = document.createElement("script")
    s.src = "https://checkout.razorpay.com/v1/checkout.js"
    s.onload = () => resolve()
    s.onerror = () => reject(new Error("razorpay script failed to load"))
    document.body.appendChild(s)
  })
}

export default function RazorpayCheckoutPage() {
  const t = useTranslations("billingResult")
  const router = useRouter()
  const [reopen, setReopen] = useState<(() => void) | null>(null)

  useEffect(() => {
    const sub = new URLSearchParams(window.location.search).get("sub") ?? ""
    if (!/^sub_[A-Za-z0-9]+$/.test(sub)) {
      router.replace("/billing/cancel")
      return
    }
    // Strict mode runs this twice in dev; only the surviving run may open checkout.
    let cancelled = false
    Promise.all([api.get<{ razorpayKeyId?: string | null }>("/api/billing/config"), loadCheckoutScript()])
      .then(([config]) => {
        if (cancelled) return
        if (!config?.razorpayKeyId || !window.Razorpay) throw new Error("razorpay unavailable")
        const open = () =>
          new window.Razorpay!({
            key: config.razorpayKeyId,
            subscription_id: sub,
            name: "FreeSERP",
            handler: async () => {
              await api.post(`/api/billing/razorpay/confirm/${sub}`).catch(() => undefined)
              router.replace("/billing/success")
            },
            modal: { ondismiss: () => router.replace("/billing/cancel") },
          }).open()
        setReopen(() => open)
        open()
      })
      .catch(() => {
        if (!cancelled) router.replace("/billing/cancel")
      })
    return () => {
      cancelled = true
    }
  }, [router])

  return (
    <main
      className="fs-app pricing-glow"
      style={{ minHeight: "100vh", background: "var(--bg-sub)", display: "grid", placeItems: "center", padding: 24 }}
    >
      <div
        className="card pop-in"
        style={{ width: "100%", maxWidth: 440, padding: 36, textAlign: "center", boxShadow: "var(--shadow-lg)" }}
      >
        <Loader2 size={28} strokeWidth={1.75} className="animate-spin" style={{ margin: "0 auto 16px", color: "var(--brand)" }} />
        <p className="muted" style={{ fontSize: 14, lineHeight: 1.5 }}>
          {t("openingPayment")}
        </p>
        {reopen && (
          <button type="button" className="btn primary" style={{ marginTop: 20 }} onClick={reopen}>
            {t("continueToPayment")}
          </button>
        )}
      </div>
    </main>
  )
}
