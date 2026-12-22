"use client"

// Inline editing of a Google Maps audit's data, for the in-house team. While
// "Edit" is on, the report page wraps the report in <InlineEditProvider>, and
// every <Editable> in it draws its value with a dashed outline and turns into
// an input in place when clicked: Enter or clicking away saves, Esc cancels.
// Without the provider (other accounts, the shared link, the client report
// builder) an <Editable> is just its children, and the edit buttons render
// nothing. A save replaces the whole section the value sits in
// (PATCH /api/gbp-audit/:id/facts), and the page re-renders from the answer,
// so scores and checks follow every change. Paths starting "edits" override
// what the report works out (report-edits), "aiPlan" edit the AI plan.

import { Children, createContext, useContext, useRef, useState, type KeyboardEvent, type ReactNode } from "react"
import { Loader2, Plus, X } from "lucide-react"
import { api, ApiError } from "@/lib/api"
import { withPinInStep, type Facts, type GbpAuditResponse, type Grid } from "@/lib/gbp-audit"

/** Where a value lives in the facts, section first: ["business", "phone"], ["reviews", "items", 3, "text"]. */
export type Path = (string | number)[]
export type Save = (path: Path, value: unknown) => Promise<void>

const EditContext = createContext<Save | null>(null)
export const InlineEditProvider = EditContext.Provider
/** The save function while editing is on; null otherwise. */
export const useInlineEdit = () => useContext(EditContext)

/** The team's typed figures (GbpAuditResponse.edits.text), for every page that shows the report. */
const FigureContext = createContext<Record<string, string> | null | undefined>(null)
export const FigureProvider = FigureContext.Provider
export const useFigures = () => useContext(FigureContext)

/**
 * A figure the report works out (a count, a percentage, a line of text), shown
 * as the team typed it once they have. `text` is the worked-out figure as a
 * string, to start the edit from; clearing the typed one brings it back.
 * `k` names it in edits.text: keep it stable, a saved figure is found by it.
 */
export function Figure({ k, text, long = false, block = false, className = "", children }: { k: string; text: string | number | null | undefined; long?: boolean; block?: boolean; className?: string; children?: ReactNode }) {
  const typed = useContext(FigureContext)?.[k]
  return (
    <Editable path={["edits", "text", k]} value={typed ?? text} kind={long ? "long" : "text"} block={block} className={className}>
      {typed ?? children ?? text}
    </Editable>
  )
}

/**
 * The save for <InlineEditProvider> on a page showing audit `id` (the audit's
 * own page, the client report builder). Saves run one at a time, each from the
 * data the last one returned (`current`), so two quick edits to one section
 * can't undo each other; `show` gets each answer.
 */
export function useAuditSave(id: string | undefined, current: () => GbpAuditResponse | null | undefined, show: (res: GbpAuditResponse) => void): Save {
  const queue = useRef<Promise<unknown>>(Promise.resolve())
  return (path, value) => {
    const run = queue.current.then(async () => {
      const d = current()
      if (!id || !d?.facts) throw new Error("This audit has no data to edit.")
      const [section, ...rest] = path as [keyof Facts | "edits" | "aiPlan", ...Path]
      const base = `/api/gbp-audit/${id}`
      try {
        show(
          section === "edits"
            ? await api.patch<GbpAuditResponse>(`${base}/report-edits`, setIn(d.edits ?? {}, rest, value))
            : section === "aiPlan"
              ? await api.patch<GbpAuditResponse>(`${base}/ai-plan`, setIn(d.aiPlan, rest, value))
              : section === "grid" || section === "visibility"
                ? // The grid's centre point and the Maps results are one search: saved together, kept in step.
                  await api.patch<GbpAuditResponse>(`${base}/facts`, withPinInStep(d.facts, section, setIn(d.facts[section], rest, value) as Grid))
                : await api.patch<GbpAuditResponse>(`${base}/facts`, { [section]: setIn(d.facts[section], rest, value) }),
        )
      } catch (err) {
        throw new Error(explain(err))
      }
    })
    queue.current = run.catch(() => undefined)
    return run
  }
}

/** A copy of `obj` with the value at `path` replaced. */
export function setIn(obj: unknown, path: Path, value: unknown): unknown {
  if (path.length === 0) return value
  const [key, ...rest] = path
  if (Array.isArray(obj)) return obj.map((x, i) => (i === key ? setIn(x, rest, value) : x))
  const o = (obj ?? {}) as Record<string, unknown>
  return { ...o, [key!]: setIn(o[key as string], rest, value) }
}

type Kind = "text" | "long" | "number" | "date" | "lines" | "bool" | "tristate" | { options: readonly string[] }

const OUTLINE =
  "cursor-text rounded-[3px] outline-dashed outline-1 outline-offset-2 outline-brand/45 transition-colors hover:bg-brand/10 hover:outline-brand focus-visible:outline-solid focus-visible:outline-brand print:outline-none"
const INPUT =
  "rounded-[4px] border border-brand bg-background px-1 text-foreground shadow-xs outline-none ring-2 ring-brand/20 [font:inherit] disabled:opacity-60"

const isEmpty = (children: ReactNode) => Children.toArray(children).filter((c) => c !== "").length === 0
const toDraft = (kind: Kind, value: unknown): string =>
  value == null ? "" : kind === "lines" ? (value as string[]).join("\n") : kind === "date" ? String(value).slice(0, 10) : String(value)

/** The draft as the value to store; throws a message when it can't be one. */
function parse(kind: Kind, draft: string, required: boolean): unknown {
  const s = draft.trim()
  switch (kind) {
    case "number": {
      if (s === "") return required ? 0 : null
      const n = Number(s)
      if (!Number.isFinite(n)) throw new Error("Not a number")
      return n
    }
    case "date":
      return s === "" ? null : `${s}T00:00:00.000Z`
    case "lines":
      return draft
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean)
    case "bool":
      return s === "true"
    case "tristate":
      return s === "" ? null : s === "true"
    default:
      if (s === "" && required) throw new Error("Can't be empty")
      return typeof kind === "object" ? s : s === "" ? null : s
  }
}

/**
 * One value of the audit, editable in place while editing is on.
 * `children` is how the report shows it; `placeholder` stands in when that's empty.
 * `merge`, when given, turns the new value into what is saved at `path` (a date
 * that clears the "2 weeks ago" beside it).
 */
export function Editable({
  path,
  value,
  kind = "text",
  required = false,
  placeholder = "Add",
  block = false,
  className = "",
  merge,
  children,
}: {
  path: Path
  value: unknown
  kind?: Kind
  required?: boolean
  placeholder?: string
  /** A block element (a paragraph, a photo): edited in a full-width box. */
  block?: boolean
  className?: string
  merge?: (next: unknown) => unknown
  children?: ReactNode
}) {
  const save = useInlineEdit()
  const [draft, setDraft] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const cancelled = useRef(false)
  if (!save) return <>{children}</>

  const Tag = block ? "div" : "span"
  const initial = toDraft(kind, value)
  const open = () => {
    cancelled.current = false
    setError("")
    setDraft(initial)
  }
  const close = () => {
    setDraft(null)
    setError("")
  }
  const commit = async (next: string) => {
    if (cancelled.current || busy) return
    if (next === initial) return close()
    let parsed: unknown
    try {
      parsed = parse(kind, next, required)
    } catch (err) {
      return setError((err as Error).message)
    }
    setBusy(true)
    setError("")
    try {
      await save(path, merge ? merge(parsed) : parsed)
      setDraft(null)
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : "Couldn't save")
    } finally {
      setBusy(false)
    }
  }

  if (draft === null) {
    return (
      <Tag
        role="button"
        tabIndex={0}
        title="Click to edit"
        className={`${OUTLINE} ${block ? "block" : ""} ${className}`}
        onClick={(e) => {
          // Also keeps a link inside from opening.
          e.preventDefault()
          e.stopPropagation()
          open()
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault()
            open()
          }
        }}
      >
        {isEmpty(children) ? <span className="italic text-muted-foreground">{placeholder}</span> : children}
      </Tag>
    )
  }

  const keys = (e: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>, multiline: boolean) => {
    e.stopPropagation()
    if (e.key === "Escape") {
      cancelled.current = true
      close()
    } else if (e.key === "Enter" && (!multiline || e.metaKey || e.ctrlKey)) {
      e.preventDefault()
      void commit(draft)
    }
  }
  const select = (options: [string, string][]) => (
    <select
      autoFocus
      disabled={busy}
      className={`${INPUT} h-[1.9em] py-0`}
      value={draft}
      onChange={(e) => {
        setDraft(e.target.value)
        void commit(e.target.value)
      }}
      onBlur={() => !busy && close()}
      onKeyDown={(e) => keys(e, false)}
      onClick={(e) => e.stopPropagation()}
    >
      {options.map(([v, label]) => (
        <option key={v} value={v}>
          {label}
        </option>
      ))}
    </select>
  )

  let input: ReactNode
  if (kind === "bool") input = select([["true", "Yes"], ["false", "No"]])
  else if (kind === "tristate") input = select([["true", "Yes"], ["false", "No"], ["", "Unknown"]])
  else if (typeof kind === "object") input = select(kind.options.map((o) => [o, o]))
  else if (kind === "long" || kind === "lines" || block) {
    input = (
      <textarea
        autoFocus
        disabled={busy}
        className={`${INPUT} block w-full min-w-[16rem] resize-y py-0.5`}
        rows={Math.min(10, Math.max(kind === "lines" ? 3 : 2, draft.split("\n").length + 1, Math.ceil(draft.length / 70)))}
        value={draft}
        placeholder={kind === "lines" ? "One per line" : placeholder}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => void commit(draft)}
        onKeyDown={(e) => keys(e, true)}
        onClick={(e) => e.stopPropagation()}
      />
    )
  } else {
    input = (
      <input
        autoFocus
        disabled={busy}
        type={kind === "number" ? "number" : kind === "date" ? "date" : "text"}
        step="any"
        size={Math.max(6, draft.length + 2)}
        className={`${INPUT} max-w-full py-0`}
        value={draft}
        placeholder={placeholder}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => void commit(draft)}
        onKeyDown={(e) => keys(e, false)}
        onClick={(e) => e.stopPropagation()}
      />
    )
  }
  return (
    <Tag className={`${block ? "block w-full" : "inline-flex max-w-full flex-wrap items-center gap-1 align-middle"} ${className}`}>
      {input}
      {busy && <Loader2 className="inline h-3.5 w-3.5 shrink-0 animate-spin text-brand" aria-label="Saving" />}
      {error && <span className="text-xs font-normal text-red-500">{error}</span>}
    </Tag>
  )
}

/**
 * A button that only shows while editing: saves what `next` returns at `path`.
 * For adding and removing rows: pass the list with the row added, or without it.
 */
export function EditButton({ path, next, remove = false, label, className = "" }: { path: Path; next: () => unknown; remove?: boolean; label?: string; className?: string }) {
  const save = useInlineEdit()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  if (!save) return null
  const run = async (e: { preventDefault: () => void; stopPropagation: () => void }) => {
    e.preventDefault()
    e.stopPropagation()
    setBusy(true)
    setError("")
    try {
      await save(path, next())
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : "Couldn't save")
    } finally {
      setBusy(false)
    }
  }
  return (
    <span className={`inline-flex items-center gap-1 align-middle print:hidden ${className}`}>
      {remove ? (
        <button type="button" onClick={run} disabled={busy} title={label ?? "Remove"} aria-label={label ?? "Remove"} className="rounded p-0.5 text-muted-foreground hover:bg-red-500/10 hover:text-red-500 disabled:opacity-50">
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <X className="h-3.5 w-3.5" />}
        </button>
      ) : (
        <button
          type="button"
          onClick={run}
          disabled={busy}
          className="inline-flex items-center gap-1 rounded-[5px] border border-dashed border-brand/60 px-2 py-0.5 text-xs font-medium text-brand hover:bg-brand/10 disabled:opacity-50"
        >
          {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Plus className="h-3 w-3" />} {label ?? "Add"}
        </button>
      )}
      {error && <span className="text-xs text-red-500">{error}</span>}
    </span>
  )
}

/** A refused save in words: the server's message, with the fields a validation error names. */
export function explain(err: unknown): string {
  const issues = err instanceof ApiError ? (err.details as { issues?: { path: string; message: string }[] } | undefined)?.issues : undefined
  if (issues?.length) return `Not saved. ${issues.slice(0, 3).map((i) => `${i.path}: ${i.message}`).join("; ")}`
  return err instanceof Error && err.message ? err.message : "Couldn't save. Please try again."
}

/** The list without row `i`. */
export const without = <T,>(list: T[], i: number) => list.filter((_, j) => j !== i)
/** Today, as the date fields store it. */
export const today = () => `${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`
