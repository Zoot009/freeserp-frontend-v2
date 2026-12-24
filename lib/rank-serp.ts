// What the keyword page and its PDF both show: the result page with the tracked
// site in place, and the market by name.

export type SerpRow = { position: number; domain: string; url: string; title: string; snippet: string }

/**
 * The result page with the tracked site in its place. The stored rivals leave
 * the project's own domain out on purpose (the ingest keeps rivals, not you), so
 * its row is rebuilt from the check's position and URL; rows stored before that
 * filter existed may still hold it, so those are dropped rather than shown twice.
 */
export function serpWithOwn(competitors: SerpRow[], position: number | null, url: string | null, domain: string) {
  const bare = domain.replace(/^www\./, "").toLowerCase()
  const isOwn = (d: string) => {
    const n = d.replace(/^www\./, "").toLowerCase()
    return n === bare || n.endsWith(`.${bare}`)
  }
  const own: SerpRow | null = position != null && url ? { position, domain, url, title: "", snippet: "" } : null
  const rows = own ? [...competitors.filter((c) => !isOwn(c.domain)), own].sort((a, b) => a.position - b.position) : competitors
  return { rows, own, isOwn }
}

/** "Austin, Texas" for a city, "US" for a country. */
export function marketOf(k: { location: string; locationLabel?: string | null }): string {
  return k.locationLabel ? k.locationLabel.split(",").slice(0, -1).join(", ") || k.locationLabel : k.location.toUpperCase()
}
