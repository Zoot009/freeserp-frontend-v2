// The review desk's PDF: one client's reviews in one status, each with the reply written for it. In Keyword Magic's
// house style. The page imports this on demand, so jsPDF stays out of its bundle until someone downloads.
import { jsPDF } from "jspdf"
import { BRAND, FAINT, HAIR, INK, LATIN1, MUTED, line, plain, type RGB } from "@/lib/keyword-magic-pdf"

const AMBER: RGB = [217, 119, 6]
const PT = 10
const LEAD = 14.5

export type PdfReview = { author: string; date: string; rating: number | null; text: string | null; reply: string | null; url: string | null }

/** `text` cut into lines `fits` accepts: between words, or inside one too long for a line (a URL, or Japanese). */
export function wrapText(text: string, fits: (s: string) => boolean): string[] {
  const out: string[] = []
  for (const para of text.trim().split(/\r\n|\r|\n/)) {
    let cur = ""
    for (const word of para.split(/\s+/).filter(Boolean)) {
      if (fits(cur ? `${cur} ${word}` : word)) {
        cur = cur ? `${cur} ${word}` : word
        continue
      }
      if (cur) out.push(cur)
      cur = ""
      if (fits(word)) {
        cur = word
        continue
      }
      // By whole characters as people see them, so an emoji or a Hindi syllable isn't split.
      for (const { segment } of new Intl.Segmenter().segment(word)) {
        if (cur && !fits(cur + segment)) {
          out.push(cur)
          cur = ""
        }
        cur += segment
      }
    }
    out.push(cur)
  }
  return out
}

export function downloadReviewsPdf(r: { fileName: string; title: string; subtitle: string; reviews: PdfReview[] }) {
  // Compressed: lines the built-in fonts can't print (Hindi, emoji) go in as pictures.
  const doc = new jsPDF({ unit: "pt", format: "a4", compress: true })
  const pageW = doc.internal.pageSize.getWidth()
  const pageH = doc.internal.pageSize.getHeight()
  const margin = 40
  const contentW = pageW - margin * 2
  const bottom = pageH - 52

  const ctx = document.createElement("canvas").getContext("2d")!
  ctx.font = `${PT}px system-ui, "Segoe UI", Roboto, "Noto Sans", sans-serif` // as textImage draws it
  const width = (s: string) => {
    if (!LATIN1.test(s)) return ctx.measureText(s).width
    doc.setFont("helvetica", "normal")
    doc.setFontSize(PT)
    return doc.getTextWidth(s)
  }

  let y = margin + 14
  /** Starts a new page unless `h` more fits on this one. */
  const room = (h: number) => {
    if (y + h <= bottom) return
    doc.addPage()
    y = margin + 14
  }
  const paragraph = (text: string, x: number, rgb: RGB) => {
    const w = pageW - margin - x
    for (const l of wrapText(plain(text), (s) => width(s) <= w)) {
      room(0)
      if (l) line(doc, l, x, y, PT, rgb, w + 2)
      y += l ? LEAD : LEAD / 2
    }
  }

  line(doc, r.title, margin, y, 18, INK, contentW, true)
  y += 18
  line(doc, r.subtitle, margin, y, 9.5, MUTED, contentW)
  y += 34

  r.reviews.forEach((v, i) => {
    if (i) {
      doc.setDrawColor(...HAIR)
      doc.line(margin, y - 4, pageW - margin, y - 4)
      y += 18
    }
    room(LEAD * 4) // the name stays with the start of its review
    line(doc, v.author, margin, y, 11, INK, contentW - 180, true)
    if (v.rating) line(doc, "★".repeat(v.rating) + "☆".repeat(5 - v.rating), pageW - margin - 170, y, 11, AMBER, 70)
    doc.setFont("helvetica", "normal")
    doc.setFontSize(9)
    doc.setTextColor(...MUTED)
    doc.text(plain(v.date), pageW - margin, y, { align: "right" })
    y += 18
    paragraph(v.text || "(stars only, no comment)", margin, v.text ? INK : MUTED)
    if (v.reply) {
      y += 6
      room(LEAD * 2)
      line(doc, "REPLY", margin + 14, y, 7.5, BRAND, contentW, true)
      y += 13
      paragraph(v.reply, margin + 14, INK)
    }
    if (v.url) {
      y += 2
      room(0)
      doc.setFont("helvetica", "normal")
      doc.setFontSize(8.5)
      doc.setTextColor(...BRAND)
      doc.textWithLink("View on Google", margin, y, { url: v.url })
      y += LEAD
    }
  })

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

  doc.save(r.fileName)
}
