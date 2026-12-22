"use client"

import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { GoogleOAuthProvider, useGoogleLogin } from "@react-oauth/google"
import { Inbox, Plus, Store, Trash2, X } from "lucide-react"
import { useAuth } from "@/lib/auth"
import { api, errorReason } from "@/lib/api"
import { BASE, day, scoreTone, type Business, type GoogleAccount, type GoogleLocation } from "@/lib/gbp-manager"
import { ErrorLine, Loading, Spin, btn, btnPrimary, card, input } from "@/components/gbp-manager/ui"

const BUSINESS_SCOPE = "https://www.googleapis.com/auth/business.manage"
const TH = "border-b border-border px-3 py-2 text-left text-xs font-medium text-muted-foreground"
const TD = "px-3 py-2.5 align-middle"

// The Google Cloud project approved for the Business Profile APIs (Dhanda AI's). Must match the backend's
// GBPM_GOOGLE_CLIENT_ID; unset = the site-wide client from the layout.
const GBPM_CLIENT_ID = process.env.NEXT_PUBLIC_GBPM_GOOGLE_CLIENT_ID

export default function GbpManagerPage() {
  return GBPM_CLIENT_ID ? (
    <GoogleOAuthProvider clientId={GBPM_CLIENT_ID}>
      <Manager />
    </GoogleOAuthProvider>
  ) : (
    <Manager />
  )
}

function Manager() {
  const { user, loading } = useAuth()
  const [accounts, setAccounts] = useState<GoogleAccount[] | null>(null)
  const [businesses, setBusinesses] = useState<Business[] | null>(null)
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const [adding, setAdding] = useState<GoogleAccount | null>(null)

  const load = useCallback(() => {
    setError("")
    Promise.all([api.get<GoogleAccount[]>(`${BASE}/accounts`), api.get<Business[]>(`${BASE}/businesses`)]).then(
      ([a, b]) => {
        setAccounts(a)
        setBusinesses(b)
      },
      (e) => {
        setError(errorReason(e, "The Business Profile Manager couldn't be loaded."))
        setAccounts([])
        setBusinesses([])
      },
    )
  }, [])

  useEffect(() => {
    if (user?.inhouse) load()
  }, [user?.inhouse, load])

  const connect = useGoogleLogin({
    flow: "auth-code",
    scope: BUSINESS_SCOPE,
    select_account: true,
    onSuccess: async ({ code }) => {
      setBusy(true)
      setError("")
      try {
        const r = await api.post<{ id: string; googleEmail: string }>(`${BASE}/accounts/connect`, { code })
        const fresh = await api.get<GoogleAccount[]>(`${BASE}/accounts`)
        setAccounts(fresh)
        setAdding(fresh.find((a) => a.id === r.id) ?? null)
      } catch (e) {
        setError(errorReason(e, "The Google account couldn't be connected."))
      } finally {
        setBusy(false)
      }
    },
    onError: () => setError("Google sign-in was cancelled or failed."),
  })

  const disconnect = async (a: GoogleAccount) => {
    if (!confirm(`Disconnect ${a.googleEmail}? Its ${a._count.businesses} business(es) are removed from this page. Nothing changes on Google.`)) return
    try {
      await api.delete(`${BASE}/accounts/${a.id}`)
      load()
    } catch (e) {
      setError(errorReason(e, "The account couldn't be disconnected."))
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
      <div className="page-h">
        <div>
          <h1 className="flex items-center gap-2">
            <Store className="h-6 w-6 text-brand" aria-hidden /> Business Profile Manager
          </h1>
          <div className="sub">
            Run clients&apos; Google Business Profiles from here: score and plan, reviews and AI replies, posts, photos, performance, profile details and keywords. For the in-house team only.
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          <Link href="/dashboard/gbp-manager/desk" className={btn + " h-10 px-4"}>
            <Inbox className="h-4 w-4" aria-hidden /> Review desk (no Google access)
          </Link>
          <button type="button" onClick={() => connect()} disabled={busy} className={btnPrimary + " h-10 px-4"}>
            {busy ? <Spin on /> : <Plus className="h-4 w-4" aria-hidden />} Connect Google account
          </button>
        </div>
      </div>

      <div className="mb-4">
        <ErrorLine>{error}</ErrorLine>
      </div>

      {adding && <AddBusiness account={adding} onClose={() => setAdding(null)} onAdded={load} />}

      <section className={card + " mb-4"}>
        <h2 className="mb-2 text-[15px] font-semibold">Google accounts</h2>
        {!accounts ? (
          <Loading />
        ) : accounts.length === 0 ? (
          <p className="text-[13px] text-muted-foreground">
            None yet. Connect the Google account that owns or manages the clients&apos; Business Profiles (an agency account sees all of them).
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {accounts.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center gap-3 py-2.5 text-[13px]">
                <span className="font-medium">{a.googleEmail}</span>
                <span className="text-muted-foreground">
                  {a._count.businesses} business{a._count.businesses === 1 ? "" : "es"} · since {day(a.createdAt)}
                </span>
                <span className="ml-auto flex gap-2">
                  <button type="button" className={btn} onClick={() => setAdding(a)}>
                    <Plus className="h-4 w-4" aria-hidden /> Add business
                  </button>
                  <button type="button" className={btn} onClick={() => disconnect(a)} aria-label={`Disconnect ${a.googleEmail}`}>
                    <Trash2 className="h-4 w-4" aria-hidden />
                  </button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-2xl border border-border bg-card">
        <h2 className="px-4 pt-4 text-[15px] font-semibold">Businesses</h2>
        {!businesses ? (
          <div className="px-4 pb-3">
            <Loading />
          </div>
        ) : businesses.length === 0 ? (
          <p className="px-4 py-3 text-[13px] text-muted-foreground">No businesses yet. Connect a Google account, then add its businesses.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="mt-2 w-full min-w-[720px] border-collapse text-[13px]">
              <thead>
                <tr>
                  <th className={TH}>Business</th>
                  <th className={TH}>Category</th>
                  <th className={TH}>Google Score</th>
                  <th className={TH}>Rating</th>
                  <th className={TH}>Google account</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {businesses.map((b) => (
                  <tr key={b.id} className="hover:bg-muted/40">
                    <td className={TD}>
                      <Link href={`/dashboard/gbp-manager/${b.id}`} className="font-medium hover:text-brand hover:underline">
                        {b.name}
                      </Link>
                      {b.city && <div className="text-xs text-muted-foreground">{b.city}</div>}
                    </td>
                    <td className={TD}>{b.category || "—"}</td>
                    <td className={`${TD} font-semibold ${b.lastAuditAt ? scoreTone(b.googleScore) : "text-muted-foreground"}`}>{b.lastAuditAt ? `${b.googleScore}/100` : "—"}</td>
                    <td className={TD}>{b.rating ? `${b.rating.toFixed(1)}★ (${b.reviewCount})` : "—"}</td>
                    <td className={`${TD} text-muted-foreground`}>{b.account?.googleEmail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}

/** The businesses on one Google account, searchable and paged; one click connects one. */
function AddBusiness({ account, onClose, onAdded }: { account: GoogleAccount; onClose: () => void; onAdded: () => void }) {
  const [q, setQ] = useState("")
  const [items, setItems] = useState<GoogleLocation[] | null>(null)
  const [next, setNext] = useState<string | null>(null)
  const [error, setError] = useState("")
  const [busy, setBusy] = useState<string | null>(null)
  const [more, setMore] = useState(false)

  const fetchPage = useCallback(
    (search: string, cursor?: string) =>
      api.get<{ items: GoogleLocation[]; next: string | null }>(`${BASE}/accounts/${account.id}/locations`, { query: { q: search || undefined, cursor } }),
    [account.id],
  )

  useEffect(() => {
    let live = true
    setItems(null)
    setError("")
    const t = setTimeout(() => {
      fetchPage(q).then(
        (r) => {
          if (!live) return
          setItems(r.items)
          setNext(r.next)
        },
        (e) => {
          if (!live) return
          setError(errorReason(e, "Google's list of businesses couldn't be loaded."))
          setItems([])
        },
      )
    }, 350)
    return () => {
      live = false
      clearTimeout(t)
    }
  }, [q, fetchPage])

  const loadMore = async () => {
    if (!next) return
    setMore(true)
    try {
      const r = await fetchPage(q, next)
      setItems((old) => [...(old ?? []), ...r.items.filter((l) => !old?.some((o) => o.googleLocation === l.googleLocation))])
      setNext(r.next)
    } catch (e) {
      setError(errorReason(e, "More businesses couldn't be loaded."))
    } finally {
      setMore(false)
    }
  }

  const add = async (l: GoogleLocation) => {
    setBusy(l.googleLocation)
    setError("")
    try {
      await api.post(`${BASE}/businesses`, { accountId: account.id, googleAccount: l.googleAccount, googleLocation: l.googleLocation })
      setItems((old) => old?.map((o) => (o.googleLocation === l.googleLocation ? { ...o, connected: true } : o)) ?? null)
      onAdded()
    } catch (e) {
      setError(errorReason(e, "This business couldn't be added."))
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4 sm:items-center" role="dialog" aria-modal aria-label="Add a business">
      <div className="w-full max-w-xl rounded-2xl border border-border bg-card p-5 shadow-xl">
        <div className="mb-3 flex items-start justify-between gap-3">
          <div>
            <h2 className="text-[15px] font-semibold">Add a business</h2>
            <p className="text-[13px] text-muted-foreground">Businesses {account.googleEmail} manages on Google.</p>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1 text-muted-foreground hover:bg-muted" aria-label="Close">
            <X className="h-5 w-5" />
          </button>
        </div>
        <input className={input} placeholder="Search by name" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
        <div className="mt-3 max-h-[55vh] overflow-y-auto">
          <ErrorLine>{error}</ErrorLine>
          {!items ? (
            <Loading>Asking Google…</Loading>
          ) : items.length === 0 ? (
            !error && <p className="py-2 text-[13px] text-muted-foreground">No businesses found on this Google account.</p>
          ) : (
            <ul className="divide-y divide-border">
              {items.map((l) => (
                <li key={l.googleLocation} className="flex items-center gap-3 py-2.5 text-[13px]">
                  <div className="min-w-0 flex-1">
                    <div className="font-medium">{l.name}</div>
                    <div className="truncate text-xs text-muted-foreground">
                      {[l.category, l.address].filter(Boolean).join(" · ")}
                      {!l.verified && " · Not verified: replies, posts and edits won't work"}
                    </div>
                  </div>
                  {l.connected ? (
                    <span className="text-xs font-medium text-emerald-600">Added</span>
                  ) : (
                    <button type="button" className={btn} disabled={!!busy} onClick={() => add(l)}>
                      <Spin on={busy === l.googleLocation} /> Add
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {next && items && (
            <button type="button" className={btn + " mt-2 w-full"} onClick={loadMore} disabled={more}>
              <Spin on={more} /> Show more
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
