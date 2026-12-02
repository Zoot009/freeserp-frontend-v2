"use client"

import { useEffect, useState } from "react"
import { useTranslations } from "next-intl"
import { api } from "@/lib/api"

interface ReferralSummary {
  enabled: boolean
  link: string
  rewardCredits: number
  refereeCredits: number
  pending: number
  rewarded: number
  remainingThisYear: number
}

/** "Give 500, get 500" — the signed-in user's referral link and how it's going. */
export function ReferralCard() {
  const t = useTranslations("referral")
  const [data, setData] = useState<ReferralSummary | null>(null)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    api.get<ReferralSummary>("/api/referrals/me").then(setData).catch(() => setData(null))
  }, [])

  if (!data?.enabled) return null
  const give = data.refereeCredits.toLocaleString()
  const get = data.rewardCredits.toLocaleString()

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(data.link)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      /* clipboard blocked: the link is selectable below */
    }
  }

  return (
    <div id="refer" className="px-6 pb-16">
      <div className="rounded-2xl border bg-card p-6 shadow-sm">
        <h2 className="text-lg font-semibold">{t("title", { give, get })}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{t("body", { give, get })}</p>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <input
            readOnly
            value={data.link}
            onFocus={(e) => e.currentTarget.select()}
            aria-label={t("linkLabel")}
            className="min-w-0 flex-1 rounded-lg border bg-background px-3 py-2 font-mono text-sm"
          />
          <button type="button" onClick={copy} className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground">
            {copied ? t("copied") : t("copy")}
          </button>
        </div>
        <p className="mt-3 text-xs text-muted-foreground">
          {t("stats", { rewarded: data.rewarded, pending: data.pending, remaining: data.remainingThisYear })}
        </p>
      </div>
    </div>
  )
}
