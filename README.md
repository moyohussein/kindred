# Kindred

Kindred helps developers discover open-source issues, follow contribution plans, and find projects to build with. Maintainers can register public repositories, publish project profiles, and connect GitHub Projects V2 boards to organize contribution opportunities.

Built on Cloudflare Workers + Hono + React 19 + Tailwind CSS 4 + framer-motion, with D1 (swipes/matches), KV (sessions, GitHub API cache), and Workers AI (contribution-plan generation).

## Live

The current deployment is available at:

`https://kindred.aqmhussein.workers.dev`

The Worker and D1 database are both named `kindred`.

## Setup

### 1. Prerequisites

- Node.js 20+
- A Cloudflare account (free tier works)
- A GitHub account (to create the OAuth app and sign in)

### 2. Cloudflare resources

The deployment uses a Worker and D1 database named `kindred`. If you are creating a fresh environment, update `wrangler.jsonc` and the commands below together with the new resource names and IDs.

```sh
npx wrangler d1 create kindred
# → copy database_id into wrangler.jsonc (binding: DB)

npx wrangler kv namespace create SESSIONS
# → copy id into wrangler.jsonc (binding: SESSIONS)

npx wrangler kv namespace create CACHE
# → copy id into wrangler.jsonc (binding: CACHE)
```

### 3. Database migrations

```sh
# local (dev)
npx wrangler d1 migrations apply kindred --local

# remote (production)
npx wrangler d1 migrations apply kindred --remote
```

This applies the full schema for swipes, saved issues, contribution tracking, and the Kindred project directory. Migration `0005_projects.sql` creates registered project listings and maintainer records.

### 4. Secrets

Local dev, copy the template and fill in values:

```sh
cp .dev.vars.example .dev.vars
```

`.dev.vars` (gitignored) should contain:

```
SESSION_SECRET=<random 32-byte base64>
GITHUB_CLIENT_ID=<from your OAuth app>
GITHUB_CLIENT_SECRET=<from your OAuth app>
```

Generate a session secret:

```sh
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

Production secrets on the deployed Worker:

```sh
npx wrangler secret put SESSION_SECRET
npx wrangler secret put GITHUB_CLIENT_ID
npx wrangler secret put GITHUB_CLIENT_SECRET
```

### 5. GitHub OAuth app

1. Go to <https://github.com/settings/developers> → **New OAuth App**.
2. Homepage URL: `https://kindred.aqmhussein.workers.dev`
3. Authorization callback URL: `https://kindred.aqmhussein.workers.dev/auth/callback`
4. Register, then generate a client secret.
5. Set the client ID and secret as Worker secrets (step 4 above).

For local development, register a second OAuth app with callback
`http://localhost:8787/auth/callback` and put its credentials in `.dev.vars`.

### 6. Local development

```sh
npm install
npx wrangler d1 migrations apply kindred --local
npm run dev        # wrangler dev on http://localhost:8787
```

The dev server serves both the Worker API and the built frontend. For frontend
hot-reload during development, run `npx vite` separately and point it at the worker.

Tests:

```sh
npx vitest run
```

### 7. Deploy

```sh
npm run build        # builds React app into dist/
npx wrangler deploy  # uploads worker + static assets
```

## Project layout

- `src/worker/` — Hono app: routes for auth, discovery, contributions, registered projects, and the public directory; GitHub Projects V2 GraphQL operations live in `src/worker/lib/projects-github.ts`.
- `src/web/` — React app: discovery deck, saved issues, contribution tracker, project registration form, project detail page, and maintainer workspace (`/projects/mine`).
- `src/shared/types.ts` — types shared between Worker and web.
- `src/worker/types.ts` — worker-only types: `Bindings`, `Variables`, `SessionData` (access token never reaches the web bundle).
- `migrations/` — D1 schema (0001 core, 0002 contributions, 0003 steps, 0004 plan provenance, 0005 projects).
- `test/` — vitest suites (pagination, list filters, scoring and score breakdown, public API, repository URLs, session, GitHub, cache, AI) plus the Playwright audits (`*-audit.mjs`) and e2e flows (`*-e2e.mjs`).

## How it works

1. **Sign in** — GitHub OAuth, session in a signed HttpOnly cookie, data in KV with
   7-day TTL. The GitHub token never reaches the browser.
2. **Feed** — searches open `good first issue` issues for your top languages, scores
   each (language match, labels, activity, assignment, body quality), and never shows
   an issue you already reviewed (D1 is the source of truth).
3. **Review** — drag or use the keyboard (←/→/Z). A right swipe saves an issue in D1
   and starts the contribution plan. A left swipe skips the issue.
4. **Saved issues** — each saved issue shows its contribution summary and 3–5 first
   steps (model: `@cf/meta/llama-4-scout-17b-16e-instruct`), with a template fallback
   if the AI request fails, a copy-to-clipboard plan, and a link to GitHub.
5. **Kindred projects** — maintainers verify a public GitHub repository, publish a project
   profile, and manage its listing. Project pages show live open issues from the repository.
6. **GitHub Projects V2** — maintainers can optionally reconnect with the `project`
   scope (alongside the repository and organization access already granted during
   registration) to attach an existing personal or organization board. Kindred can add repository issues and update the board's
   single-select Status field after an explicit action. The requested OAuth scopes are
   broader than these operations: `public_repo` and `project` both grant read/write access
   to their respective GitHub resources. Kindred's current code does not edit repository
   files or open pull requests. A GitHub App migration is recommended before expanding
   write operations or production automation.


## Registered projects (API)

- `GET /public/projects` lists published project profiles without sign-in. Optional query parameters: `q`, `category`, and `language`. The web app has no public directory page; these endpoints back the signed-in maintainer workspace and agents.
- `GET /public/projects/:slug` returns a public project profile.
- `GET /public/projects/:slug/issues` reads open issues from the connected public repository.
- `GET /public/projects` and `GET /public/projects/:slug/issues` take `limit`/`offset` and return
  `page: { limit, offset, total, nextOffset }`; the project list also accepts `q`, `category` and
  `language`, and the issue list accepts `q` and `label`.
- Registration and maintainer actions require GitHub sign-in at `/projects/new`. Kindred verifies the authenticated user's repository permission before publishing. Only public, non-archived repositories with `ADMIN`, `MAINTAIN`, or `WRITE` access qualify. `/auth/connect-repositories` requests `read:user public_repo read:org` only when repository verification needs the additional access. The `public_repo` scope includes read/write access to public repositories. The `read:org` scope reads organization membership.
- `GET /api/projects/github/boards` lists personal and organization Projects V2 boards where the signed-in user has write access (`minPermissionLevel: WRITE` and `viewerCanUpdate`). `/auth/connect-projects` additionally requests the `project` scope when a maintainer links a board. This scope grants read/write access to user and organization GitHub Projects. Kindred's current operations only read repository metadata/issues and update linked board items after user actions, but the OAuth grant itself is broader than those operations.
- A maintainer may link one existing Projects V2 board per Kindred project. Kindred can add repository issues to the linked board and update its single-select `Status` field. Disconnecting a board only removes the Kindred link; it does not delete or modify the GitHub board.

The Kindred listing is separate from a GitHub Projects V2 board. The repository remains the source of truth for issues and pull requests, while GitHub Projects remains the source of truth for board items and fields. The current listing supports one primary public repository and one optional linked GitHub Projects V2 board per Kindred project.

## Issue signals

- **Quiet** — no activity for more than 90 days.
- **Unassigned** — no comments and no assignee.
- **Recently opened** — opened in the last 14 days.

## Public API (read-only, for agents and scripts)

`GET /public/issues` answers "which open issues in these languages are worth doing?"
with no authentication and no personal data. It is the same GitHub search and
scoring the app uses, minus everything that belongs to a user.

```bash
curl 'https://kindred.aqmhussein.workers.dev/public/issues?lang=Rust,Go&label=good-first-issue&page=1'
```

| Param | Values |
| --- | --- |
| `lang` | 1–3 comma-separated languages (required) |
| `label` | `good-first-issue` (default) or `help-wanted` |
| `page` | 1–5 |
| `profile` | 1–3 languages to rank against; omit to score without language fit (max 60) |

Each card carries `score` plus `scoreBreakdown.signals`, so a caller can explain
the ranking instead of inventing one. Responses are cached for 5 minutes, capped
at 3 languages and 5 pages, and return `429 { retryAfter }` when GitHub throttles.

Full description for agents: [`/llms.txt`](https://kindred.aqmhussein.workers.dev/llms.txt)
(source: `public/llms.txt`). The route lives in `src/worker/routes/public-api.ts`
behind no auth middleware, sharing `src/worker/lib/feed.ts` with the signed-in feed.

For production traffic, set a server-side token so searches are not limited to
GitHub's anonymous quota: `npx wrangler secret put GITHUB_TOKEN`.
