// "Copy JSON" on a Google Maps audit: the audit as one tidy, documented JSON,
// in the order a reader (or an AI prompt) wants it: the business, the scores,
// every check, the keywords, the reviews, the competitors, the rank grid, the
// website, the directories and the AI plan. Pure: it reads only the report
// page's own data. "Export JSON" stays the full raw dump (auditJson in the
// report page), for anyone who needs every field.

import type { GbpAuditResponse } from "@/lib/gbp-audit"

/** Bump when a field is renamed or removed; adding one keeps the version. */
export const AUDIT_JSON_FORMAT = "freeserp.gmb-audit.v1"

const pct = (r: number | null | undefined) => (r == null ? null : Math.round(r * 100))

export function auditCopyJson(data: GbpAuditResponse, meta: { exportedAt: string; reportUrl: string }) {
  const f = data.facts
  const r = data.report
  const b = f?.business
  const plan = data.aiPlan?.version === 2 ? data.aiPlan : null
  const profiles = f?.competitorProfiles ?? []
  const rs = r?.reviewStats
  const grid = f?.grid

  return {
    format: AUDIT_JSON_FORMAT,
    exportedAt: meta.exportedAt,
    reportUrl: meta.reportUrl,
    audit: {
      id: data.audit.id,
      createdAt: data.audit.createdAt,
      status: data.audit.status,
      score: r?.score ?? data.audit.score,
      keyword: f?.keyword ?? data.audit.keyword ?? f?.visibility?.keyword ?? null,
    },

    business: b
      ? {
          name: b.name,
          primaryCategory: b.category,
          additionalCategories: b.additionalCategories,
          description: b.description,
          descriptionLength: b.description?.length ?? 0,
          address: b.address,
          town: b.city,
          region: b.region,
          zip: b.zip,
          country: b.countryCode,
          phone: b.phone,
          website: b.website,
          mapsUrl: b.mapsUrl,
          claimed: b.isClaimed,
          status: b.currentStatus,
          rating: b.rating,
          reviewCount: b.reviewCount,
          ratingDistribution: b.ratingDistribution,
          photos: b.totalPhotos,
          hasLogo: !!b.logo,
          hasCoverPhoto: !!b.mainImage,
          priceLevel: b.priceLevel,
          // "monday": "07:00-15:00", or "closed"; null when the profile has no hours.
          hours: b.hours && Object.fromEntries(b.hours.map((h) => [h.day, h.open.length ? h.open.join(", ") : "closed"])),
          attributes: b.attributes,
          reviewTopics: b.placeTopics,
          links: b.links.map((l) => ({ type: l.type, url: l.url })),
        }
      : null,

    scores: r
      ? {
          overall: r.score,
          categories: r.categories.map((c) => ({ category: c.key, label: c.label, score: c.score, passed: c.passed, warned: c.warned, failed: c.failed })),
        }
      : null,

    // Every check, in the report's order. `found` is what the audit saw, `why` why it matters, `fix` what to do.
    checks: (r?.checks ?? []).map((c) => ({
      id: c.id,
      category: c.category,
      label: c.label,
      status: c.manual ? "manual" : c.status,
      priority: c.priority,
      found: c.value,
      why: c.detail,
      fix: c.fix,
    })),

    keywords: {
      main: f?.keyword ?? f?.visibility?.keyword ?? null,
      rankAtBusiness: f?.visibility?.rank ?? null,
      // The buying-intent Maps searches: where the business ranks, and who holds the top.
      searches: (f?.commercialRanks ?? []).map((s) => ({ keyword: s.keyword, rank: s.rank, top: s.top })),
    },

    reviews: {
      stats: rs
        ? {
            sampled: rs.sampled,
            replied: rs.replied,
            responseRatePct: pct(rs.responseRate),
            sampleAverage: rs.sampleAverage,
            newestAt: rs.newestAt,
            daysSinceNewest: rs.daysSinceNewest,
            last30Days: rs.last30?.count ?? null,
            last90Days: rs.last90?.count ?? null,
            medianReplyHours: rs.medianReplyHours == null ? null : Math.round(rs.medianReplyHours),
            negative: rs.negative,
            negativeUnanswered: rs.negativeUnanswered,
            negativeSharePct: pct(rs.negativeShare),
            keywordMentions: rs.keywordMentions ?? null,
          }
        : null,
      items: (f?.reviews?.items ?? []).map((v) => ({
        author: v.author,
        rating: v.rating,
        date: v.publishedAt ?? v.timeAgo,
        text: v.text,
        ownerReply: v.ownerAnswer,
        repliedAt: v.ownerAnsweredAt,
      })),
    },

    posts: f?.posts ? { count: f.posts.items.length, items: f.posts.items.map((p) => ({ date: p.publishedAt, text: p.text, url: p.url })) } : null,

    competitors: r
      ? {
          medianReviews: r.competitors.medianReviews,
          averageRating: r.competitors.avgRating,
          mostUsedCategory: r.competitors.topCategory?.name ?? null,
          // The businesses ranking near this one, with the listing details read for the top few.
          items: r.competitors.rows
            .filter((c) => !c.isTarget)
            .map((c) => {
              const p = profiles.find((x) => (c.cid && x.cid === c.cid) || x.rank === c.rank)
              return {
                rank: c.rank,
                name: c.title,
                rating: c.rating,
                reviews: c.reviewCount,
                primaryCategory: c.category,
                additionalCategories: p?.additionalCategories ?? null,
                photos: p?.totalPhotos ?? null,
                attributes: p?.attributes ?? null,
                website: c.website,
                address: c.address,
              }
            }),
        }
      : null,

    rankGrid: grid
      ? {
          keyword: grid.keyword,
          size: grid.gridSize,
          radiusMeters: grid.radiusMeters,
          metrics: grid.metrics,
          // ranks[row][col]: the business's position there; null = not in the top results, or the point failed.
          ranks: Array.from({ length: grid.gridSize }, (_, row) =>
            Array.from({ length: grid.gridSize }, (_, col) => grid.points.find((p) => p.row === row && p.col === col)?.rank ?? null),
          ),
        }
      : null,

    website: f?.website
      ? {
          url: f.website.finalUrl,
          status: f.website.status,
          https: f.website.https,
          title: f.website.title,
          metaDescription: f.website.metaDescription,
          h1: f.website.h1,
          mobileViewport: f.website.viewport,
          noindex: f.website.noindex,
          localBusinessSchema: f.website.localBusinessSchema,
          schemaTypes: f.website.schemaTypes,
          pageSpeed: f.website.psi,
          servicePages: f.website.servicePages,
          locationPages: f.website.locationPages,
          brokenLinks: f.website.brokenLinks.length,
        }
      : null,

    directories: f?.citations ? f.citations.sites.map((s) => ({ name: s.name, status: s.status, listingUrl: s.listingUrl })) : null,

    aiPlan: plan
      ? {
          generatedAt: plan.generatedAt,
          summary: plan.summary,
          readyToPaste: plan.suggestions ?? null,
          tasks: plan.tasks.map((t) => ({
            // The checklist's id: the check's own on a one-check task, how PMS ties a task's advice to its check.
            id: t.id,
            title: t.title,
            status: t.status,
            found: t.found,
            ...(t.solution && {
              priority: t.solution.priority,
              why: t.solution.why,
              steps: t.solution.steps,
              effort: t.solution.effort,
              impact: t.solution.impactNote,
              paste: t.solution.paste.map((p) => ({ label: p.label, text: p.text })),
            }),
          })),
        }
      : null,
  }
}
