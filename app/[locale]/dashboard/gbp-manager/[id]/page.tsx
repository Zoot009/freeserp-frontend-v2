"use client"

import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { useParams, useRouter, useSearchParams } from "next/navigation"
import { ArrowLeft, ExternalLink, Trash2 } from "lucide-react"
import { useAuth } from "@/lib/auth"
import { api, errorReason } from "@/lib/api"
import { LANGUAGE_LABEL, TABS, TAB_LABEL, bizPath, scoreTone, type Business, type Language, type Tab } from "@/lib/gbp-manager"
import { ErrorLine, Loading, btn } from "@/components/gbp-manager/ui"
import { OverviewTab } from "@/components/gbp-manager/overview-tab"
import { ReviewsTab } from "@/components/gbp-manager/reviews-tab"
import { PostsTab } from "@/components/gbp-manager/posts-tab"
import { PhotosTab } from "@/components/gbp-manager/photos-tab"
import { PerformanceTab } from "@/components/gbp-manager/performance-tab"
import { ProfileTab } from "@/components/gbp-manager/profile-tab"
import { KeywordsTab } from "@/components/gbp-manager/keywords-tab"

export default function GbpBusinessPage() {
  const params = useParams()
  const id = String(params.id ?? "")
  const router = useRouter()
  const search = useSearchParams()
  const { user, loading } = useAuth()
  const [business, setBusiness] = useState<Business | null>(null)
  const [error, setError] = useState("")
  const [language, setLanguage] = useState<Language>("en")
  const tab: Tab = (TABS as readonly string[]).includes(search.get("tab") ?? "") ? (search.get("tab") as Tab) : "overview"
  const go = useCallback((t: Tab) => router.replace(`/dashboard/gbp-manager/${id}?tab=${t}`, { scroll: false }), [router, id])

  const load = useCallback(() => {
    api.get<Business>(bizPath(id)).then(
      (b) => {
        setBusiness(b)
        setError("")
      },
      (e) => setError(errorReason(e, "This business couldn't be loaded.")),
    )
  }, [id])

  useEffect(() => {
    if (user?.inhouse && id) load()
  }, [user?.inhouse, id, load])

  const remove = async () => {
    if (!business || !confirm(`Remove ${business.name} from this page? Its stored reviews, scores and scheduled posts here are deleted. Nothing changes on Google.`)) return
    try {
      await api.delete(bizPath(business.id))
      router.push("/dashboard/gbp-manager")
    } catch (e) {
      setError(errorReason(e, "The business couldn't be removed."))
    }
  }

  if (loading) return null
  if (!user?.inhouse) {
    return (
      <div className="page">
        <p className="text-[13px] text-muted-foreground">This page isn&apos;t available for this account.</p>
      </div>
    )
  }

  return (
    <div className="page">
      <Link href="/dashboard/gbp-manager" className="mb-3 inline-flex items-center gap-1 text-[13px] text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-4 w-4" aria-hidden /> All businesses
      </Link>
      {!business ? (
        error ? <ErrorLine>{error}</ErrorLine> : <Loading />
      ) : (
        <>
          <div className="page-h">
            <div>
              <h1>{business.name}</h1>
              <div className="sub">
                {[business.category, business.city].filter(Boolean).join(" · ")}
                {business.lastAuditAt && (
                  <>
                    {" · "}Google Score <span className={`font-semibold ${scoreTone(business.googleScore)}`}>{business.googleScore}/100</span>
                  </>
                )}
                {business.rating ? ` · ${business.rating.toFixed(1)}★ from ${business.reviewCount} reviews` : ""}
                {business.account && ` · via ${business.account.googleEmail}`}
              </div>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <label className="flex items-center gap-1.5 text-[13px] text-muted-foreground">
                AI writes in
                <select value={language} onChange={(e) => setLanguage(e.target.value as Language)} className="h-9 rounded-xl border border-border bg-background px-2 text-[13px] text-foreground">
                  {(Object.keys(LANGUAGE_LABEL) as Language[]).map((l) => (
                    <option key={l} value={l}>
                      {LANGUAGE_LABEL[l]}
                    </option>
                  ))}
                </select>
              </label>
              <a href={`https://business.google.com/`} target="_blank" rel="noopener noreferrer" className={btn}>
                Google <ExternalLink className="h-3.5 w-3.5" aria-hidden />
              </a>
              <button type="button" onClick={remove} className={btn} aria-label="Remove this business">
                <Trash2 className="h-4 w-4" aria-hidden />
              </button>
            </div>
          </div>

          <ErrorLine>{error}</ErrorLine>

          <nav className="mb-4 flex gap-1 overflow-x-auto rounded-xl border border-border bg-card p-1 text-[13px]" aria-label="Sections">
            {TABS.map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => go(t)}
                aria-current={tab === t ? "page" : undefined}
                className={`shrink-0 rounded-lg px-3.5 py-1.5 font-medium transition-colors ${tab === t ? "bg-brand/10 text-brand" : "text-muted-foreground hover:text-foreground"}`}
              >
                {TAB_LABEL[t]}
              </button>
            ))}
          </nav>

          {tab === "overview" && <OverviewTab business={business} language={language} onChanged={load} go={go} />}
          {tab === "reviews" && <ReviewsTab business={business} language={language} onChanged={load} />}
          {tab === "posts" && <PostsTab business={business} language={language} />}
          {tab === "photos" && <PhotosTab business={business} />}
          {tab === "performance" && <PerformanceTab business={business} />}
          {tab === "profile" && <ProfileTab business={business} language={language} onChanged={load} />}
          {tab === "keywords" && <KeywordsTab business={business} />}
        </>
      )}
    </div>
  )
}
