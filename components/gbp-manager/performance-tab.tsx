"use client"

import { useEffect, useState } from "react"
import { Bar, CartesianGrid, ComposedChart, Line, XAxis, YAxis } from "recharts"
import { api, errorReason } from "@/lib/api"
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart"
import { METRIC_LABEL, bizPath, type Business, type Metric, type Performance } from "@/lib/gbp-manager"
import { ErrorLine, Loading, card, h2 } from "./ui"

const config: ChartConfig = {
  current: { label: "Last 12 months", color: "var(--chart-1)" },
  previous: { label: "Year before", color: "var(--muted-foreground)" },
}

const pct = (now: number, before: number) => (before ? Math.round(((now - before) / before) * 100) : null)

export function PerformanceTab({ business }: { business: Business }) {
  const [data, setData] = useState<Performance | null>(null)
  const [error, setError] = useState("")
  const [metric, setMetric] = useState<Metric>("views")

  useEffect(() => {
    api.get<Performance>(bizPath(business.id, "/performance")).then(setData, (e) => setError(errorReason(e, "Google's numbers couldn't be loaded.")))
  }, [business.id])

  if (error) return <ErrorLine>{error}</ErrorLine>
  if (!data) return <Loading>Asking Google for the numbers…</Loading>

  // The year before exists only for the months Google still keeps (18 months back).
  const rows = data.months.map((month, i) => ({ month, current: data.current[metric][i], previous: i >= data.previousFrom ? data.previous[metric][i] : null }))
  const total = (m: Metric) => data.current[m].reduce((n, v) => n + v, 0)
  const sources = data.sources
  const sourceTotal = sources.searchMobile + sources.searchDesktop + sources.mapsMobile + sources.mapsDesktop

  return (
    <div className="space-y-4">
      {data.week && (
        <section className={card}>
          <h2 className={h2}>Last 7 days on Google</h2>
          <p className="mb-3 text-[13px] text-muted-foreground">To {new Date(data.week.through).toLocaleDateString(undefined, { day: "numeric", month: "long" })}, against the 7 days before. Google counts a few days late.</p>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            {(Object.keys(METRIC_LABEL) as Metric[]).map((m) => {
              const c = pct(data.week!.current[m], data.week!.previous[m])
              return (
                <div key={m} className="rounded-xl border border-border p-3">
                  <div className="text-xs text-muted-foreground">{METRIC_LABEL[m]}</div>
                  <div className="text-xl font-semibold tabular-nums">{data.week!.current[m].toLocaleString()}</div>
                  <div className="text-xs text-muted-foreground">{c === null ? "—" : `${c > 0 ? "+" : ""}${c}%`}</div>
                </div>
              )
            })}
          </div>
        </section>
      )}

      <section className={card}>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <h2 className={h2}>By month</h2>
          <div className="ml-auto inline-flex flex-wrap rounded-xl border border-border p-1 text-[13px]">
            {(Object.keys(METRIC_LABEL) as Metric[]).map((m) => (
              <button key={m} type="button" onClick={() => setMetric(m)} className={`rounded-lg px-2.5 py-1 font-medium ${metric === m ? "bg-brand/10 text-brand" : "text-muted-foreground hover:text-foreground"}`}>
                {METRIC_LABEL[m]}
              </button>
            ))}
          </div>
        </div>
        <div className="mb-2 flex gap-4 text-xs text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm" style={{ background: "var(--chart-1)" }} /> Last 12 months ({total(metric).toLocaleString()})
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-0.5 w-3 rounded" style={{ background: "var(--muted-foreground)" }} /> Year before
          </span>
        </div>
        <ChartContainer config={config} className="!aspect-auto h-[280px] w-full">
          <ComposedChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--border)" strokeOpacity={0.7} />
            <XAxis dataKey="month" tickLine={false} axisLine={false} tickMargin={8} />
            <YAxis tickLine={false} axisLine={false} width={44} allowDecimals={false} />
            <ChartTooltip content={<ChartTooltipContent />} />
            <Bar dataKey="current" fill="var(--color-current)" radius={[4, 4, 0, 0]} maxBarSize={28} />
            <Line dataKey="previous" stroke="var(--color-previous)" strokeWidth={2} dot={false} connectNulls={false} />
          </ComposedChart>
        </ChartContainer>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className={card}>
          <h2 className={h2 + " mb-2"}>Where the views came from</h2>
          {sourceTotal === 0 ? (
            <p className="text-[13px] text-muted-foreground">No views in the last 12 months.</p>
          ) : (
            <table className="w-full text-[13px]">
              <tbody className="divide-y divide-border">
                {([["Google Search, mobile", sources.searchMobile], ["Google Search, computer", sources.searchDesktop], ["Google Maps, mobile", sources.mapsMobile], ["Google Maps, computer", sources.mapsDesktop]] as const).map(([name, n]) => (
                  <tr key={name}>
                    <td className="py-1.5">{name}</td>
                    <td className="py-1.5 text-right tabular-nums">{n.toLocaleString()}</td>
                    <td className="w-14 py-1.5 text-right tabular-nums text-muted-foreground">{Math.round((100 * n) / sourceTotal)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
        <section className={card}>
          <h2 className={h2 + " mb-2"}>Searches that showed the profile</h2>
          {data.topSearches.length === 0 ? (
            <p className="text-[13px] text-muted-foreground">Google has no search terms for this profile yet.</p>
          ) : (
            <table className="w-full text-[13px]">
              <tbody className="divide-y divide-border">
                {data.topSearches.map((s) => (
                  <tr key={s.term}>
                    <td className="py-1.5">{s.term}</td>
                    <td className="py-1.5 text-right tabular-nums">{s.under ? `under ${s.count}` : s.count.toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      </div>
    </div>
  )
}
