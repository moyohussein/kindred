# Kindred

A swipe-based discovery app for GitHub issues. Sign in with GitHub, get issue cards matched to your top languages, save the issues worth exploring, and receive an AI-generated contribution plan with context and first steps.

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

This creates the `swipes` and `matches` tables plus the `idx_swipes_user_time` index.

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

- `src/worker/` — Hono app: routes (auth, profile, issues, swipes, matches) and pure
  lib functions (session, github, scoring, cache, ai).
- `src/web/` — React app: discovery deck, saved issues page, and components.
- `src/shared/types.ts` — types shared between Worker and web.
- `migrations/` — D1 schema.
- `test/` — vitest suites (scoring, session, github, cache, ai).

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

## Issue signals

- **Quiet** — no activity for more than 90 days.
- **Unassigned** — no comments and no assignee.
- **Recently opened** — opened in the last 14 days.
