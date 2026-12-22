"use client"

import { useEffect, useState } from "react"
import { useTranslations } from "next-intl"
import { usePathname, useRouter } from "next/navigation"
import { Globe, Moon, Search, Sun } from "lucide-react"
import { useAuth } from "@/lib/auth"
import { useTheme } from "@/components/theme-provider"
import { api, ApiError } from "@/lib/api"
import { toast } from "sonner"
import { trackOnce } from "@/lib/analytics"
import { trackMilestone } from "@/lib/track"
import { recordToolVisit } from "@/components/dashboard/overview/tool-catalog"
import { AppSidebar } from "@/components/dashboard/app-sidebar"
import { DashboardBreadcrumb } from "@/components/dashboard/breadcrumbs"
import { NotificationBell } from "@/components/dashboard/notification-bell"
import { CreditBalance } from "@/components/dashboard/credit-balance"
import { Separator } from "@/components/ui/separator"
import { DashboardSkeleton } from "@/components/dashboard/shell-skeleton"
import { UserMenu } from "@/components/dashboard/user-menu"
import { HeaderLanguage } from "@/components/dashboard/header-language"
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"

const normalizeDomain = (v: string) =>
  v.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0]

export function DashboardShell({ children }: { children: React.ReactNode }) {
  const tNav = useTranslations("dashboardNav")
  const { user, loading } = useAuth()
  const router = useRouter()
  const pathname = usePathname()
  // "Recently used" on the Overview: the tool each dashboard page belongs to.
  useEffect(() => {
    if (pathname) recordToolVisit(pathname)
  }, [pathname])
  const { resolvedTheme, setTheme } = useTheme()

  const [hasWebsite, setHasWebsite] = useState<boolean | null>(null)
  const [showAdd, setShowAdd] = useState(false)
  const [website, setWebsite] = useState("")
  const [adding, setAdding] = useState(false)

  useEffect(() => {
    // Keep the destination: an email's deep link (e.g. the prefilled first
    // check, /dashboard/projects?create=1) must survive signing in and the
    // one-question role step. Without the locale prefix — login and /flow
    // navigate with the locale-aware router.
    const here = () => (window.location.pathname.replace(/^\/(en|es|fr|de)(?=\/)/, "") || "/dashboard") + window.location.search
    if (!loading && !user) router.replace(`/login?next=${encodeURIComponent(here())}`)
    else if (!loading && user && !user.emailVerified) router.replace("/verify-email")
    else if (!loading && user && !user.occupationRole) router.replace(`/flow?next=${encodeURIComponent(here())}`)
  }, [user, loading, router])

  useEffect(() => {
    if (loading || !user?.emailVerified || !user?.occupationRole) return
    // Funnel: past signup, verification and onboarding — the app itself.
    trackOnce("dashboard_reached")
    api
      .get<{ id: string }[]>("/api/projects")
      .then((list) => setHasWebsite((list?.length ?? 0) > 0))
      .catch(() => setHasWebsite(true))
  }, [loading, user?.emailVerified, user?.occupationRole])

  // Tell the server we've reached the dashboard, so it can send the welcome
  // email — which used to go out at signup, beside the verification OTP,
  // before anyone had actually joined anything. Same guard as the effect above:
  // verified, and through /flow (the redirect above keeps everyone else out).
  //
  // The server decides whether a welcome is due and makes it exactly-once, so
  // this is only "I'm here". The sessionStorage mark just avoids repeating that
  // on every reload of a session; storage can throw (private mode), in which
  // case one redundant, harmless call per load is fine.
  useEffect(() => {
    if (loading || !user?.emailVerified || !user?.occupationRole) return
    const key = `fs-welcome-reported:${user.id}`
    try {
      if (sessionStorage.getItem(key)) return
      sessionStorage.setItem(key, "1")
    } catch {
      /* storage unavailable — fall through and report anyway */
    }
    api.post("/api/me/welcome", {}).catch(() => {
      /* best-effort: a missed report only delays the welcome to the next visit */
    })
  }, [loading, user?.id, user?.emailVerified, user?.occupationRole])

  useEffect(() => {
    const open = () => setShowAdd(true)
    const added = () => setHasWebsite(true)
    window.addEventListener("fx:add-website", open)
    window.addEventListener("fx:website-added", added)
    return () => {
      window.removeEventListener("fx:add-website", open)
      window.removeEventListener("fx:website-added", added)
    }
  }, [])

  const redirecting = !user || !user.emailVerified || !user.occupationRole
  if (loading || redirecting) {
    return <DashboardSkeleton />
  }

  const name = (user?.name || user?.email || "You").split("@")[0]
  const initial = name.trim().charAt(0).toUpperCase()
  const isPaid = user?.plan === "paid"
  const isDark = resolvedTheme === "dark"

  const addWebsite = async () => {
    const domain = normalizeDomain(website)
    if (!domain || !domain.includes(".")) { toast.error("Enter a valid website, e.g. example.com"); return }
    setAdding(true)
    try {
      const p = await api.post<{ id?: string }>("/api/projects", { name: domain, domain })
      void trackMilestone("first-project-created")
      setHasWebsite(true); setShowAdd(false); setWebsite("")
      toast.success(`Tracking ${domain}`)
      if (p?.id) router.push(`/dashboard`)
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Couldn't add that website — please try again.")
    } finally { setAdding(false) }
  }

  /**
   * A finished audit report is a document, not a dashboard page.
   *
   * It is long, it is the only thing on screen worth reading, and it is what
   * gets shared and exported — so it renders without the sidebar, breadcrumb
   * and global search competing with it. Everything else in /dashboard keeps
   * the full shell.
   *
   * Matched on the report's own route only. The trailing segment is required,
   * so /dashboard/page-audit — the form and history — is untouched, and the
   * pattern is unanchored so the locale prefix (/en/dashboard/…) still matches.
   * The report page carries its own "All audits" link back, so nothing becomes
   * unreachable by dropping the nav.
   */
  const focusMode = /\/dashboard\/page-audit\/[^/]+$/.test(pathname ?? "")
  if (focusMode) {
    return <div className="fs-app min-h-screen bg-card">{children}</div>
  }

  // Closed by default, every load: the nav is the icon rail, and it opens only
  // while the pointer is on it. defaultOpen={false} rather than the remembered
  // cookie state — the rail IS the resting state here, not a choice the last
  // session made. The header trigger still pins it open for anyone who wants it
  // that way, and is the only way in on touch.
  return (
    <SidebarProvider defaultOpen={false}>
      <AppSidebar
        hoverToOpen
        name={name}
        plan={isPaid ? tNav("proPlan") : tNav("freePlan")}
        initial={initial}
      />
      {/* bg-card, not the default bg-background: --background IS the page canvas
          in this theme (and equals --sidebar in dark), so the panel came out the
          same tone as the gutter it floats on. --card is the elevated surface —
          white on grey in light, #14181f on #0b0d12 in dark. */}
      <SidebarInset className="bg-card">
        {/* One row: trigger, then the breadcrumb trail beside it, with the search
            field pushed hard right (ml-auto) ahead of the icon cluster.
            bg-card matches the panel, so the bar reads as part of it — and it
            gives the outline buttons a surface to contrast against, which
            bg-background did not in dark mode. */}
        {/* h-14 (56px) is load-bearing OUTSIDE this file. `.tbl-scroll` in
            app/dashboard.css sets `max-height: calc(100vh - 132px)`, where the
            132 is 56 (this bar) + 16 (air) + 60 (.page bottom padding). That
            arithmetic is the only thing keeping ten pages' sticky table headers
            clear of this bar at full scroll — and it is clearance by geometry,
            not stacking: those headers are z-index 1 against this z-20 bar, so
            if this height grows they slide BEHIND it rather than merely up,
            which reads as a rendering bug. Change this height, change that 132. */}
        <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b bg-card px-4 print:hidden">
            <SidebarTrigger />
            <Separator orientation="vertical" className="hidden !h-4 sm:block" />
            <DashboardBreadcrumb className="hidden min-w-0 sm:flex" />
            {/* Narrower until lg, so the page name beside it has room. Hidden on phones,
                where the space left beside the icons showed one letter of the placeholder. */}
            <div className="relative ml-auto hidden w-full max-w-[200px] sm:block lg:max-w-xs xl:max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input placeholder="Search keywords, projects, competitors…" className="pl-9" />
            </div>
            <div className="ml-auto flex shrink-0 items-center gap-2 sm:ml-0">
              <Button variant="outline" size="icon" aria-label="Toggle theme" onClick={() => setTheme(isDark ? "light" : "dark")}>
                {isDark ? <Sun className="size-4" /> : <Moon className="size-4" />}
              </Button>
              <HeaderLanguage />
              {/* The real bell, with the unread count and the panel. This slot
                  used to hold a bare <Bell/> in a Button with no handler — the
                  working component existed but was only mounted by the old
                  topbar, which this shell replaced. */}
              {/* Renders nothing for grandfathered worker subscribers, who still
                  meter on daily checks rather than a balance. */}
              <CreditBalance />
              <NotificationBell />
              {/* Upgrade and the locale switcher both moved inside this menu, so
                  the account surface is one dropdown instead of three controls.
                  A real <button> so it's keyboard-reachable as a menu trigger. */}
              <UserMenu side="bottom" align="end">
                <button
                  type="button"
                  aria-label={name}
                  className="flex size-9 items-center justify-center rounded-full bg-brand text-sm font-bold text-white"
                >
                  {initial}
                </button>
              </UserMenu>
            </div>
        </header>

        {/* Every dashboard page gets the .fs-app scope so its scoped CSS applies —
            /dashboard is back to the Overview page from main, which is built on
            those classes and renders unstyled without the wrapper. The
            transparent background keeps the shadcn inset panel clean. */}
        <div className="fs-app flex-1" style={{ background: "transparent" }}>{children}</div>
      </SidebarInset>

      {/* Add-website gate popup (shadcn Dialog) */}
      <Dialog open={showAdd} onOpenChange={setShowAdd}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <div className="mb-1 flex size-11 items-center justify-center rounded-xl bg-brand-soft text-brand">
              <Globe className="size-5" />
            </div>
            <DialogTitle className="text-xl">Add your website</DialogTitle>
            <DialogDescription>
              Enter a domain to start tracking its Google rankings. You&apos;ll need a website before you can use the tools.
            </DialogDescription>
          </DialogHeader>
          <div className="flex gap-2">
            <Input
              autoFocus
              value={website}
              onChange={(e) => setWebsite(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && addWebsite()}
              placeholder="yourwebsite.com"
            />
            <Button onClick={addWebsite} disabled={adding} className="bg-brand text-white hover:bg-brand-deep">
              {adding ? "Adding…" : "Add website"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </SidebarProvider>
  )
}
