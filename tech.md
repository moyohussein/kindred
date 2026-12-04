# Kindred — Tech Stack

## Runtime
Cloudflare Workers — TypeScript, Wrangler, `nodejs_compat` flag.

## Router
Hono (thin route handlers, logic in `src/worker/lib/`)

## Frontend
Vite + React 19 + Tailwind CSS 4 + framer-motion, served from the same Worker via Workers Static Assets with SPA fallback.

## Auth
GitHub OAuth, written by hand in the Worker. Session = HMAC-SHA256 signed cookie pointing to KV data. Token never reaches the browser.

## Storage
- D1 (SQLite) — swipes and matches (consistent, source of truth)
- KV (`SESSIONS`) — session data, 7-day TTL
- KV (`CACHE`) — GitHub API cache, 5-minute TTL

## AI
Workers AI binding — `@cf/meta/llama-4-scout-17b-16e-instruct` (verified 2026; `@cf/meta/llama-3.1-8b-instruct` removed from catalog, Llama 3.1/3.2 variants deprecated), JSON-only prompt, 8s timeout, template fallback.

## Validation
zod — every route input validated, no `any` types.

## Testing
Vitest + `@cloudflare/vitest-pool-workers`

## Bindings
| Name | Type |
|---|---|
| DB | D1 |
| SESSIONS | KV |
| CACHE | KV |
| AI | Workers AI |
| ASSETS | Static Assets |

## Secrets
`SESSION_SECRET`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` — from env / `.dev.vars` locally.

## Constraints
- No Node-only packages, no filesystem, no `process.env`, no module-level mutable state.
- Max 50 subrequests/invocation (free plan). Feed uses ≤ 5 GitHub calls + 2 KV ops.
- CPU budget: scoring is arithmetic loops only.
