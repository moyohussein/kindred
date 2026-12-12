# Kindred — Tech Stack

## Runtime
Cloudflare Workers — TypeScript, Wrangler, `nodejs_compat` flag.

## Router
Hono (thin route handlers, logic in `src/worker/lib/`). Route handlers share one
`Bindings`/`Variables`/`AppEnv` definition from `src/worker/types.ts`, and `app.onError` maps any
unhandled failure onto the same `{ error: string }` body the web client parses.

Routes: `auth`, `profile`, `issues`, `swipes`, `matches`, `contributions`, `projects` (under
`/api/*`, session required), `membership` (also `/api/projects`, plus `/api/users/me` and
`/api/project-invitations` sub-routers) and `public-api` (mounted at `/public`, no session). The web
app's project pages are `/projects/directory` (public directory), `/projects/mine` (Joined /
Managed / Following workspace), `/projects/new` (registration), `/projects/:slug` (project detail),
`/projects/:slug/workspace` (contributor workspace) and `/projects/:slug/members` (maintainer
members dashboard); `/public/projects` serves the same directory data to agents.

## Frontend
Vite + React 19 + Tailwind CSS 4 + framer-motion, served from the same Worker via Workers Static Assets with SPA fallback.

### Data fetching
TanStack React Query owns every API read and write (`src/web/api/`). Query keys live in `api/keys.ts`, read hooks in `api/queries.ts`, write hooks in `api/mutations.ts`; pages never call `fetch` directly. Mutations patch the cache optimistically and invalidate the lists they touch, so `Header`, the feed and the tracker all update from one cache.

### Public API
`GET /public/issues` (`src/worker/routes/public-api.ts`) is mounted outside the `/api/*` auth middleware: read-only, no per-user data, CORS open, cached 5 minutes, capped at 3 languages and 5 pages. It shares `src/worker/lib/feed.ts` (search + KV cache) with the signed-in feed. Agent-facing docs live in `public/llms.txt` (served at `/llms.txt`). An optional `GITHUB_TOKEN` secret raises the GitHub search quota; without it the endpoint searches anonymously.

### List endpoints
Every list is paginated and filtered server-side — never in the browser, so filters apply to the whole table rather than the loaded page.

| Endpoint | Query params |
| --- | --- |
| `GET /api/issues` | `lang` (1–3 comma-separated), `page` |
| `GET /api/matches` | `limit` (≤50), `offset`, `q`, `language` |
| `GET /api/swipes/skipped` | `limit`, `offset`, `q`, `language` |
| `GET /api/contributions` | `limit`, `offset`, `q`, `language`, `status` |
| `GET /api/projects` | `limit`, `offset`, `q`, `category`, `language` |
| `GET /api/projects/mine` | `limit`, `offset`, `q`, `category`, `language` |
| `GET /api/projects/:slug/issues` | `limit`, `offset`, `q`, `label` |
| `GET /public/projects` | `limit`, `offset`, `q`, `category`, `language` |
| `GET /public/projects/:slug/issues` | `limit`, `offset`, `q`, `label` |
| `GET /public/projects/:slug/members` | opt-in public members only |

### Project membership
Follows, join requests, invitations and membership state are separate from GitHub repository
permissions — joining Kindred never grants repo or Projects V2 access. All membership routes live in
`src/worker/routes/membership.ts` with authorization in `src/worker/lib/membership.ts`
(`canTransition` state machine, `canManageMembers`, invitation token hashing):

- Viewer context: `GET /api/projects/:projectId/membership` (accepts id or slug).
- Join / leave / visibility: `POST|DELETE|PATCH /api/projects/:projectId/(join|membership)`.
- Follows: `POST|DELETE /api/projects/:projectId/follow`.
- Applications: `POST|DELETE /api/projects/:projectId/join-requests`; maintainer review via
  `GET /api/projects/:projectId/members` + `/membership-requests`, approve/decline on
  `/membership-requests/:requestId/(approve|decline)`, removal via `DELETE /members/:userId`.
- Invitations (invitation-only projects): `POST|GET /api/projects/:projectId/invitations`,
  revoke via `DELETE /invitations/:invitationId`, accept/decline via
  `POST /api/projects/:projectId/invitations/:invitationId/(accept|decline)` (invited user only).
  Tokens are 32 random bytes, HMAC-hashed with `SESSION_SECRET` at rest, single-use and expiring;
  only hashes are stored and never returned.
- Contributor workspace: `GET /api/projects/:projectId/workspace`, onboarding toggles via
  `PATCH /api/projects/:projectId/onboarding`.
- Settings and analytics: `GET|PATCH /api/projects/:projectId/membership-settings`,
  `GET /api/projects/:projectId/membership-overview`.
- Per-user lists: `GET /api/users/me/projects/(joined|following)`, `/join-requests`, `/invitations`.

Membership changes append to `project_membership_events` (auditable, no in-app notification system
exists yet). Migration `0006_project_memberships.sql` adds `project_memberships` (unique per
project+user, statuses pending/active/declined/left/removed, opt-in `is_public`), `project_follows`,
`project_invitations` and the events table, plus `joining_policy`, `contribution_guidelines`,
`community_links_json` and `onboarding_json` on `kindred_projects`.

Paged responses carry `page: { limit, offset, total, nextOffset }`; `nextOffset` is `null` on the last page. Helpers: `src/worker/lib/pagination.ts`, `src/worker/lib/list-filter.ts` (issue snapshots) and
`src/worker/lib/project-query.ts` (projects and their issues). Project issue lists are filtered
and paged in the worker over the repository's open issues, and return `facets.labels` so the
label picker never hides its own options.

## Auth
GitHub OAuth, written by hand in the Worker. Session = HMAC-SHA256 signed cookie pointing to KV data. Token never reaches the browser.

## Storage
- D1 (SQLite) — swipes, matches, contributions and their steps/events, registered
  projects, and project membership/follows/invitations/events (source of truth). Schema lives in
  `migrations/` (0001 core, 0002 contributions, 0003 steps, 0004 plan provenance, 0005 projects,
  0006 project memberships).
- KV (`SESSIONS`) — session data, 7-day TTL
- KV (`CACHE`) — GitHub API cache, 5-minute TTL

## AI
Workers AI binding — `@cf/meta/llama-4-scout-17b-16e-instruct` (verified 2026; `@cf/meta/llama-3.1-8b-instruct` removed from catalog, Llama 3.1/3.2 variants deprecated), JSON-only prompt, 8s timeout, template fallback.

## Validation
zod — every route input validated, no `any` types.

## Testing
Vitest, `environment: 'node'`, for worker and shared logic (`npm run check` runs typecheck + unit
tests). The suites cover pure functions — pagination, list filters, scoring and its breakdown,
public API contracts, session signing, GitHub parsing, AI fallback — so they need no bindings.
Anything that needs a real Worker (D1, KV, the D1 batch paths) is exercised end to end by the
browser suites below, which run against `wrangler dev`.

Browser suites, all Playwright against a running `npm run dev`:
- `npm run test:audit` — `test/ui-sdk-audit.mjs` (every interactive element must be a ui-sdk part; no raw form controls in `src/web`) and `test/button-audit.mjs` (every control on every page).
- `npm run test:e2e` — seeds a signed session per user via `scripts/seed-sessions.mjs`, then runs the plan, workspace and contributions flows.
- CI (`.github/workflows/ci.yml`) runs typecheck, unit tests and build, then the two audits against `wrangler dev`.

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
