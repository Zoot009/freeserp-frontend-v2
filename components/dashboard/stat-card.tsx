"use client"

/**
 * One headline figure, with the label, an explanation and an optional track.
 *
 * Extracted from the Overview's StatStrip so the project page can be headed the
 * same way. It was a private component there, and copying it would have meant
 * two stat designs drifting apart the moment either was touched — which is how
 * the project page ended up with a different one in the first place.
 *
 * The InfoHint is the point of the component as much as the number is. A figure
 * like "2.5" or "9 / 100" means nothing without knowing what it counts and what
 * counts as good, and that explanation has nowhere to live in a bare label.
 */

import { InfoHint } from "@/components/dashboard/widget"
import { cn } from "@/lib/utils"

const clamp = (n: number) => Math.max(0, Math.min(100, n))

export function StatCard({
  label,
  hint,
  value,
  caption,
  tone,
  fill,
  fillClass,
  valueStyle,
  compact = false,
  icon: Icon,
  iconTint,
}: {
  /**
   * Usually a string. Widened to a node so a caller can put a mark beside the
   * text — the Search Console tiles carry a tick showing which figures are on
   * the chart — without a second, nearly identical stat card existing to hold
   * it. A node supplied here owns its own layout; the truncation below only
   * does anything useful for a plain string.
   */
  label: React.ReactNode
  /** What the number means, and what a good one looks like. */
  hint: React.ReactNode
  value: React.ReactNode
  /**
   * Inline style for the figure, for the one case a token class cannot cover:
   * a colour that belongs to a data series rather than to the theme. Prefer
   * `tone` for anything that is a theme decision.
   */
  valueStyle?: React.CSSProperties
  /** Sub-line under the figure. A node, so a delta pill can sit here. */
  caption?: React.ReactNode
  tone?: string
  /**
   * Percentage of the track to fill, or null when the metric has no ceiling.
   * Only a metric that is genuinely OUT OF something gets a bar — inventing a
   * proportion for backlinks or traffic would draw a progress bar toward a
   * maximum that does not exist.
   */
  fill?: number | null
  fillClass?: string
  /** Tighter padding and a smaller figure, for a row of secondary stats under a bigger headline. */
  compact?: boolean
  /** Optional tinted icon tile before the label (the Overview's headline figures). */
  icon?: React.ComponentType<{ className?: string }>
  iconTint?: string
}) {
  return (
    <div className={cn("min-w-0 rounded-xl border bg-card shadow-sm", compact ? "px-3.5 py-3" : "px-4.5 py-4")}>
      <div className={cn("flex items-center gap-1.5 font-medium text-muted-foreground", compact ? "text-xs" : "text-[13px]")}>
        {Icon && (
          <span className={cn("mr-1 hidden size-8 shrink-0 place-items-center rounded-lg sm:grid", iconTint ?? "bg-primary/10 text-primary")}>
            <Icon className="size-4" />
          </span>
        )}
        <span className="min-w-0 truncate">{label}</span>
        <InfoHint>{hint}</InfoHint>
      </div>
      <div className={cn("flex flex-wrap items-baseline gap-x-2", compact ? "mt-1.5" : "mt-2.5")}>
        <span
          className={cn(
            "font-bold leading-none tracking-[-0.02em] tabular-nums",
            compact ? "text-[24px]" : "text-[26px] sm:text-[34px]",
            // A caller-supplied colour wins, so the token class is dropped
            // rather than left to lose a specificity race it might not lose.
            valueStyle?.color ? undefined : (tone ?? "text-primary"),
          )}
          style={valueStyle}
        >
          {value}
        </span>
      </div>
      <div className={cn("min-h-5 text-muted-foreground", compact ? "mt-1 text-xs" : "mt-2 text-[13px]")}>{caption}</div>
      {/* The empty track is only drawn when there IS a proportion to show.
          Rendering it regardless put a stray grey rule under every card that
          has no ceiling — position, dates, counts — which read as a divider to
          nowhere rather than as an empty bar. */}
      {fill != null && (
        <div className={cn("h-[5px] overflow-hidden rounded-[3px] bg-muted", compact ? "mt-1.5" : "mt-2")}>
          {fill > 0 && (
            <div
              className={cn("h-full rounded-[3px]", fillClass ?? "bg-primary")}
              style={{ width: `${clamp(fill)}%` }}
            />
          )}
        </div>
      )}
    </div>
  )
}

/** Weak red, middling amber, strong green — the band reads before the number. */
export function scoreBand(v: number | null) {
  if (v == null) return { bar: "bg-muted-foreground/30", text: "text-muted-foreground/50" }
  if (v >= 60) return { bar: "bg-emerald-500", text: "text-emerald-600 dark:text-emerald-400" }
  if (v >= 30) return { bar: "bg-amber-500", text: "text-amber-600 dark:text-amber-400" }
  return { bar: "bg-red-500", text: "text-red-600 dark:text-red-400" }
}
