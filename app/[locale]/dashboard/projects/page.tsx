"use client"

import { useEffect, useState, useCallback, useRef } from "react"
import { useTranslations } from "next-intl"
import { useRouter } from "@/i18n/navigation"
import { useAuth } from "@/lib/auth"
import { api } from "@/lib/api"
import { useTutorial } from "@/lib/tutorial"
import { Plus } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Icon } from "@/components/dashboard/icons"
import { FavoriteButton } from "@/components/dashboard/favorite-button"
import { Sparkline } from "@/components/dashboard/primitives"
import { Favicon } from "@/components/favicon"
import { displayDomain } from "@/lib/utils"
import { trackEvent, trackMilestone, trackOpenAiConversion } from "@/lib/track"
import {
  clearPendingHandoff,
  keywordItems,
  readPendingDomain,
  readPendingKeyword,
  toPendingKeyword,
  type PendingKeyword,
} from "@/lib/pendingDomain"
import { ToolContext } from "@/components/dashboard/tool-context"
import { CreateProjectModal } from "@/components/dashboard/create-project-modal"
import { DEMO_ID } from "@/lib/demo/shared"
import { demoProjectSummary } from "@/lib/demo/rank-tracker"
import { DemoChip } from "@/components/dashboard/demo-banner"
import { ProjectLimitModal } from "@/components/dashboard/project-limit-modal"
// Fallback only — the real cap comes from /api/usage (`projectsLimit`), so a
// per-user override or a plan whose limit isn't 1 no longer reads wrong here.
import { FREE_PROJECTS_LIMIT } from "@/hooks/use-project-limit"

// ───── Types ───────────────────────────────────────────────────────────────

interface ProjectSummary {
  id: string
  name: string
  domain: string
  isActive: boolean
  // Opt-in auto-check schedule. Off by default — the status chip reads "Manual"
  // until the owner turns a schedule on.
  autoCheckEnabled: boolean
  // Manual pause toggle. When true an active schedule is temporarily halted —
  // reflected by the status chip.
  isPaused: boolean
  createdAt: string
  _count: { keywords: number }
  // Real average-position trend (oldest→newest), 1 point per day over the last
  // 30 days. Empty when the project has no completed rank checks yet.
  trend?: number[]
}

type UsageInfo = { plan: string; dailyUsed: number; dailyLimit: number; dailyRemaining: number; isAdmin?: boolean; projectsLimit?: number }

// ───── Helpers ─────────────────────────────────────────────────────────────

// Stable color per project id — same hash function used in the keywords page
// so a project's swatch matches across cards, headers, and charts.
function projectColor(id: string): string {
  const palette = ["#2D5BFF", "#F59E0B", "#10B981", "#EC4899", "#8B5CF6", "#06B6D4", "#F97316"]
  let h = 0
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0
  return palette[h % palette.length]
}

// ───── Projects list ───────────────────────────────────────────────────────

function ProjectsList({
  projects,
  loading,
  plan,
  limit,
  usage,
  onAdd,
  onUpgrade,
  onOpen,
  favoriteIds,
  favReady,
}: {
  projects: ProjectSummary[]
  loading: boolean
  plan?: string
  /** Projects this plan allows, as reported by /api/usage. */
  limit: number
  usage: UsageInfo | null
  onAdd: () => void
  onUpgrade: () => void
  onOpen: (id: string) => void
  favoriteIds: Set<string>
  favReady: boolean
}) {
  const t = useTranslations("dashProjects")
  const [view, setView] = useState<"grid" | "list">("grid")
  // The demo project is pinned first for everyone. It is display-only here: the
  // limit, the counts and the empty state all keep reading `projects`.
  const shown = [demoProjectSummary(), ...projects]
  // `plan` arrives asynchronously from /api/usage. Until it does we don't
  // know the tier — don't assume "free" in that window, otherwise paid users
  // see the project-cap notice flash before usage resolves.
  const isFree = plan === "free"
  const isAtProjectLimit = isFree && projects.length >= limit
  // The New-project button stays enabled even at the free limit — clicking it
  // opens the upgrade popup instead of the create-project modal.
  const handleAdd = isAtProjectLimit ? onUpgrade : onAdd
  const addTitle = isAtProjectLimit
    ? t("addTitleAtLimit", { limit })
    : t("addTitleDefault")

  // Real average-position trend sparkline (lower position is better, hence
  // `invert`). Projects with fewer than two data points have no meaningful line
  // to draw yet, so we show a muted placeholder instead of a misleading graph.
  const renderSpark = (trend: number[] | undefined, color: string, w?: number, h?: number, fullWidth?: boolean) =>
    trend && trend.length >= 2 ? (
      <Sparkline data={trend} color={color} w={w} h={h} invert fullWidth={fullWidth} />
    ) : (
      <div
        className="tiny muted"
        style={{ display: "grid", placeItems: "center", width: fullWidth ? "100%" : w, height: h ?? 28 }}
      >
        {fullWidth || (w ?? 0) >= 160 ? t("noRankDataYet") : t("noData")}
      </div>
    )

  return (
    <div className="page">
      {/* Headed like the Overview and Website Audit pages, not like the older
          .page-h block this replaced: same 26px title, same muted subtitle, the
          same right-aligned action row. The eyebrow went with it — "RANK
          TRACKING" above a heading that reads "Rank Tracker" said the page's
          name twice, and no other page in the dashboard carries one. */}
      <div className="mb-5 flex flex-wrap items-center gap-x-4 gap-y-3">
        <div className="min-w-0">
          <h1 className="text-[26px] font-bold leading-tight tracking-[-0.02em]">
            {t("headerTitle")}
          </h1>
          <p className="mt-1 text-[13px] text-muted-foreground">
            {isFree
              ? t("subFree", { used: projects.length, limit })
              : t("subTracked", { count: projects.length })}
          </p>
        </div>

        <div className="ml-auto flex shrink-0 items-center gap-2.5">
          {/* Same segmented control as the Overview's range switcher. */}
          <div className="inline-flex gap-0.5 rounded-[9px] bg-muted p-[3px]">
            {(["grid", "list"] as const).map((v) => (
              <button
                key={v}
                onClick={() => setView(v)}
                className={
                  "rounded-[7px] px-2.5 py-[5px] text-[13px] transition-colors " +
                  (view === v
                    ? "bg-primary font-semibold text-primary-foreground"
                    : "font-medium text-muted-foreground hover:bg-border/60 hover:text-foreground")
                }
              >
                {v === "grid" ? t("viewGrid") : t("viewList")}
              </button>
            ))}
          </div>
          <Button
            data-tutorial="new-project-btn"
            onClick={handleAdd}
            title={addTitle}
            className="h-[38px] gap-1.5 rounded-[9px] text-sm font-semibold"
          >
            <Plus className="size-4" /> {t("newProject")}
          </Button>
        </div>
      </div>

      <ToolContext id="google-tracker" />

      {loading ? (
        <div className="card" style={{ padding: 60, textAlign: "center", color: "var(--text-mute)", fontSize: 13 }}>
          {t("loadingProjects")}
        </div>
      ) : (
        <>
        {projects.length === 0 && (
        <div
          data-tutorial="projects-area"
          className="card"
          style={{
            marginBottom: 16,
            padding: "60px 32px",
            textAlign: "center",
            border: "1px dashed var(--border-strong)",
            background: "transparent",
          }}
        >
          <div className="eyebrow" style={{ justifyContent: "center" }}>
            <span className="spark"><Icon.spark /></span> {t("emptyEyebrow")}
          </div>
          <div className="b" style={{ fontSize: 18, marginTop: 4 }}>{t("emptyTitle")}</div>
          <div className="tiny muted" style={{ marginTop: 6, maxWidth: 360, marginLeft: "auto", marginRight: "auto" }}>
            {t("emptyDescription")}
          </div>
          <button className="btn primary" style={{ marginTop: 16 }} onClick={onAdd}>
            <Icon.plus /> {t("createFirstProject")}
          </button>
        </div>
        )}
        {view === "grid" ? (
        <div data-tutorial={projects.length ? "projects-area" : undefined} className="grid g-3">
          {shown.map((p) => {
            const color = projectColor(p.id)
            const isDemo = p.id === DEMO_ID
            return (
              <div
                key={p.id}
                role="button"
                tabIndex={0}
                onClick={() => onOpen(p.id)}
                onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onOpen(p.id) } }}
                className="card"
                style={{
                  cursor: "pointer",
                  border: "1px solid var(--border)",
                  textAlign: "left",
                  background: "var(--bg-elev)",
                  transition: "box-shadow 0.15s, transform 0.15s",
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.boxShadow = "var(--shadow-md)"
                  e.currentTarget.style.transform = "translateY(-1px)"
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.boxShadow = ""
                  e.currentTarget.style.transform = ""
                }}
              >
                <div className="row" style={{ marginBottom: 14 }}>
                  {/* Real site favicon, falling back to the project's colour-keyed
                      initial when the favicon can't be fetched. */}
                  <Favicon domain={displayDomain(p.domain)} size={32} fallbackColor={color} bare />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="b" style={{ fontSize: 14, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {p.name}
                    </div>
                    <div className="tiny muted mono" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {displayDomain(p.domain)}
                    </div>
                  </div>
                  {isDemo ? <DemoChip /> : (
                    <>
                      <span className={"chip " + (!p.autoCheckEnabled ? "" : p.isPaused ? "warn" : "pos")}>{!p.autoCheckEnabled ? t("statusManual") : p.isPaused ? t("statusPaused") : t("statusActive")}</span>
                      <div onClick={(e) => e.stopPropagation()} style={{ flexShrink: 0 }}>
                        <FavoriteButton key={`pf-${p.id}-${favReady}`} entityType="project" entityId={p.id} initial={favoriteIds.has(p.id)} />
                      </div>
                    </>
                  )}
                </div>
                <div className="grid g-2" style={{ marginBottom: 14, gap: 10 }}>
                  <div>
                    <div className="tiny muted">{t("keywords")}</div>
                    <div className="b tabular" style={{ fontSize: 18 }}>{p._count?.keywords ?? 0}</div>
                  </div>
                  <div>
                    <div className="tiny muted">{t("added")}</div>
                    <div className="b tabular" style={{ fontSize: 13 }}>
                      {new Date(p.createdAt).toLocaleDateString("en-IN", { day: "2-digit", month: "short" })}
                    </div>
                  </div>
                </div>
                {renderSpark(p.trend, color, 260, 40, true)}
              </div>
            )
          })}
          {projects.length > 0 && (
          <button
            onClick={handleAdd}
            className="card"
            style={{
              display: "grid",
              placeItems: "center",
              padding: 40,
              border: "1px dashed var(--border-strong)",
              background: "transparent",
              color: "var(--text-mute)",
              cursor: "pointer",
            }}
          >
            <Icon.plus />
            <span className="b" style={{ marginTop: 8, color: "var(--text)" }}>{t("newProject")}</span>
            <span className="tiny muted" style={{ marginTop: 4 }}>
              {isAtProjectLimit ? t("upgradeToTrackMore") : t("trackNewDomain")}
            </span>
          </button>
          )}
        </div>
        ) : (
        <div data-tutorial={projects.length ? "projects-area" : undefined} className="card" style={{ padding: 0, overflow: "hidden" }}>
          <div className="tbl-scroll">
          <table className="tbl">
            <thead>
              <tr>
                <th>{t("colProject")}</th>
                <th>{t("colKeywords")}</th>
                <th>{t("colStatus")}</th>
                <th>{t("colCreated")}</th>
                <th>{t("colTrend")}</th>
                <th aria-hidden style={{ width: 36 }}></th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {shown.map((p) => {
                const color = projectColor(p.id)
                const isDemo = p.id === DEMO_ID
                return (
                  <tr key={p.id} style={{ cursor: "pointer" }} onClick={() => onOpen(p.id)}>
                    <td>
                      <div className="row">
                        <Favicon domain={p.domain} size={22} fallbackColor={color} bare />
                        <div>
                          <div className="b">{p.name}</div>
                          <div className="tiny muted mono">{p.domain}</div>
                        </div>
                      </div>
                    </td>
                    <td className="tabular">{p._count?.keywords ?? 0}</td>
                    <td>
                      {isDemo ? <DemoChip /> : <span className={"chip " + (!p.autoCheckEnabled ? "" : p.isPaused ? "warn" : "pos")}>{!p.autoCheckEnabled ? t("statusManual") : p.isPaused ? t("statusPaused") : t("statusActive")}</span>}
                    </td>
                    <td className="tabular tiny muted">
                      {new Date(p.createdAt).toLocaleDateString("en-IN", { day: "2-digit", month: "short" })}
                    </td>
                    <td>{renderSpark(p.trend, color)}</td>
                    <td onClick={(e) => e.stopPropagation()} style={{ width: 36 }}>
                      {!isDemo && <FavoriteButton key={`pf-${p.id}-${favReady}`} entityType="project" entityId={p.id} initial={favoriteIds.has(p.id)} />}
                    </td>
                    <td className="right"><Icon.chevR /></td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          </div>
        </div>
        )}
        </>
      )}
    </div>
  )
}

// ───── Page wrapper ────────────────────────────────────────────────────────

export default function ProjectsPage() {
  const t = useTranslations("dashProjects")
  const { user, loading, refreshUser } = useAuth()
  const router = useRouter()
  // advanceFromStep only: the Tour button that called startTutorial is gone, so
  // nothing on this page begins the tutorial any more. The provider still
  // RESUMES one that is already in progress, and this call keeps that flow
  // moving when a project is created — but there is currently no entry point
  // left anywhere in the app to start it in the first place.
  const { advanceFromStep } = useTutorial()

  const [projects, setProjects] = useState<ProjectSummary[]>([])
  const [projectsLoading, setProjectsLoading] = useState(true)
  const [showAddProject, setShowAddProject] = useState(false)
  // What the marketing checker handed over, to fill the create form in.
  const [prefill, setPrefill] = useState<{
    domain: string | null
    keyword: PendingKeyword | null
    /** No completed ranking check yet: the simple website + one keyword form. */
    firstCheck?: boolean
    /** That first check goes on this existing project instead of a new one. */
    projectId?: string
  } | null>(null)
  const [showUpgrade, setShowUpgrade] = useState(false)
  const [usage, setUsage] = useState<UsageInfo | null>(null)
  // The plan's real cap. Falls back to the free default only until /api/usage
  // answers — the gate below is `plan === "free"`-conditioned, so an unresolved
  // usage never blocks a paid user's button.
  const projectLimit = usage?.projectsLimit ?? FREE_PROJECTS_LIMIT
  // Project favorites, cross-referenced once so each card's star starts correct.
  const [favoriteIds, setFavoriteIds] = useState<Set<string>>(new Set())
  const [favReady, setFavReady] = useState(false)

  // Refreshing the session hands back a NEW `user` object every time, so effects
  // must key off a stable primitive. Depending on `user` itself re-ran them (and
  // their loaders) on every refresh, which is half of why the grid kept flashing
  // back to "Loading projects…".
  const verified = !!user?.emailVerified

  // Auto-refresh user data every 30 seconds so plan/usage stays fresh.
  useEffect(() => {
    if (!verified || !refreshUser) return
    const interval = setInterval(() => { void refreshUser() }, 30000)
    return () => clearInterval(interval)
  }, [verified, refreshUser])

  useEffect(() => {
    if (!loading && !user) router.push("/login")
    if (!loading && user && !user.emailVerified) router.push("/verify-email")
  }, [user, loading, router])

  // Google signup lands here with a sessionStorage marker (the email signup
  // path arrives with ?first-sign-up already in the URL). Fire the GTM signup
  // conversion once, then clear the marker.
  //
  // Same moment reports registration_completed to OpenAI, server-side via
  // /api/openai-event. It rides the same marker rather than getting its own
  // guard so the two platforms can never disagree about when a signup happened;
  // the marker is removed first, so a double-mount reports neither one twice.
  useEffect(() => {
    if (typeof window === "undefined") return
    try {
      if (sessionStorage.getItem("fs_just_signed_up")) {
        sessionStorage.removeItem("fs_just_signed_up")
        trackEvent("first-sign-up")
        trackOpenAiConversion("registration_completed")
      }
    } catch {}
  }, [])

  // Don't gate these on the React `token` state — it can lag behind the
  // actual session (the api client owns the token via getAccessToken() and
  // refreshes on 401). The `user?.emailVerified` gate on the callers already
  // guarantees an authenticated session. Gating on the lagging token state
  // previously let loadProjects early-return *before* its finally, leaving
  // the page stuck on "Loading projects…" forever.
  // `silent` refreshes update the grid in place. Only the first load shows the
  // skeleton — flipping it back on for the 10s poll made the whole list visibly
  // "re-load" every few seconds.
  const loadProjects = useCallback(async (silent = false) => {
    if (!silent) setProjectsLoading(true)
    try {
      const data = await api.get<ProjectSummary[]>("/api/projects")
      if (Array.isArray(data)) setProjects(data)
    } catch (err) {
      // Network failure (backend down / CORS). Swallow so the 10s poll
      // interval doesn't surface an unhandledRejection.
      console.error("Failed to load projects:", err)
    } finally { if (!silent) setProjectsLoading(false) }
  }, [])

  const loadUsage = useCallback(async () => {
    try {
      const data = await api.get<UsageInfo>("/api/usage")
      if (data && typeof data.dailyLimit === "number") setUsage(data)
    } catch {}
  }, [])

  useEffect(() => {
    if (!verified) return
    void loadProjects()
    void loadUsage()
  }, [verified, loadProjects, loadUsage])

  // Load the user's project favorites once the session is verified.
  useEffect(() => {
    if (!verified) return
    let cancelled = false
    api
      .get<{ favorites: { entity: { id: string } }[] }>("/api/favorites?entityType=project")
      .then((r) => {
        if (cancelled) return
        setFavoriteIds(new Set((r.favorites ?? []).map((f) => f.entity.id)))
        setFavReady(true)
      })
      .catch(() => { if (!cancelled) setFavReady(true) })
    return () => { cancelled = true }
  }, [verified])

  // Auto-refresh projects list every 10 seconds to keep statuses fresh. Silent:
  // it swaps the data in place rather than re-showing the skeleton.
  useEffect(() => {
    if (!verified) return
    const interval = setInterval(() => {
      void loadProjects(true)
      void loadUsage()
    }, 10000)
    return () => clearInterval(interval)
  }, [verified, loadProjects, loadUsage])

  // Opens "Create your first project": ?create=1 (where every new sign-up lands
  // after /flow, and the demo project's "create your own" CTA), or a domain
  // brought from the marketing checker, which fills the form in together with
  // its keyword. Waits for projects and usage: the cap check and the
  // existing-project check below need the real numbers.
  const createParamRef = useRef(false)
  useEffect(() => {
    if (createParamRef.current || projectsLoading || !usage) return
    createParamRef.current = true
    const wantsCreate = new URLSearchParams(window.location.search).get("create") === "1"
    if (wantsCreate) router.replace("/dashboard/projects")

    // Not cleared here: the cookies stay until the form is submitted or
    // dismissed (onClose / onCreated below), so refreshing on the form brings
    // it back filled in, while a form they dismiss is not forced on them again.
    const domain = readPendingDomain()
    const tracked = readPendingKeyword()

    // Already a project for that domain: track the keywords there instead.
    const existing = domain && projects.find((p) => p.domain?.toLowerCase().replace(/^www\./, "") === domain)
    if (existing) {
      clearPendingHandoff()
      if (tracked) {
        void api
          .post(`/api/projects/${existing.id}/keywords`, { keywords: keywordItems(tracked) })
          .then(() => router.push(`/dashboard/project/${existing.id}/keywords`), () => undefined)
      }
      return
    }

    if (!wantsCreate && !domain && !tracked) return
    // The account's saved site / keyword (for an email opened on another device,
    // or days later, where there is no cookie) and whether it has completed a
    // check yet. Whatever is missing is simply a field left to fill in.
    void api
      .get<{ domain: string | null; keyword: unknown; firstCheckDone?: boolean }>("/api/me/signup-intent")
      .then((r) => r, () => null)
      .then((r) => {
        const saved = toPendingKeyword(r?.keyword)
        const firstCheck = r?.firstCheckDone === false
        // No completed check but a project already: run the first check on it
        // rather than asking for another project (or a plan to fit one).
        const own = firstCheck ? projects[0] : undefined
        if (own) {
          setPrefill({ domain: own.domain ?? null, keyword: tracked ?? saved, firstCheck, projectId: own.id })
          setShowAddProject(true)
          return
        }
        // Keywords with no site, on an account that already has projects:
        // there is no telling which project they belong to, and offering a new
        // project (or a plan to fit one) would be the wrong question.
        if (!wantsCreate && !domain && projects.length > 0) { clearPendingHandoff(); return }
        const fromAccount = !domain && projects.length === 0
        setPrefill({
          domain: domain ?? (fromAccount ? r?.domain ?? null : null),
          keyword: tracked ?? (fromAccount ? saved : null),
          firstCheck,
        })
        if (usage.plan === "free" && projects.length >= projectLimit) { clearPendingHandoff(); setShowUpgrade(true) }
        else setShowAddProject(true)
      })
  }, [projectsLoading, usage, projects, projectLimit, router])

  if (loading || !user) {
    return (
      <div style={{ display: "grid", placeItems: "center", padding: 80, color: "var(--text-mute)", fontSize: 13 }}>
        {t("loading")}
      </div>
    )
  }

  return (
    <>
      <ProjectsList
        projects={projects}
        loading={projectsLoading}
        plan={usage?.plan}
        limit={projectLimit}
        usage={usage}
        onAdd={() => setShowAddProject(true)}
        onUpgrade={() => setShowUpgrade(true)}
        onOpen={(id) => router.push(`/dashboard/project/${id}/keywords`)}
        favoriteIds={favoriteIds}
        favReady={favReady}
      />

      {showUpgrade && (
        <ProjectLimitModal
          limit={projectLimit}
          used={projects.length}
          onClose={() => setShowUpgrade(false)}
        />
      )}

      {showAddProject && (
        <CreateProjectModal<ProjectSummary>
          initialDomain={prefill?.domain ?? undefined}
          initialKeyword={prefill?.keyword}
          firstCheck={prefill?.firstCheck}
          existingProjectId={prefill?.projectId}
          onClose={() => { clearPendingHandoff(); setShowAddProject(false); setPrefill(null) }}
          // The cap check above runs on a usage snapshot that can be stale (a
          // second tab, or a plan change). When the server refuses anyway, close
          // the form — its 402 already fired `billing:quota`, so the global
          // QuotaUpsellModal carries the upgrade path from here.
          onPlanLimit={() => setShowAddProject(false)}
          onCreated={(p, info) => {
            // POST /api/projects returns the bare project row — no `_count`,
            // which only the list query includes. Inserting it as-is made the
            // grid/list crash on `p._count.keywords` before the redirect below
            // could take over, tripping the dashboard error boundary. Normalise
            // it here (a brand-new project tracks nothing yet) so the cards and
            // table can read it — same fallback the pending-domain flow uses.
            setProjects((prev) => [{ ...p, _count: p._count ?? { keywords: 0 } }, ...prev])
            clearPendingHandoff()
            setShowAddProject(false)
            // First-ever project for this account → GTM conversion. Deduped
            // server-side, so it fires once per account and never again if the
            // user later deletes all their projects and creates another (the old
            // `projects.length === 0` heuristic re-fired in that case).
            void trackMilestone("first-project-created")
            // project_created is recorded by the API (POST /api/projects), from every page.
            // Tutorial step 1 → 2 — survives the navigation since tutorial
            // state lives in TutorialProvider at the root layout level.
            advanceFromStep(1)
            // Newly-created project → jump straight into its keywords page.
            // `?new=1` puts that page into the onboarding flow: show the AI
            // analysis screen, then auto-open Add Keywords with the suggestions.
            // A query param rather than router state because state doesn't
            // survive the navigation, and this way a refresh mid-analysis still
            // lands the user back in the flow instead of on an empty table.
            // Their checker keyword is already tracking: show it, rather than
            // the "pick some keywords" onboarding.
            router.push(`/dashboard/project/${p.id}/keywords${info?.trackedKeyword ? "" : "?new=1"}`)
          }}
        />
      )}
    </>
  )
}
