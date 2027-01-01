"use client"

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react"
import Link from "next/link"
import { GoogleOAuthProvider, useGoogleLogin } from "@react-oauth/google"
import { ExternalLink, Inbox, Pencil, Plus, Store, Trash2, X } from "lucide-react"
import { useAuth } from "@/lib/auth"
import { api, errorReason } from "@/lib/api"
import { BASE, day, scoreTone, type Business, type Client, type GoogleAccount, type GoogleLocation } from "@/lib/gbp-manager"
import { ErrorLine, Loading, Spin, btn, btnPrimary, card, input, label } from "@/components/gbp-manager/ui"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"

const BUSINESS_SCOPE = "https://www.googleapis.com/auth/business.manage"
const TH = "border-b border-border px-3 py-2 text-left text-xs font-medium text-muted-foreground"
const TD = "px-3 py-2.5 align-middle"
/** Businesses drawn at a time; more as the table is scrolled to its end. */
const PAGE = 25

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
  const [clients, setClients] = useState<Client[]>([])
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const [adding, setAdding] = useState<GoogleAccount | null>(null)
  const [editing, setEditing] = useState<Client | "new" | null>(null)
  const [picking, setPicking] = useState<Business | null>(null)
  const [unseen, setUnseen] = useState(0)
  const [shown, setShown] = useState(PAGE)
  const end = useRef<HTMLDivElement>(null)

  const load = useCallback(() => {
    setError("")
    Promise.all([api.get<GoogleAccount[]>(`${BASE}/accounts`), api.get<Business[]>(`${BASE}/businesses`), api.get<Client[]>(`${BASE}/clients`)]).then(
      ([a, b, c]) => {
        setAccounts(a)
        setBusinesses(b)
        setClients(c)
      },
      (e) => {
        setError(errorReason(e, "The Business Profile Manager couldn't be loaded."))
        setAccounts([])
        setBusinesses([])
      },
    )
    // The badge is extra: if it can't be read, the button just has none.
    api.get<{ count: number }>(`${BASE}/desk/unseen`).then((r) => setUnseen(r.count), () => setUnseen(0))
  }, [])

  // Lazy loading: the next PAGE businesses once the end of the table scrolls into view.
  const total = businesses?.length ?? 0
  useEffect(() => {
    const el = end.current
    if (!el || shown >= total) return
    const io = new IntersectionObserver(([e]) => e?.isIntersecting && setShown((n) => n + PAGE), { rootMargin: "300px" })
    io.observe(el)
    return () => io.disconnect()
  }, [shown, total])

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
          <Link href="/dashboard/gbp-manager/desk" className={btn + " relative h-10 px-4"}>
            <Inbox className="h-4 w-4" aria-hidden /> Review desk (no Google access)
            {unseen > 0 && (
              <span
                className="absolute -right-2 -top-2 flex h-5 min-w-5 items-center justify-center rounded-full bg-red-600 px-1.5 text-[11px] font-semibold text-white"
                title={`${unseen} new review${unseen === 1 ? "" : "s"} or Google post${unseen === 1 ? "" : "s"} not dealt with yet`}
              >
                {unseen > 99 ? "99+" : unseen}
                <span className="sr-only"> new</span>
              </span>
            )}
          </Link>
          <button type="button" onClick={() => connect()} disabled={busy} className={btnPrimary + " h-10 px-4"}>
            {busy ? <Spin on /> : <Plus className="h-4 w-4" aria-hidden />} Connect Google account
          </button>
        </div>
      </div>

      <div className="mb-4">
        <ErrorLine>{error}</ErrorLine>
      </div>

      {adding && <AddBusiness account={adding} clients={clients} onClose={() => setAdding(null)} onAdded={load} />}
      {editing && <ClientDialog client={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={load} />}
      {picking && <PickClientDialog business={picking} clients={clients} onClose={() => setPicking(null)} onSaved={load} />}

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

      <section className={card + " mb-4"}>
        <div className="mb-2 flex items-center justify-between gap-3">
          <h2 className="text-[15px] font-semibold">Clients</h2>
          <button type="button" className={btn} onClick={() => setEditing("new")}>
            <Plus className="h-4 w-4" aria-hidden /> Add client
          </button>
        </div>
        {clients.length === 0 ? (
          <p className="text-[13px] text-muted-foreground">None yet. Add one here, or when you add a business. One client can own several businesses.</p>
        ) : (
          <ul className="divide-y divide-border">
            {clients.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-3 py-2.5 text-[13px]">
                <span className="font-medium">{c.name}</span>
                <span className="text-muted-foreground">
                  {c._count.businesses} business{c._count.businesses === 1 ? "" : "es"}
                </span>
                <span className="ml-auto flex gap-2">
                  {c.fiverrUrl && (
                    <a href={c.fiverrUrl} target="_blank" rel="noreferrer" className={btn}>
                      <ExternalLink className="h-4 w-4" aria-hidden /> Fiverr
                    </a>
                  )}
                  <button type="button" className={btn + " px-2.5"} onClick={() => setEditing(c)} aria-label={`Edit ${c.name}`}>
                    <Pencil className="h-4 w-4" aria-hidden />
                  </button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-2xl border border-border bg-card">
        <h2 className="flex items-baseline gap-2 px-4 pt-4 text-[15px] font-semibold">
          Businesses
          {total > 0 && <span className="text-xs font-normal text-muted-foreground">Showing {Math.min(shown, total)} of {total}</span>}
        </h2>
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
                  <th className={TH}>Client</th>
                  <th className={TH}>Category</th>
                  <th className={TH}>Google Score</th>
                  <th className={TH}>Rating</th>
                  <th className={TH}>Google account</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {businesses.slice(0, shown).map((b) => (
                  <tr key={b.id} className="hover:bg-muted/40">
                    <td className={TD}>
                      <Link href={`/dashboard/gbp-manager/${b.id}`} className="font-medium hover:text-brand hover:underline">
                        {b.name}
                      </Link>
                      {b.city && <div className="text-xs text-muted-foreground">{b.city}</div>}
                    </td>
                    <td className={TD}>
                      <span className="flex items-center gap-1.5">
                        {b.client ? <span className="max-w-[160px] truncate font-medium">{b.client.name}</span> : <span className="text-muted-foreground">No client</span>}
                        <button type="button" onClick={() => setPicking(b)} className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground" aria-label={`Change the client of ${b.name}`}>
                          <Pencil className="h-3.5 w-3.5" aria-hidden />
                        </button>
                        {b.client?.fiverrUrl && (
                          <a href={b.client.fiverrUrl} target="_blank" rel="noreferrer" className="text-brand" aria-label={`${b.client.name} on Fiverr`}>
                            <ExternalLink className="h-4 w-4" aria-hidden />
                          </a>
                        )}
                      </span>
                    </td>
                    <td className={TD}>{b.category || "—"}</td>
                    <td className={`${TD} font-semibold ${b.lastAuditAt ? scoreTone(b.googleScore) : "text-muted-foreground"}`}>{b.lastAuditAt ? `${b.googleScore}/100` : "—"}</td>
                    <td className={TD}>{b.rating ? `${b.rating.toFixed(1)}★ (${b.reviewCount})` : "—"}</td>
                    <td className={`${TD} text-muted-foreground`}>{b.account?.googleEmail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {shown < total && (
              <div ref={end} className="px-4 py-3">
                <Loading>Loading more businesses…</Loading>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  )
}

/** Add a client, or change one's name or Fiverr link. */
function ClientDialog({ client, onClose, onSaved }: { client: Client | null; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(client?.name ?? "")
  const [fiverrUrl, setFiverrUrl] = useState(client?.fiverrUrl ?? "")
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)

  const save = async (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return setError("Enter the client's name.")
    setBusy(true)
    setError("")
    try {
      const body = { name: name.trim().slice(0, 80), fiverrUrl: fiverrUrl.trim() }
      if (client) await api.patch(`${BASE}/clients/${client.id}`, body)
      else await api.post(`${BASE}/clients`, body)
      onSaved()
      onClose()
    } catch (err) {
      setError(errorReason(err, "The client couldn't be saved."))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={save} noValidate>
          <DialogHeader>
            <DialogTitle>{client ? "Edit client" : "Add client"}</DialogTitle>
            <DialogDescription>One client can own several businesses. The name shows on the review desk too.</DialogDescription>
          </DialogHeader>
          <div className="my-4 grid gap-3">
            <div>
              <label htmlFor="client-name" className={label}>
                Client name
              </label>
              <input id="client-name" className={input} value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="e.g. Delta Express (Rahul)" autoFocus />
            </div>
            <div>
              <label htmlFor="client-fiverr" className={label}>
                Fiverr link (optional)
              </label>
              <input id="client-fiverr" className={input} value={fiverrUrl} onChange={(e) => setFiverrUrl(e.target.value)} maxLength={500} placeholder="https://www.fiverr.com/…" />
            </div>
            <ErrorLine>{error}</ErrorLine>
          </div>
          <DialogFooter>
            <button type="button" className={btn} onClick={onClose} disabled={busy}>
              Cancel
            </button>
            <button type="submit" className={btnPrimary + " px-4"} disabled={busy}>
              <Spin on={busy} /> {client ? "Save" : "Add client"}
            </button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** Pick a business's client: search the clients, or add a new one and give it the business in one go. */
function PickClientDialog({ business, clients, onClose, onSaved }: { business: Business; clients: Client[]; onClose: () => void; onSaved: () => void }) {
  const [q, setQ] = useState("")
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState("")
  const [fiverrUrl, setFiverrUrl] = useState("")
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const needle = q.trim().toLowerCase()
  const shown = needle ? clients.filter((c) => c.name.toLowerCase().includes(needle)) : clients

  const assign = async (clientId: string | null) => {
    setBusy(true)
    setError("")
    try {
      await api.patch(`${BASE}/businesses/${business.id}/client`, { clientId })
      onSaved()
      onClose()
    } catch (err) {
      setError(errorReason(err, "The client couldn't be changed."))
      setBusy(false)
    }
  }

  const addAndAssign = async (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return setError("Enter the client's name.")
    setBusy(true)
    setError("")
    try {
      const c = await api.post<Client>(`${BASE}/clients`, { name: name.trim().slice(0, 80), fiverrUrl: fiverrUrl.trim() })
      await assign(c.id)
    } catch (err) {
      setError(errorReason(err, "The client couldn't be saved."))
      setBusy(false)
    }
  }

  const row = "flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[13px] hover:bg-muted disabled:opacity-50"

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Client of {business.name}</DialogTitle>
          <DialogDescription>With a client, the business shows on the review desk under the client&apos;s name.</DialogDescription>
        </DialogHeader>
        {adding ? (
          <form onSubmit={addAndAssign} noValidate className="grid gap-3">
            <div>
              <label htmlFor="pick-name" className={label}>
                Client name
              </label>
              <input id="pick-name" className={input} value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoFocus />
            </div>
            <div>
              <label htmlFor="pick-fiverr" className={label}>
                Fiverr link (optional)
              </label>
              <input id="pick-fiverr" className={input} value={fiverrUrl} onChange={(e) => setFiverrUrl(e.target.value)} maxLength={500} placeholder="https://www.fiverr.com/…" />
            </div>
            <ErrorLine>{error}</ErrorLine>
            <DialogFooter>
              <button type="button" className={btn} onClick={() => setAdding(false)} disabled={busy}>
                Back
              </button>
              <button type="submit" className={btnPrimary + " px-4"} disabled={busy}>
                <Spin on={busy} /> Add and assign
              </button>
            </DialogFooter>
          </form>
        ) : (
          <div className="grid gap-2">
            <input className={input} placeholder="Search clients" value={q} onChange={(e) => setQ(e.target.value)} autoFocus aria-label="Search clients" />
            <ErrorLine>{error}</ErrorLine>
            <div className="max-h-[45vh] overflow-y-auto">
              {business.clientId && (
                <button type="button" className={row + " text-muted-foreground"} onClick={() => assign(null)} disabled={busy}>
                  <X className="h-4 w-4" aria-hidden /> No client
                </button>
              )}
              {shown.map((c) => (
                <button type="button" key={c.id} className={row} onClick={() => assign(c.id)} disabled={busy || c.id === business.clientId}>
                  <span className="min-w-0 flex-1 truncate font-medium">{c.name}</span>
                  <span className="text-xs text-muted-foreground">{c.id === business.clientId ? "Current" : `${c._count.businesses} business${c._count.businesses === 1 ? "" : "es"}`}</span>
                </button>
              ))}
              {shown.length === 0 && <p className="px-2.5 py-2 text-[13px] text-muted-foreground">{clients.length ? "No client matches." : "No clients yet."}</p>}
            </div>
            <button
              type="button"
              className={btn + " justify-center"}
              onClick={() => {
                setName(q.trim())
                setAdding(true)
              }}
              disabled={busy}
            >
              <Plus className="h-4 w-4" aria-hidden /> New client
            </button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}

/** The businesses on one Google account, searchable and paged; one click connects one, or tick several and add them in one go. */
function AddBusiness({ account, clients, onClose, onAdded }: { account: GoogleAccount; clients: Client[]; onClose: () => void; onAdded: () => void }) {
  const [q, setQ] = useState("")
  const [items, setItems] = useState<GoogleLocation[] | null>(null)
  const [next, setNext] = useState<string | null>(null)
  const [error, setError] = useState("")
  const [busy, setBusy] = useState<string | null>(null)
  const [more, setMore] = useState(false)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  // The client the added businesses go under: "" none, "new" one typed in below, else a client's id.
  const [clientId, setClientId] = useState("")
  const [newName, setNewName] = useState("")
  const [newFiverr, setNewFiverr] = useState("")
  // Bumped when the search changes or the dialog closes, so pages still loading for the old list are dropped.
  const run = useRef(0)

  const fetchPage = useCallback(
    (search: string, cursor?: string) =>
      api.get<{ items: GoogleLocation[]; next: string | null }>(`${BASE}/accounts/${account.id}/locations`, { query: { q: search || undefined, cursor } }),
    [account.id],
  )

  useEffect(() => {
    const mine = ++run.current
    setItems(null)
    setNext(null)
    setMore(false)
    setPicked(new Set())
    setError("")
    const t = setTimeout(() => {
      fetchPage(q).then(
        (r) => {
          if (run.current !== mine) return
          setItems(r.items)
          setNext(r.next)
        },
        (e) => {
          if (run.current !== mine) return
          setError(errorReason(e, "Google's list of businesses couldn't be loaded."))
          setItems([])
        },
      )
    }, 350)
    return () => {
      run.current++
      clearTimeout(t)
    }
  }, [q, fetchPage])

  /** The next page; or, to select everything, every page left, ticking each page's businesses as it arrives. */
  const loadMore = async (selectAll = false) => {
    const mine = run.current
    setMore(true)
    setError("")
    try {
      for (let cursor = next; cursor; ) {
        const r = await fetchPage(q, cursor)
        if (run.current !== mine) return
        setItems((old) => [...(old ?? []), ...r.items.filter((l) => !old?.some((o) => o.googleLocation === l.googleLocation))])
        setNext(r.next)
        if (!selectAll) break
        setPicked((old) => new Set([...old, ...r.items.filter((l) => !l.connected).map((l) => l.googleLocation)]))
        cursor = r.next
      }
    } catch (e) {
      if (run.current === mine) setError(errorReason(e, selectAll ? "Not every business could be loaded. Select all again to carry on." : "More businesses couldn't be loaded."))
    } finally {
      if (run.current === mine) setMore(false)
    }
  }

  // The chosen client's id, saving a new one first (once: it then stays picked); null when it couldn't be saved.
  const clientFor = async (): Promise<string | undefined | null> => {
    if (clientId !== "new") return clientId || undefined
    if (!newName.trim()) {
      setError("Enter the new client's name, or pick No client.")
      return null
    }
    try {
      const c = await api.post<Client>(`${BASE}/clients`, { name: newName.trim().slice(0, 80), fiverrUrl: newFiverr.trim() })
      setClientId(c.id)
      onAdded()
      return c.id
    } catch (e) {
      setError(errorReason(e, "The client couldn't be saved."))
      return null
    }
  }

  // Connects one business; false (with the reason shown) when it fails.
  const connectOne = async (l: GoogleLocation, client: string | undefined) => {
    try {
      await api.post(`${BASE}/businesses`, { accountId: account.id, googleAccount: l.googleAccount, googleLocation: l.googleLocation, clientId: client })
      setItems((old) => old?.map((o) => (o.googleLocation === l.googleLocation ? { ...o, connected: true } : o)) ?? null)
      setPicked((old) => {
        const n = new Set(old)
        n.delete(l.googleLocation)
        return n
      })
      return true
    } catch (e) {
      setError(errorReason(e, `${l.name} couldn't be added.`))
      return false
    }
  }

  const add = async (l: GoogleLocation) => {
    setBusy(l.googleLocation)
    setError("")
    const client = await clientFor()
    if (client !== null && (await connectOne(l, client))) onAdded()
    setBusy(null)
  }

  // One after another, so a failure names its business and the rest still go in.
  const addPicked = async () => {
    setBusy("picked")
    setError("")
    const client = await clientFor()
    if (client !== null) {
      for (const l of items?.filter((o) => picked.has(o.googleLocation)) ?? []) await connectOne(l, client)
      onAdded()
    }
    setBusy(null)
  }

  const open = items?.filter((l) => !l.connected) ?? []
  const allPicked = !next && open.length > 0 && open.every((l) => picked.has(l.googleLocation))
  const toggleAll = () => {
    if (allPicked) return setPicked(new Set())
    setPicked(new Set(open.map((l) => l.googleLocation)))
    void loadMore(true)
  }
  const toggle = (id: string) =>
    setPicked((old) => {
      const n = new Set(old)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex max-h-[calc(100dvh-2rem)] flex-col gap-3 sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Add a business</DialogTitle>
          <DialogDescription>Businesses {account.googleEmail} manages on Google.</DialogDescription>
        </DialogHeader>
        <div className="rounded-xl border border-border p-3">
          <label htmlFor="add-client" className={label}>
            Client (owns the businesses you add)
          </label>
          <select id="add-client" value={clientId} onChange={(e) => setClientId(e.target.value)} disabled={!!busy} className={input}>
            <option value="">No client</option>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
            <option value="new">+ New client…</option>
          </select>
          {clientId === "new" && (
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              <input className={input} placeholder="Client name" value={newName} onChange={(e) => setNewName(e.target.value)} maxLength={80} aria-label="New client name" />
              <input className={input} placeholder="Fiverr link (optional)" value={newFiverr} onChange={(e) => setNewFiverr(e.target.value)} maxLength={500} aria-label="New client's Fiverr link" />
            </div>
          )}
        </div>
        <input className={input + " shrink-0"} placeholder="Search by name" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
        <ErrorLine>{error}</ErrorLine>
        <div className="min-h-24 flex-1 overflow-y-auto">
          {!items ? (
            <Loading>Asking Google…</Loading>
          ) : items.length === 0 ? (
            !error && <p className="py-2 text-[13px] text-muted-foreground">No businesses found on this Google account.</p>
          ) : (
            <ul className="divide-y divide-border">
              {(open.length > 1 || next) && (
                <li className="py-2 text-[13px]">
                  <label className="flex cursor-pointer items-center gap-3 font-medium">
                    <input
                      type="checkbox"
                      className="h-4 w-4"
                      checked={allPicked}
                      disabled={!!busy || more}
                      onChange={toggleAll}
                    />
                    {q.trim() ? "Select all matches" : "Select all businesses"}
                    {more && <span className="font-normal text-muted-foreground">Loading… {items.length} so far</span>}
                  </label>
                </li>
              )}
              {items.map((l) => (
                <li key={l.googleLocation} className="flex items-center gap-3 py-2.5 text-[13px]">
                  {l.connected ? (
                    <span className="w-4 shrink-0" />
                  ) : (
                    <input
                      type="checkbox"
                      className="h-4 w-4 shrink-0"
                      checked={picked.has(l.googleLocation)}
                      disabled={!!busy}
                      onChange={() => toggle(l.googleLocation)}
                      aria-label={`Select ${l.name}`}
                    />
                  )}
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
            <button type="button" className={btn + " mt-2 w-full"} onClick={() => loadMore()} disabled={more}>
              <Spin on={more} /> Show more
            </button>
          )}
        </div>
        {picked.size > 0 && (
          <div className="flex items-center justify-end gap-2 border-t border-border pt-3">
            <button type="button" className={btn} disabled={!!busy || more} onClick={() => setPicked(new Set())}>
              Clear
            </button>
            <button type="button" className={btnPrimary + " px-4"} disabled={!!busy || more} onClick={addPicked}>
              <Spin on={busy === "picked"} /> Add selected ({picked.size})
            </button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
