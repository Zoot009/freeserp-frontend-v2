import { fileURLToPath } from 'url'
import path from 'path'
import createNextIntlPlugin from 'next-intl/plugin'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

const withNextIntl = createNextIntlPlugin() // reads ./i18n/request.ts

const MARKETING_URL = 'https://freeserp.com'

// The app is never indexed, on any path: the marketing site (freeserp.com) is what
// ranks. A header rather than only page metadata, so it also covers pages that set
// their own robots, ones added later, and non-HTML responses. robots.txt must keep
// allowing these paths, or Google can never fetch them to see the header.
const NOINDEX = { key: 'X-Robots-Tag', value: 'noindex, nofollow' }

/** A 307 for `source`, plus its /en|es|fr|de-prefixed twin (see redirects() below). */
const withLocales = (source, destination) => [
  { source, destination, permanent: false },
  { source: `/:locale(en|es|fr|de)${source}`, destination: `/:locale${destination}`, permanent: false },
]

/** @type {import('next').NextConfig} */
const nextConfig = {
  // A self-contained server (.next/standalone) for our own VPS; Vercel ignores it.
  output: 'standalone',
  // Slow /api calls relayed to the backend get 120s, as on Vercel; Next's own limit is 30s.
  experimental: { proxyTimeout: 120_000 },
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'cdn.sanity.io',
        pathname: '/**',
      },
    ],
  },
  turbopack: {
    root: __dirname,
  },
  // /dashboard/llm-tracker retired: the DataForSEO LLM Mentions archive is gone,
  // and the AI Prompt Tracker that lived under it is now a top-level route.
  //
  // These run BEFORE proxy.ts (next.config redirects precede middleware), so
  // next-intl has not normalised the path yet and each locale prefix is matched
  // explicitly. localePrefix is 'as-needed', so English is the unprefixed pair.
  // `en` is matched too because /en/dashboard/... is reachable if someone pastes it.
  //
  // 307, not 308: /dashboard/* is behind auth and never indexed, so a permanent
  // redirect buys no SEO and costs reversibility — browsers cache a 308
  // indefinitely. These are a migration aid for bookmarks and open tabs.
  async redirects() {
    return [
      // The prompt tracker moved: deep trails map one-for-one.
      { source: '/dashboard/llm-tracker/prompts', destination: '/dashboard/ai-prompt-tracker', permanent: false },
      { source: '/dashboard/llm-tracker/prompts/:path*', destination: '/dashboard/ai-prompt-tracker/:path*', permanent: false },
      { source: '/:locale(en|es|fr|de)/dashboard/llm-tracker/prompts', destination: '/:locale/dashboard/ai-prompt-tracker', permanent: false },
      { source: '/:locale(en|es|fr|de)/dashboard/llm-tracker/prompts/:path*', destination: '/:locale/dashboard/ai-prompt-tracker/:path*', permanent: false },

      // The archive itself is gone; its entry point lands on the surviving tool.
      // Deliberately collapses to the root rather than forwarding :path* — the
      // archive's deep paths have no equivalent, and an unconsumed source param
      // would be appended to the destination as ?path=...
      { source: '/dashboard/llm-tracker', destination: '/dashboard/ai-prompt-tracker', permanent: false },
      { source: '/dashboard/llm-tracker/:path*', destination: '/dashboard/ai-prompt-tracker', permanent: false },
      { source: '/:locale(en|es|fr|de)/dashboard/llm-tracker', destination: '/:locale/dashboard/ai-prompt-tracker', permanent: false },
      { source: '/:locale(en|es|fr|de)/dashboard/llm-tracker/:path*', destination: '/:locale/dashboard/ai-prompt-tracker', permanent: false },

      // Retired dashboard pages (deleted in git history) and old or mistyped tool
      // URLs, which all 404'd. Same 307 reasoning as above.
      ...withLocales('/dashboard/home', '/dashboard'),
      ...withLocales('/dashboard/delivery-work', '/dashboard'),
      ...withLocales('/dashboard/onpage-audit', '/dashboard/page-audit'),
      ...withLocales('/dashboard/onpage-audit/results', '/dashboard/page-audit'),
      ...withLocales('/ranking-checker', '/dashboard/serp-checker'),
      ...withLocales('/serp-dashboard', '/dashboard/serp-checker'),
      ...withLocales('/google-map-audit', '/dashboard/google-maps-audit'),
      ...withLocales('/audit-site', '/dashboard/site-audit'),
      ...withLocales('/chat-ai', '/dashboard/chatbot-builder'),

      // Addresses people type or other sites link (all 404'd on 2026-12-03).
      ...withLocales('/register', '/signup'),
      ...withLocales('/sign-up', '/signup'),
      ...withLocales('/auth/signup', '/signup'),
      ...withLocales('/signin', '/login'),
      ...withLocales('/sign-in', '/login'),
      ...withLocales('/auth/signin', '/login'),
      ...withLocales('/auth/login', '/login'),
      ...withLocales('/forgot', '/forgot-password'),
      ...withLocales('/home', '/dashboard'),
      ...withLocales('/projects', '/dashboard/projects'),
      ...withLocales('/billing', '/dashboard/billing'),
      ...withLocales('/dashboard/rank-tracker', '/dashboard/projects'),
      // A project's own page is its keyword table; the bare project URL 404'd.
      ...withLocales('/dashboard/project/:id', '/dashboard/project/:id/keywords'),

      // Case-study pages moved to the marketing site; links shared from the app host keep working.
      {
        source: '/team-b4ada0c0962365f0cd6a669c/agency/:agency/casestudy/:client',
        destination: `${MARKETING_URL}/team-b4ada0c0962365f0cd6a669c/agency/:agency/casestudy/:client`,
        permanent: false,
      },
    ]
  },
  async rewrites() {
    const backendUrl = process.env.BACKEND_URL || 'http://localhost:3003'
    return [
      {
        source: '/api/:path*',
        destination: `${backendUrl}/api/:path*`,
      },
    ]
  },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'Cross-Origin-Opener-Policy',   value: 'same-origin-allow-popups' },
          { key: 'X-Content-Type-Options',        value: 'nosniff' },
          { key: 'X-Frame-Options',               value: 'SAMEORIGIN' },
          { key: 'X-XSS-Protection',              value: '1; mode=block' },
          { key: 'Referrer-Policy',               value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy',            value: 'camera=(), microphone=(), geolocation=()' },
          NOINDEX,
          {
            key: 'Strict-Transport-Security',
            value: 'max-age=63072000; includeSubDomains; preload',
          },
        ],
      },
    ]
  },
}

export default withNextIntl(nextConfig)
