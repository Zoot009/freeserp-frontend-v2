// The Google Rank Tracker's PDFs, in Keyword Magic's house style: a table of
// keywords (all of a project's, or the ones ticked), and one keyword on its own
// with the top of its results and its rank history. Pages import this on demand,
// so jsPDF stays out of their bundles until someone downloads.
import { jsPDF } from "jspdf"
import autoTable from "jspdf-autotable"
import { BRAND, FAINT, HAIR, INK, LATIN1, MUTED, line, plain, textImage, type RGB } from "@/lib/keyword-magic-pdf"
import { marketOf, serpWithOwn, type SerpRow } from "@/lib/rank-serp"

const UP: RGB = [22, 163, 74]
const DOWN: RGB = [220, 38, 38]
const OWN_FILL: RGB = [234, 239, 255]

const posText = (p: number | null, checked: boolean, depth?: number | null) =>
  p != null ? `#${p}` : checked ? `${depth || 100}+` : "-"
/** Positive = improved, the backend's convention. */
const deltaText = (d: number | null | undefined) => (d == null ? "-" : d === 0 ? "0" : d > 0 ? `+${d}` : String(d))
const num = (n: number | null | undefined) => (n == null ? "-" : n.toLocaleString("en-US"))
const day = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) : "-"
const fileSafe = (s: string) => s.replace(/[^\w.-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "report"

type Section = {
  title: string
  head: string[]
  body: string[][]
  /** Fixed widths by column; the rest share what's left. */
  widths: Record<number, number>
  right?: number[]
  /** Columns whose sign decides green or red. */
  deltas?: number[]
  /** A row shaded as the tracked site's. */
  highlight?: number
}

type Report = {
  fileName: string
  title: string
  subtitle: string
  stats: { label: string; value: string }[]
  sections: Section[]
}

function save(r: Report) {
  const doc = new jsPDF({ unit: "pt", format: "a4" })
  const pageW = doc.internal.pageSize.getWidth()
  const pageH = doc.internal.pageSize.getHeight()
  const margin = 40
  const contentW = pageW - margin * 2

  let y = margin + 14
  line(doc, r.title, margin, y, 18, INK, contentW, true)
  y += 18
  line(doc, r.subtitle, margin, y, 9.5, MUTED, contentW)
  y += 16

  const gap = 10
  const boxW = (contentW - gap * (r.stats.length - 1)) / r.stats.length
  const boxH = 50
  r.stats.forEach((s, i) => {
    const x = margin + i * (boxW + gap)
    doc.setFillColor(248, 250, 252)
    doc.setDrawColor(...HAIR)
    doc.roundedRect(x, y, boxW, boxH, 6, 6, "FD")
    line(doc, s.label.toUpperCase(), x + 12, y + 17, 7.5, MUTED, boxW - 24, true)
    // Shrunk to fit rather than cut at a space: "24 Dec 2026" read "24 Dec".
    let pt = 15
    doc.setFont("helvetica", "bold")
    doc.setFontSize(pt)
    while (pt > 9 && doc.getTextWidth(plain(s.value)) > boxW - 24) doc.setFontSize(--pt)
    line(doc, s.value, x + 12, y + 38, pt, INK, boxW - 24, true)
  })
  y += boxH + 24

  for (const s of r.sections) {
    if (y > pageH - 140) {
      doc.addPage()
      y = margin + 10
    }
    line(doc, s.title, margin, y, 11, INK, contentW, true)
    y += 8
    autoTable(doc, {
      startY: y,
      head: [s.head.map((h) => plain(h).toUpperCase())],
      body: s.body.map((row) => row.map(plain)),
      theme: "plain",
      margin: { left: margin, right: margin, top: margin, bottom: 52 },
      styles: { fontSize: 8.5, cellPadding: { top: 6, bottom: 6, left: 4, right: 4 }, valign: "middle", textColor: INK, overflow: "linebreak" },
      headStyles: { fontStyle: "bold", textColor: MUTED, fontSize: 7, lineWidth: { bottom: 0.75 }, lineColor: HAIR },
      bodyStyles: { lineWidth: { bottom: 0.5 }, lineColor: HAIR },
      columnStyles: Object.fromEntries(
        s.head.map((_, i) => [
          i,
          { cellWidth: s.widths[i] ?? "auto", halign: s.right?.includes(i) ? "right" : "left" } as const,
        ]),
      ),
      didParseCell: (d) => {
        if (s.right?.includes(d.column.index)) d.cell.styles.halign = "right"
        if (d.section !== "body") return
        const text = d.cell.raw as string
        if (s.deltas?.includes(d.column.index) && text !== "-" && text !== "0") {
          d.cell.styles.textColor = text.startsWith("+") ? UP : DOWN
          d.cell.styles.fontStyle = "bold"
        }
        if (d.row.index === s.highlight) {
          d.cell.styles.fillColor = OWN_FILL
          d.cell.styles.fontStyle = "bold"
        }
        // Drawn as a picture in didDrawCell: text the built-in fonts can't print.
        if (!LATIN1.test(text)) d.cell.text = [""]
      },
      didDrawCell: (d) => {
        const text = d.cell.raw as string
        if (d.section !== "body" || LATIN1.test(text)) return
        const pad = d.cell.padding("left")
        const img = textImage(text, 8.5, INK)
        const scale = Math.min(1, (d.cell.width - pad - d.cell.padding("right")) / img.w)
        doc.addImage(img.url, "PNG", d.cell.x + pad, d.cell.y + (d.cell.height - img.h * scale) / 2, img.w * scale, img.h * scale)
      },
    })
    // @ts-expect-error lastAutoTable is attached by the plugin at runtime
    y = (doc.lastAutoTable?.finalY ?? y) + 28
  }

  const pages = doc.getNumberOfPages()
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p)
    doc.setFillColor(...BRAND)
    doc.rect(0, 0, pageW, 4, "F")
    doc.setDrawColor(...HAIR)
    doc.line(margin, pageH - 36, pageW - margin, pageH - 36)
    doc.setFont("helvetica", "normal")
    doc.setFontSize(8)
    doc.setTextColor(...FAINT)
    doc.text("Powered by FreeSERP", margin, pageH - 22)
    doc.text(`Page ${p} of ${pages}`, pageW - margin, pageH - 22, { align: "right" })
  }

  doc.save(`${fileSafe(r.fileName)}.pdf`)
}

export type PdfKeyword = {
  keyword: string
  location: string
  locationLabel?: string | null
  device?: string | null
  position: number | null
  depthSearched?: number | null
  firstPosition: number | null
  d7: number | null
  searchVolume: number | null
  url: string | null
  checkedAt: string | null
}

/** A project's keywords as one table: every keyword, or the ones ticked. */
export function downloadKeywordsPdf(project: { name: string; domain: string }, keywords: PdfKeyword[], scope: string) {
  const ranked = keywords.filter((k) => k.position != null).map((k) => k.position!)
  const avg = ranked.length ? ranked.reduce((a, b) => a + b, 0) / ranked.length : null
  save({
    fileName: `${project.domain}-rank-report`,
    title: `Rank report: ${project.name}`,
    subtitle: `${project.domain} · ${scope} · Google · ${day(new Date().toISOString())}`,
    stats: [
      { label: "Keywords", value: num(keywords.length) },
      { label: "Average position", value: avg != null ? avg.toFixed(1) : "-" },
      { label: "In the top 3", value: num(ranked.filter((p) => p <= 3).length) },
      { label: "In the top 10", value: num(ranked.filter((p) => p <= 10).length) },
    ],
    sections: [
      {
        title: "Keywords",
        head: ["#", "Keyword", "Market", "Position", "7 days", "First", "Volume", "Ranking page"],
        body: keywords.map((k, i) => [
          String(i + 1),
          k.keyword,
          marketOf(k) + (k.device === "mobile" ? " · Mobile" : ""),
          posText(k.position, !!k.checkedAt, k.depthSearched),
          deltaText(k.d7),
          posText(k.firstPosition, !!k.checkedAt),
          num(k.searchVolume),
          k.url ? k.url.replace(/^https?:\/\/(www\.)?/, "") : "-",
        ]),
        widths: { 0: 22, 2: 66, 3: 46, 4: 40, 5: 36, 6: 46, 7: 118 },
        right: [0, 3, 4, 5, 6],
        deltas: [4],
      },
    ],
  })
}

export type PdfKeywordDetail = {
  keyword: string
  location: string
  locationLabel?: string | null
  device?: string | null
  searchVolume?: number | null
  project: { name: string; domain: string }
  latestCheck: {
    position: number | null
    url: string | null
    change: number | null
    previousPos: number | null
    competitors: SerpRow[] | null
    monthlyTraffic: number | null
    depthSearched?: number | null
    checkedAt: string
  } | null
  history: { position: number | null; change: number | null; checkedAt: string; depthSearched?: number | null }[]
}

/** One keyword: its figures, the top of its results with the site in place, and its rank history. */
export function downloadKeywordPdf(k: PdfKeywordDetail) {
  const c = k.latestCheck
  const { rows, own } = serpWithOwn(c?.competitors ?? [], c?.position ?? null, c?.url ?? null, k.project.domain)
  // The top ten, and the site's own row when it ranks below them.
  const top = rows.slice(0, 10)
  if (own && !top.includes(own)) top.push(own)
  save({
    fileName: `${k.project.domain}-${k.keyword}`,
    title: k.keyword,
    subtitle: `${k.project.domain} · ${marketOf(k)} · ${(k.device ?? "desktop").replace(/^./, (ch) => ch.toUpperCase())} · Google · ${day(new Date().toISOString())}`,
    stats: [
      { label: "Position", value: posText(c?.position ?? null, !!c, c?.depthSearched) },
      { label: "Change", value: c?.previousPos != null && c.change != null ? `${deltaText(c.change)} from #${c.previousPos}` : "-" },
      { label: "Search volume", value: num(k.searchVolume) },
      { label: "Monthly traffic", value: num(c?.monthlyTraffic) },
      { label: "Last checked", value: day(c?.checkedAt) },
    ],
    sections: [
      ...(top.length
        ? [{
            title: "Top of the results",
            head: ["#", "Site", "Page"],
            body: top.map((r) => [
              String(r.position),
              r.domain.replace(/^www\./, "") + (r === own ? " (your site)" : ""),
              r.title || r.url.replace(/^https?:\/\/(www\.)?/, ""),
            ]),
            widths: { 0: 30, 1: 150 },
            right: [0],
            highlight: own ? top.indexOf(own) : undefined,
          }]
        : []),
      ...(k.history.length
        ? [{
            title: "Rank history",
            head: ["Date", "Position", "Change"],
            body: k.history.slice(0, 60).map((h) => [day(h.checkedAt), posText(h.position, true, h.depthSearched), deltaText(h.change)]),
            widths: { 1: 80, 2: 80 },
            right: [1, 2],
            deltas: [2],
          }]
        : []),
    ],
  })
}
