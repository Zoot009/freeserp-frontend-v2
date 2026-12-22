"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { Trash2, Upload } from "lucide-react"
import { api, errorReason } from "@/lib/api"
import { CATEGORY_LABEL, PHOTO_CATEGORIES, bizPath, day, isBlurry, type Business, type Photo, type PhotoCategory } from "@/lib/gbp-manager"
import { ErrorLine, Loading, Spin, btnPrimary, card, h2 } from "./ui"

export function PhotosTab({ business }: { business: Business }) {
  const [data, setData] = useState<{ totalOnGoogle: number; photos: Photo[] } | null>(null)
  const [error, setError] = useState("")
  const [category, setCategory] = useState<PhotoCategory>("EXTERIOR")
  const [uploading, setUploading] = useState(false)
  const [blurryOnly, setBlurryOnly] = useState(false)
  const file = useRef<HTMLInputElement>(null)

  const load = useCallback(() => {
    api.get<{ totalOnGoogle: number; photos: Photo[] }>(bizPath(business.id, "/photos")).then(setData, (e) => {
      setError(errorReason(e, "The photos couldn't be loaded."))
      setData({ totalOnGoogle: 0, photos: [] })
    })
  }, [business.id])

  useEffect(load, [load])

  const upload = async (files: FileList | null) => {
    if (!files?.length) return
    setUploading(true)
    setError("")
    try {
      for (const f of Array.from(files)) {
        if (!["image/jpeg", "image/png"].includes(f.type)) throw new Error(`${f.name}: Google accepts JPEG and PNG photos only.`)
        const added = await api.post<Photo>(bizPath(business.id, "/photos"), f, { query: { category }, headers: { "Content-Type": f.type } })
        setData((d) => d && { totalOnGoogle: d.totalOnGoogle + 1, photos: [added, ...d.photos] })
      }
    } catch (e) {
      setError(errorReason(e, "The photo couldn't be uploaded."))
    } finally {
      setUploading(false)
      if (file.current) file.current.value = ""
    }
  }

  const remove = async (p: Photo) => {
    if (!confirm("Delete this photo from the Google profile?")) return
    try {
      await api.delete(bizPath(business.id, `/photos/${encodeURIComponent(p.id)}`))
      setData((d) => d && { totalOnGoogle: d.totalOnGoogle - 1, photos: d.photos.filter((x) => x.id !== p.id) })
    } catch (e) {
      setError(errorReason(e, "The photo couldn't be deleted."))
    }
  }

  const blurry = data?.photos.filter(isBlurry) ?? []
  const shown = blurryOnly ? blurry : (data?.photos ?? [])

  return (
    <div className="space-y-4">
      <section className={card + " flex flex-wrap items-center gap-3"}>
        <div>
          <h2 className={h2}>Photos</h2>
          <p className="text-[13px] text-muted-foreground">
            {data ? `${data.totalOnGoogle} on Google` : "…"}
            {blurry.length > 0 && (
              <>
                {" · "}
                <button type="button" className="font-medium text-amber-600 hover:underline" onClick={() => setBlurryOnly((b) => !b)}>
                  {blurryOnly ? "Show all" : `${blurry.length} blurry (under 720 px)`}
                </button>
              </>
            )}
          </p>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <select className="h-9 rounded-xl border border-border bg-background px-2 text-[13px]" value={category} onChange={(e) => setCategory(e.target.value as PhotoCategory)} aria-label="Photo category">
            {PHOTO_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {CATEGORY_LABEL[c]}
              </option>
            ))}
          </select>
          <input ref={file} type="file" accept="image/jpeg,image/png" multiple hidden onChange={(e) => upload(e.target.files)} />
          <button type="button" className={btnPrimary} onClick={() => file.current?.click()} disabled={uploading}>
            {uploading ? <Spin on /> : <Upload className="h-4 w-4" aria-hidden />} Upload photo
          </button>
        </div>
      </section>
      <ErrorLine>{error}</ErrorLine>
      {!data ? (
        <Loading>Reading photos from Google…</Loading>
      ) : shown.length === 0 ? (
        <p className="text-[13px] text-muted-foreground">No photos yet. JPEG or PNG, at least 10 KB; 720 px or more on each side looks sharp.</p>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {shown.map((p) => (
            <figure key={p.id} className="group relative overflow-hidden rounded-xl border border-border bg-muted">
              {p.thumb ? (
                <a href={p.uri ?? p.thumb} target="_blank" rel="noopener noreferrer">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p.thumb} alt={p.caption} className="aspect-square w-full object-cover" referrerPolicy="no-referrer" loading="lazy" />
                </a>
              ) : (
                <div className="flex aspect-square items-center justify-center text-xs text-muted-foreground">Processing…</div>
              )}
              <figcaption className="flex items-center gap-1 px-2 py-1.5 text-xs">
                <span className="truncate">{p.caption}</span>
                {p.status === "IN_REVIEW" && <span className="text-muted-foreground">· in review</span>}
                {isBlurry(p) && <span className="text-amber-600">· blurry</span>}
                <span className="ml-auto text-muted-foreground">{day(p.createdAt)}</span>
              </figcaption>
              <button type="button" onClick={() => remove(p)} aria-label="Delete photo" className="absolute right-1.5 top-1.5 rounded-lg bg-black/60 p-1.5 text-white opacity-0 transition-opacity focus:opacity-100 group-hover:opacity-100">
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </figure>
          ))}
        </div>
      )}
    </div>
  )
}
