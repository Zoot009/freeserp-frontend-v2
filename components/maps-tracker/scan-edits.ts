"use client"

// The in-house team's edits of a finished scan, from its report page. While
// "Edit data" is on, the page wraps the report in <InlineEditProvider> with
// `save`: every <Editable>/<Figure> in it routes here by the first key of its
// path. Paths: ["edits", "text", k] a typed figure, ["ai", ...] the AI
// analysis, ["business", key, field] a business's details in every list. A
// point's rank and list go through `point` (the map's rank dialog and the
// point drawer), the ranking bar's place through `shift`. Every save answers
// with the scan worked out again.

import { useRef } from "react"
import { api } from "@/lib/api"
import { explain, setIn, type Save } from "@/components/gbp-audit/inline-edit"
import type { PointDetail, Scan } from "./types"

/** A point's edit: a business moved (no key: the scan's own; `at`: the listing at that place), added, or its list's fields. */
export type PointEdit =
  | { rank: number | null; key?: string; at?: number; item?: Partial<NonNullable<PointDetail["topResults"]>[number]> }
  | { topResults: NonNullable<PointDetail["topResults"]> }

export function useScanEdits(scan: Scan | null, onScan: (scan: Scan) => void) {
  // Saves run one after another, each from the scan the last one returned.
  const queue = useRef<Promise<unknown>>(Promise.resolve())
  const latest = useRef(scan)
  latest.current = scan

  const run = <T>(fn: (base: string, scan: Scan) => Promise<T>): Promise<T> => {
    const next = queue.current.then(async () => {
      const s = latest.current
      if (!s) throw new Error("This scan isn't loaded.")
      try {
        return await fn(`/api/maps-tracker/scans/${s.id}`, s)
      } catch (err) {
        throw new Error(explain(err))
      }
    })
    queue.current = next.catch(() => undefined)
    return next
  }
  const show = <T extends { scan: Scan }>(res: T): T => {
    latest.current = res.scan
    onScan(res.scan)
    return res
  }

  const save: Save = (path, value) =>
    run(async (base, s) => {
      const [head, ...rest] = path
      if (head === "edits") show(await api.patch<{ scan: Scan }>(`${base}/report-edits`, { text: { [String(rest[1])]: value } }))
      else if (head === "ai") show(await api.patch<{ scan: Scan }>(`${base}/ai-report`, { content: setIn(s.aiReport?.content, rest, value) }))
      else if (head === "business") show(await api.patch<{ scan: Scan }>(`${base}/businesses/${encodeURIComponent(String(rest[0]))}`, { [String(rest[1])]: value }))
      else throw new Error(`Nothing saves at ${path.join(".")}`)
    })

  const point = (pointId: string, body: PointEdit) =>
    run(async (base) => show(await api.patch<{ scan: Scan; point: PointDetail }>(`${base}/points/${pointId}`, body)).point)

  const shift = (n: number) => run(async (base) => show(await api.patch<{ scan: Scan }>(`${base}/report-edits`, { shift: n })))

  const reset = () => run(async (base) => show(await api.delete<{ scan: Scan }>(`${base}/edits`)))

  return { save, point, shift, reset }
}
