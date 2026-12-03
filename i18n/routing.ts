import { defineRouting } from 'next-intl/routing'

export const routing = defineRouting({
  locales: ['en', 'es', 'fr', 'de'],
  defaultLocale: 'en',
  // English stays at /dashboard (no /en prefix); other locales get /es/dashboard etc.
  localePrefix: 'as-needed',
  // Off: NEXT_LOCALE followed whatever locale the last visited URL had, so one
  // /es/ link pinned a browser to Spanish. The explicit choice lives in
  // fs_locale instead (lib/locale.ts), applied by proxy.ts.
  localeCookie: false,
})

export type Locale = (typeof routing.locales)[number]
