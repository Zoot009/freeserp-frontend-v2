"use client"

import type { ReactNode } from "react"
import { Loader2 } from "lucide-react"

// Shared styles for the Business Profile Manager pages (same look as the other team tools).
export const card = "rounded-2xl border border-border bg-card p-4 sm:p-5"
export const btn =
  "inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-border bg-card px-3.5 text-[13px] font-medium transition-colors hover:bg-muted disabled:pointer-events-none disabled:opacity-50"
export const btnPrimary =
  "inline-flex h-9 items-center justify-center gap-1.5 rounded-xl bg-brand px-3.5 text-[13px] font-semibold text-white transition-colors hover:bg-brand-deep disabled:pointer-events-none disabled:opacity-50"
export const input =
  "h-10 w-full rounded-xl border border-border bg-background px-3 text-sm text-foreground outline-none transition-colors placeholder:text-muted-foreground focus:border-brand focus:ring-2 focus:ring-brand/20"
export const textarea =
  "w-full rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground outline-none transition-colors placeholder:text-muted-foreground focus:border-brand focus:ring-2 focus:ring-brand/20"
export const label = "mb-1.5 block text-xs font-medium text-muted-foreground"
export const h2 = "text-[15px] font-semibold"

export function Loading({ children = "Loading…" }: { children?: ReactNode }) {
  return (
    <p className="flex items-center gap-2 py-2 text-[13px] text-muted-foreground">
      <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> {children}
    </p>
  )
}

export function ErrorLine({ children }: { children: ReactNode }) {
  if (!children) return null
  return <p role="alert" className="text-[13px] text-red-600 dark:text-red-400">{children}</p>
}

export function Notice({ children }: { children: ReactNode }) {
  if (!children) return null
  return <p className="rounded-xl bg-amber-50 px-3 py-2 text-[13px] text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">{children}</p>
}

export function Spin({ on }: { on: boolean }) {
  return on ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null
}

export function Stars({ n }: { n: number }) {
  return (
    <span className="text-amber-500" aria-label={`${n} of 5 stars`}>
      {"★★★★★".slice(0, n)}
      <span className="text-muted-foreground/40">{"★★★★★".slice(n)}</span>
    </span>
  )
}
