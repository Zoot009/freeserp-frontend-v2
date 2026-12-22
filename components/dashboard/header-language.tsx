"use client"

import { useEffect, useTransition } from "react"
import { useLocale, useTranslations } from "next-intl"
import { Languages } from "lucide-react"
import { usePathname, useRouter } from "@/i18n/navigation"
import { routing, type Locale } from "@/i18n/routing"
import { api } from "@/lib/api"
import { LOCALE_PREF_COOKIE, isSupportedLocale, rememberLocale } from "@/lib/locale"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"

// Countries whose main language we serve; everything else stays on the browser language.
const COUNTRY_LOCALE: Record<string, Locale> = Object.fromEntries([
  ...["ES", "MX", "AR", "CO", "CL", "PE", "VE", "EC", "GT", "CU", "BO", "DO", "HN", "PY", "SV", "NI", "CR", "PA", "UY", "PR"].map((c) => [c, "es"]),
  ...["FR", "BE", "LU", "MC", "SN", "CI", "CM", "ML", "BF", "NE", "TD", "GN", "BJ", "TG", "CD", "CG", "GA", "MG", "HT"].map((c) => [c, "fr"]),
  ...["DE", "AT", "CH", "LI"].map((c) => [c, "de"]),
])

const hasChosen = () => document.cookie.split("; ").some((c) => c.startsWith(`${LOCALE_PREF_COOKIE}=`))

/**
 * The dashboard header's language menu. On the first signed-in visit with no
 * language chosen yet, it switches to the visitor's country language (from
 * /api/geo) once and remembers it; after that the remembered choice wins.
 */
export function HeaderLanguage() {
  const locale = useLocale()
  const router = useRouter()
  const pathname = usePathname()
  const tCommon = useTranslations("common")
  const tLang = useTranslations("languages")
  const [isPending, startTransition] = useTransition()

  const switchTo = (next: Locale) => {
    rememberLocale(next)
    if (next !== locale) startTransition(() => router.replace(pathname + window.location.search, { locale: next }))
  }

  useEffect(() => {
    if (hasChosen()) return
    api
      .get<{ country: string | null }>("/api/geo")
      .then(({ country }) => {
        if (hasChosen()) return // picked by hand while the lookup ran
        switchTo(COUNTRY_LOCALE[country?.toUpperCase() ?? ""] ?? locale)
      })
      .catch(() => {
        /* unresolved: stay on the browser language, try again next visit */
      })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per mount
  }, [])

  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" aria-label={tCommon("language")} disabled={isPending} className="gap-1.5 px-2.5">
          <Languages className="size-4" />
          <span className="text-xs font-semibold uppercase">{locale}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-40">
        <DropdownMenuRadioGroup value={locale} onValueChange={(v) => isSupportedLocale(v) && switchTo(v)}>
          {routing.locales.map((loc) => (
            <DropdownMenuRadioItem
              key={loc}
              value={loc}
              className="focus:bg-muted focus:text-foreground data-[state=checked]:bg-brand-soft data-[state=checked]:font-medium data-[state=checked]:text-brand"
            >
              {tLang(loc)}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
