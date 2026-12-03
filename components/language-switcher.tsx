"use client"

import { useTransition } from "react"
import { useLocale, useTranslations } from "next-intl"
import { usePathname, useRouter } from "@/i18n/navigation"
import { routing } from "@/i18n/routing"
import { Dropdown } from "@/components/dashboard/dropdown"
import { isSupportedLocale, rememberLocale } from "@/lib/locale"

/**
 * Locale switcher. Navigates to the same page — path AND query — in the chosen
 * locale, and remembers the choice (fs_locale) so it outranks the browser
 * language on every later visit. Rendered with the shared custom Dropdown so
 * it matches every other dropdown.
 */
export function LanguageSwitcher({ className = "" }: { className?: string }) {
  const locale = useLocale()
  const router = useRouter()
  const pathname = usePathname()
  const t = useTranslations("common")
  const tLang = useTranslations("languages")
  const [isPending, startTransition] = useTransition()

  return (
    <Dropdown
      className={className}
      value={locale}
      options={routing.locales.map((loc) => ({ value: loc, label: tLang(loc) }))}
      onChange={(nextLocale) => {
        if (isSupportedLocale(nextLocale)) rememberLocale(nextLocale)
        startTransition(() => {
          // `pathname` is locale-agnostic; the locale option rewrites the
          // prefix. The query rides along (?next=, ?keyword=… must survive).
          router.replace(pathname + window.location.search, { locale: nextLocale })
        })
      }}
      disabled={isPending}
      ariaLabel={t("language")}
    />
  )
}
