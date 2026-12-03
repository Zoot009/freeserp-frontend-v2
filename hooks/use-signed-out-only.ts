"use client"

import { useEffect, useRef } from "react"
import { useRouter } from "@/i18n/navigation"
import { useAuth } from "@/lib/auth"

/**
 * For pages only a signed-OUT visitor should use: signup, login, email-code login.
 *
 * These pages used to render their form immediately and redirect from an effect
 * that re-ran on every change of `user`. A signed-in visitor (arriving from a
 * marketing CTA) therefore saw the form, and the provider's two answers — the
 * cached user, then the verified one — each fired another router.push while it
 * stayed on screen. Signing up on the page itself raced too: the effect and the
 * submit handler both navigated.
 *
 * Now:
 *  - `showForm` is false until the SERVER has said who this is — never just the
 *    cache, which may hold an expired session (that visitor gets the form).
 *  - Someone already signed in at that moment is sent on exactly once, with
 *    `replace`, so Back does not return them to the form.
 *  - Someone who signs in ON this page is left to the page's own handler (which
 *    knows whether to go to /verify-email, /flow or ?next=); the form just gives
 *    way to the loader meanwhile, so it cannot be submitted twice.
 */
export function useSignedOutOnly(destination: string, onLeave?: () => void): { showForm: boolean } {
  const { user, sessionChecked } = useAuth()
  const router = useRouter()
  // Who was here when the session became known: decided once, never revised.
  const signedInOnArrival = useRef<boolean | null>(null)
  if (sessionChecked && signedInOnArrival.current === null) signedInOnArrival.current = !!user
  const left = useRef(false)

  useEffect(() => {
    if (!signedInOnArrival.current || left.current) return
    left.current = true
    onLeave?.()
    router.replace(destination)
  }, [sessionChecked, destination, router, onLeave])

  return { showForm: sessionChecked && !user }
}
