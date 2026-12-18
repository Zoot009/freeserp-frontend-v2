import { isValidElement, type ReactNode } from "react"
import { Quote } from "lucide-react"
import { Editable, useFigures } from "@/components/gbp-audit/inline-edit"

/**
 * The team's word in a client report: a quote, and an optional note under it. With `k`, each can be
 * rewritten while editing (stored as typed text, "pitch.<k>" and "pitch.<k>.note"); cleared, the
 * report's own words come back.
 */
export function Pitch({ k, children, note }: { k?: string; children?: ReactNode; note?: ReactNode }) {
  return (
    <figure className="relative rounded-[10px] border border-emerald-500/30 bg-emerald-500/[0.07] py-4 pl-14 pr-5 print:break-inside-avoid">
      <Quote className="absolute left-4 top-4 h-6 w-6 rotate-180 fill-emerald-500/20 text-emerald-600 dark:text-emerald-400" aria-hidden />
      {children && (
        <blockquote className="space-y-2 text-[14px] font-semibold leading-relaxed text-foreground [&_b]:font-bold [&_b]:text-emerald-700 dark:[&_b]:text-emerald-400 [&>p:first-child]:before:content-['“'] [&>p:last-child]:after:content-['”']">
          {k ? <PitchText k={`pitch.${k}`}>{children}</PitchText> : children}
        </blockquote>
      )}
      {note && (
        <div className={`space-y-2 text-[13px] leading-relaxed text-muted-foreground [&_b]:text-foreground ${children ? "mt-3 border-t border-emerald-500/20 pt-3" : ""}`}>
          {k ? <PitchText k={`pitch.${k}.note`}>{note}</PitchText> : note}
        </div>
      )}
    </figure>
  )
}

/** The team's words in place of the report's once typed, a paragraph per blank line. */
function PitchText({ k, children }: { k: string; children: ReactNode }) {
  const typed = useFigures()?.[k]
  return (
    <Editable path={["edits", "text", k]} value={typed ?? textOf(children).trim()} kind="long" block>
      {typed ? typed.split(/\n\s*\n/).map((p, i) => <p key={i}>{p.trim()}</p>) : children}
    </Editable>
  )
}

/** The words a block of JSX shows, a blank line after each paragraph: to start an edit from. */
function textOf(node: ReactNode): string {
  if (node == null || typeof node === "boolean") return ""
  if (typeof node === "string" || typeof node === "number") return String(node)
  if (Array.isArray(node)) return node.map(textOf).join("")
  if (!isValidElement(node)) return ""
  const inner = textOf((node.props as { children?: ReactNode }).children)
  return node.type === "p" ? `${inner.trim()}\n\n` : inner
}
