import createMiddleware from 'next-intl/middleware'
import { NextRequest, NextResponse } from 'next/server'
import { routing } from './i18n/routing'
import { LOCALE_PREF_COOKIE, isSupportedLocale, localeFromAcceptLanguage, stripUnsupportedLocale } from './lib/locale'

const intl = createMiddleware(routing)

/**
 * Which language a page is served in, strongest first:
 *   1. a locale in the URL (/es/signup) — next-intl, unchanged
 *   2. the visitor's explicit choice (fs_locale: the switcher, or the language
 *      they signed up in)
 *   3. the browser's FIRST language, if supported — else English
 * The visitor's IP is never used. next-intl's own detection is fed a single
 * pre-resolved language so its fuzzier matching can't pick something else.
 */
export default function proxy(request: NextRequest) {
  // /pt/signup, /it/… — a language we don't have: show the page, not a 404.
  const stripped = stripUnsupportedLocale(request.nextUrl.pathname)
  if (stripped) {
    const url = request.nextUrl.clone()
    url.pathname = stripped
    return NextResponse.redirect(url)
  }

  const chosen = request.cookies.get(LOCALE_PREF_COOKIE)?.value
  const locale = isSupportedLocale(chosen) ? chosen : localeFromAcceptLanguage(request.headers.get('accept-language'))
  const headers = new Headers(request.headers)
  headers.set('accept-language', locale)
  return intl(new NextRequest(request, { headers }))
}

export const config = {
  // Match all pathnames except:
  // - /api (proxied to the backend via next.config rewrites — must NOT be touched)
  // - /_next and /_vercel internals
  // - any path containing a dot (static files: favicon.ico, sitemap.xml, feed.xml, images…)
  matcher: ['/((?!api|_next|_vercel|.*\\..*).*)'],
}
