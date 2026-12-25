// Client-side CSV download. Quotes every cell (escaping embedded quotes) and
// triggers a browser download via an object URL. Shared across dashboard pages.
export function downloadCSV(filename: string, rows: (string | number | null | undefined)[][]) {
  const csv = rows
    .map((r) => r.map((c) => `"${String(c ?? "").replace(/"/g, '""')}"`).join(","))
    .join("\n")
  // The BOM tells Excel the file is UTF-8. Without it Excel reads the system
  // code page, and "café" opens as "cafÃ©". Sheets and Numbers skip it.
  save(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }), filename)
}

/**
 * Text other people wrote (a review, a name), made safe for a CSV cell: Excel runs a cell starting with = + - @ as a
 * formula, so such text gets a leading apostrophe and stays text.
 */
export const noFormula = (text: string) => (/^[=+\-@\t\r]/.test(text) ? `'${text}` : text)

/** Client-side JSON download, indented so it reads in an editor. */
export function downloadJSON(filename: string, data: unknown) {
  save(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }), filename)
}

function save(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}
