import { Loader2 } from "lucide-react"

/**
 * Shown by signup / login while the session is being checked, and while a
 * signed-in visitor is being sent on — instead of a form that flashes and
 * vanishes. Same white page as the auth screens, so nothing jumps.
 */
export function AuthPageLoader() {
  return (
    <main className="grid min-h-screen place-items-center bg-white" aria-busy="true">
      <Loader2 className="size-6 animate-spin text-blue-600" aria-hidden />
      <span className="sr-only" role="status">Loading…</span>
    </main>
  )
}
