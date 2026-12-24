"use client"

import { useState } from "react"
import { Download, Loader2 } from "lucide-react"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"

type Kw = { id: string; keyword: string }

/**
 * The report as a PDF. A one-keyword scan downloads straight away; with
 * several, pick any of them, and they come in one PDF, each keyword from a new
 * page. `save` makes and saves it, calling `onStep` as it starts each keyword.
 */
export function DownloadPdf({ keywords, save }: { keywords: Kw[]; save: (ids: string[], onStep: (n: number) => void) => Promise<void> }) {
  const [open, setOpen] = useState(false)
  // The ones unticked: every keyword starts ticked.
  const [off, setOff] = useState<string[]>([])
  const [step, setStep] = useState<number | null>(null)
  const chosen = keywords.filter((k) => !off.includes(k.id))

  const run = async (ids: string[]) => {
    setStep(1)
    try {
      await save(ids, setStep)
    } finally {
      setStep(null)
      setOpen(false)
    }
  }
  const icon = step ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />

  if (keywords.length === 1) {
    return (
      <button type="button" className="btn sm" disabled={!!step} onClick={() => void run([keywords[0].id])} title="This report, as a PDF">
        {icon} {step ? "Preparing…" : "Download PDF"}
      </button>
    )
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !step && setOpen(o)}>
      <DialogTrigger asChild>
        <button type="button" className="btn sm" title="Any of the keywords' reports, in one PDF">
          {icon} Download PDF
        </button>
      </DialogTrigger>
      <DialogContent className="max-w-md" showCloseButton={!step}>
        <DialogHeader>
          <DialogTitle>Download PDF</DialogTitle>
          <DialogDescription>The keywords you pick come in one PDF, each starting on a new page.</DialogDescription>
        </DialogHeader>
        <div className="flex items-center justify-between text-xs">
          <span className="text-muted-foreground">
            {chosen.length} of {keywords.length} chosen
          </span>
          <span className="flex gap-3">
            <button type="button" disabled={!!step} onClick={() => setOff([])} className="font-medium text-brand hover:underline disabled:opacity-50">
              Select all
            </button>
            <button type="button" disabled={!!step} onClick={() => setOff(keywords.map((k) => k.id))} className="text-muted-foreground hover:underline disabled:opacity-50">
              Clear
            </button>
          </span>
        </div>
        <ul className="-mx-1 max-h-[46vh] space-y-1 overflow-y-auto px-1">
          {keywords.map((k) => (
            <li key={k.id}>
              <label
                className={`flex cursor-pointer items-center gap-3 rounded-xl border px-3 py-2.5 text-[13px] transition-colors ${
                  off.includes(k.id) ? "border-border hover:bg-muted/50" : "border-brand/40 bg-brand/5"
                }`}
              >
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-brand"
                  checked={!off.includes(k.id)}
                  disabled={!!step}
                  onChange={() => setOff((cur) => (cur.includes(k.id) ? cur.filter((x) => x !== k.id) : [...cur, k.id]))}
                />
                <span className="min-w-0 flex-1 font-medium">{k.keyword}</span>
              </label>
            </li>
          ))}
        </ul>
        <button
          type="button"
          onClick={() => void run(chosen.map((k) => k.id))}
          disabled={!chosen.length || !!step}
          className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-brand px-5 text-sm font-semibold text-white transition-colors hover:bg-brand-deep disabled:opacity-60"
        >
          {step ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Download className="h-4 w-4" aria-hidden />}
          {step ? `Making ${step} of ${chosen.length}…` : chosen.length > 1 ? `Download PDF · ${chosen.length} keywords` : "Download PDF"}
        </button>
      </DialogContent>
    </Dialog>
  )
}
