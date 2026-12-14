"use client"

import { useEffect, useState } from "react"
import { useParams } from "next/navigation"
import Link from "next/link"
import { ArrowLeft, RefreshCw, RotateCcw, Save } from "lucide-react"
import { useAuth } from "@/lib/auth"
import { api, ApiError } from "@/lib/api"
import { explain as describe } from "@/components/gbp-audit/inline-edit"
import type { Facts, GbpAuditResponse } from "@/lib/gbp-audit"
import { Button } from "@/components/ui/button"
import { Alarm, Panel } from "@/components/gbp-audit/report"
import { changed, SECTIONS, SectionForm, type SectionKey } from "@/components/gbp-audit/edit-facts"
import { ConfirmDialog } from "@/components/dashboard/confirm-dialog"

/**
 * The in-house team's editor for a finished Google Maps audit: every section
 * of the data Google returned, one form each. The report, its shared link and
 * the client report builder all read what is saved here; the score and checks
 * are worked out again from it. Other accounts never see this page (and the
 * API answers them 404).
 */
export default function EditGoogleMapsAuditPage() {
  const { id } = useParams<{ id: string }>()
  const { user, loading } = useAuth()
  const [data, setData] = useState<GbpAuditResponse | null>(null)
  const [draft, setDraft] = useState<Facts | null>(null)
  const [section, setSection] = useState<SectionKey>("business")
  const [busy, setBusy] = useState<"save" | "reset" | null>(null)
  const [error, setError] = useState("")
  const [note, setNote] = useState("")
  const [confirmReset, setConfirmReset] = useState(false)

  useEffect(() => {
    if (loading || !user?.inhouse) return
    api
      .get<GbpAuditResponse>(`/api/gbp-audit/${id}`)
      .then((res) => {
        setData(res)
        setDraft(res.facts)
      })
      .catch((err) => setError(err instanceof ApiError && err.status === 404 ? "That audit doesn't exist, or belongs to another account." : describe(err)))
  }, [id, loading, user?.inhouse])

  const saved = data?.facts ?? null
  const dirty = (k: SectionKey) => !!draft && !!saved && changed(draft, saved, k)
  const anyDirty = SECTIONS.some((s) => dirty(s.key))

  // Leaving with unsaved edits asks first.
  useEffect(() => {
    if (!anyDirty) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener("beforeunload", warn)
    return () => window.removeEventListener("beforeunload", warn)
  }, [anyDirty])

  if (loading) return null
  if (!user?.inhouse) {
    return (
      <div className="page">
        <p className="text-[13px] text-muted-foreground">This page isn&apos;t available for this account.</p>
      </div>
    )
  }

  const back = (
    <Button asChild variant="ghost" size="sm" className="-ml-2 gap-1.5 text-[13px]">
      <Link href={`/dashboard/google-maps-audit/${id}`}>
        <ArrowLeft className="h-4 w-4" /> Back to the report
      </Link>
    </Button>
  )

  if (!data || !draft || !saved) {
    return (
      <div className="page space-y-4">
        {back}
        {error ? <Alarm>{error}</Alarm> : data ? <Alarm>Only a finished audit can be edited.</Alarm> : <RefreshCw className="mx-auto h-6 w-6 animate-spin text-primary" />}
      </div>
    )
  }

  const current = SECTIONS.find((s) => s.key === section)!
  const flash = (text: string) => {
    setNote(text)
    setTimeout(() => setNote(""), 2500)
  }

  const save = async () => {
    setBusy("save")
    setError("")
    try {
      const res = await api.patch<GbpAuditResponse>(`/api/gbp-audit/${id}/facts`, { [section]: draft[section] ?? null })
      setData(res)
      // Only this section takes the saved copy (the grid comes back with its numbers worked out); the others keep their edits.
      setDraft((d) => (d && res.facts ? { ...d, [section]: res.facts[section] } : res.facts))
      flash(`${current.label} saved. Score: ${res.report?.score ?? "–"}`)
    } catch (err) {
      setError(describe(err))
    } finally {
      setBusy(null)
    }
  }

  const reset = async () => {
    setBusy("reset")
    setError("")
    try {
      const res = await api.delete<GbpAuditResponse>(`/api/gbp-audit/${id}/facts`)
      setData(res)
      setDraft(res.facts)
      setConfirmReset(false)
      flash("Back to Google's data.")
    } catch (err) {
      setError(describe(err))
    } finally {
      setBusy(null)
    }
  }

  const edited = data.audit.editedAt
  return (
    <div className="page">
      <div className="mb-3">{back}</div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">All fields</h1>
          <p className="mt-1 text-[13px] text-muted-foreground">
            {saved.business.name} · score {data.report?.score ?? "–"}
            {edited ? ` · edited ${new Date(edited).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}` : " · as Google returned it"}
          </p>
        </div>
        {edited && (
          <Button type="button" variant="outline" size="sm" onClick={() => setConfirmReset(true)} disabled={busy !== null}>
            <RotateCcw className="h-3.5 w-3.5" /> Reset to Google&apos;s data
          </Button>
        )}
      </div>
      <p className="mt-3 max-w-3xl text-[13px] leading-relaxed text-muted-foreground">
        Every field the audit holds, including the ones the report doesn&apos;t show. For the ones it does, it&apos;s quicker to click them in the report
        (Edit data). What you save is what the report, its shared link and the client report builder show. Each section saves on its own.
      </p>

      <div className="mt-5 flex flex-wrap gap-1.5">
        {SECTIONS.map((s) => (
          <button
            key={s.key}
            type="button"
            onClick={() => setSection(s.key)}
            className={`rounded-full border px-3 py-1 text-[13px] ${s.key === section ? "border-brand bg-brand/10 font-medium text-foreground" : "border-border text-muted-foreground hover:text-foreground"}`}
          >
            {s.label}
            {dirty(s.key) && <span className="ml-1.5 inline-block h-1.5 w-1.5 rounded-full bg-amber-500 align-middle" title="Unsaved changes" />}
          </button>
        ))}
      </div>

      <div className="mt-4 space-y-4">
        {error && <Alarm>{error}</Alarm>}
        <Panel title={current.label}>
          <div className="space-y-4">
            {current.note && <p className="text-[13px] text-muted-foreground">{current.note}</p>}
            <SectionForm field={current.field} value={draft[section]} onChange={(v) => setDraft((d) => d && { ...d, [section]: v })} />
          </div>
        </Panel>
      </div>

      <div className="sticky bottom-0 z-10 -mx-1 mt-4 flex items-center gap-3 border-t border-border bg-background/95 px-1 py-3 backdrop-blur">
        <Button type="button" onClick={save} disabled={busy !== null || !dirty(section)}>
          <Save className="h-4 w-4" /> {busy === "save" ? "Saving…" : `Save ${current.label.toLowerCase()}`}
        </Button>
        {dirty(section) && (
          <Button type="button" variant="ghost" onClick={() => setDraft((d) => d && { ...d, [section]: saved[section] })} disabled={busy !== null}>
            Discard changes
          </Button>
        )}
        {note && <span className="text-[13px] text-muted-foreground">{note}</span>}
      </div>

      <ConfirmDialog
        open={confirmReset}
        title="Reset to Google's data?"
        body="Every edit to this audit is undone, in every section, including changes not saved yet. The report goes back to what the audit fetched."
        confirmLabel="Reset"
        danger
        busy={busy === "reset"}
        onConfirm={reset}
        onClose={() => setConfirmReset(false)}
      />
    </div>
  )
}
