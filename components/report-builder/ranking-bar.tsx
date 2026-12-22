"use client"

/**
 * The ranking bar: every ranking in a report (the report builder's, or a Maps Tracker scan's) shown the same number of
 * places worse (left) or better (right) than the checks found, with what the team typed. Saved with the report; the
 * PDF and the shared link show it. Back at "As found", the report is as it was.
 */
export function RankingBar({
  value,
  onChange,
  error,
  note = "Measured from what the checks found, so it never adds up; saved with the report.",
}: {
  value: number
  onChange: (n: number) => void
  error: string
  note?: string
}) {
  const said = value === 0 ? "As found" : `${Math.abs(value)} ${Math.abs(value) === 1 ? "place" : "places"} ${value > 0 ? "better" : "worse"}`
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-brand/20 pt-2.5">
      <label htmlFor="ranking-bar" className="font-medium">
        Every ranking
      </label>
      <span className="text-xs text-muted-foreground">Lower</span>
      <input
        id="ranking-bar"
        type="range"
        min={-10}
        max={10}
        step={1}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        aria-valuetext={said}
        className="w-56 max-w-full cursor-pointer accent-brand"
      />
      <span className="text-xs text-muted-foreground">Improve</span>
      <span className={`w-28 font-semibold tabular-nums ${value > 0 ? "text-green-700 dark:text-green-400" : value < 0 ? "text-red-600 dark:text-red-400" : ""}`}>{said}</span>
      {value !== 0 && (
        <button type="button" onClick={() => onChange(0)} className="h-8 rounded-lg px-2 text-xs font-medium text-muted-foreground hover:bg-white/60 dark:hover:bg-white/10">
          Back to as found
        </button>
      )}
      <span className="text-xs text-muted-foreground">{note}</span>
      {error && <span className="basis-full text-xs text-red-600">{error}</span>}
    </div>
  )
}
