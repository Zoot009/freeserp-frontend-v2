"use client"

/**
 * The five headline figures across the top of the dashboard.
 *
 * Plain cards rather than one bordered widget: each number stands on its own,
 * and grouping them inside a panel added a frame around a frame. A zero prints
 * greyed, so on a new project the eye goes to the figures that actually carry a
 * measurement.
 *
 * Only metrics that are genuinely OUT OF something get a filled bar. Authority
 * is a score out of 100 and the tracked-keyword bar is the share of them that
 * rank; backlinks, organic keywords and traffic have no ceiling, so their track
 * stays empty rather than inventing a proportion to fill it with.
 */

// Stat and scoreBand now live in components/dashboard/stat-card, so the project
// page presents a figure identically instead of carrying its own copy that
// drifts the moment either is touched.
import { useTranslations } from "next-intl"
import { BarChart3, Link2, ShieldCheck, Sprout, Users } from "lucide-react"
import { StatCard as Stat, scoreBand } from "@/components/dashboard/stat-card"
import { StatStripSkeleton } from "@/components/dashboard/shell-skeleton"

const nf = (n: number) => n.toLocaleString()

export type StatStripProps = {
  loading: boolean
  da: number | null
  backlinks: number | null
  tracked: number
  organicKeywords: number
  estTraffic: number
}

export function StatStrip(p: StatStripProps) {
  const t = useTranslations("dashOverview.stat")
  const band = scoreBand(p.da)
  const rankedPct = p.tracked ? Math.round((p.organicKeywords / p.tracked) * 100) : 0
  /** Greyed when there is nothing to report, so real numbers stand out. */
  const dim = (n: number | null) => (n ? "text-foreground" : "text-muted-foreground/50")

  // The SAME placeholders the shell draws, so the hand-off mid-load is invisible.
  if (p.loading) return <StatStripSkeleton />

  return (
    <div className="grid grid-cols-2 gap-3.5 md:grid-cols-3 xl:grid-cols-5">
      <Stat
        icon={ShieldCheck}
        iconTint="bg-blue-500/10 text-blue-600 dark:text-blue-400"
        label={t("authorityScore")}
        hint={t("authorityHint")}
        value={p.da ?? "—"}
        tone={dim(p.da)}
        caption={p.da == null ? t("notMeasured") : p.da >= 60 ? t("strongOf100") : p.da >= 30 ? t("moderateOf100") : t("weakOf100")}
        fill={p.da}
        fillClass={band.bar}
      />

      <Stat
        icon={Link2}
        iconTint="bg-violet-500/10 text-violet-600 dark:text-violet-400"
        label={t("backlinks")}
        hint={t("backlinksHint")}
        value={p.backlinks != null ? nf(p.backlinks) : "—"}
        tone={dim(p.backlinks)}
        caption={t("inboundLinks")}
        // No ceiling to be a proportion of, so the track stays empty.
        fill={null}
      />

      <Stat
        icon={BarChart3}
        iconTint="bg-blue-500/10 text-blue-600 dark:text-blue-400"
        label={t("trackedKeywords")}
        hint={t("trackedHint")}
        value={nf(p.tracked)}
        tone={dim(p.tracked)}
        caption={t("pctRank", { pct: rankedPct })}
        fill={rankedPct}
      />

      <Stat
        icon={Sprout}
        iconTint="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
        label={t("organicKeywords")}
        hint={t("organicKeywordsHint")}
        value={nf(p.organicKeywords)}
        tone={dim(p.organicKeywords)}
        caption={t("rankingTop100")}
        fill={null}
      />

      <Stat
        icon={Users}
        iconTint="bg-violet-500/10 text-violet-600 dark:text-violet-400"
        label={t("organicTraffic")}
        hint={t("organicTrafficHint")}
        value={nf(p.estTraffic)}
        tone={dim(p.estTraffic)}
        caption={t("visitsPerMonth")}
        fill={null}
      />
    </div>
  )
}
