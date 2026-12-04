---
inclusion: always
---

# Tech Stack and Constraints

## Runtime
Cloudflare Workers — module syntax, TypeScript strict mode, deployed with Wrangler.
- Set a recent `compatibility_date` (2024-11-01 or later) in `wrangler.jsonc`.
- Enable the `nodejs_compat` compatibility flag.
- Never use Node.js-only packages (`fs`, `path`, `crypto` from Node, etc.). Use Web APIs: `fetch`, `crypto.subtle`, `URL`, `Request`, `Response`, `TextEncoder`, `ReadableStream`.
- No filesystem reads or writes at runtime.
- No `process.env` — secrets and bindings come from the `env` parameter of the Worker handler.
- No module-level mutable state that persists between requests (Workers may be reused but you cannot rely on it; treat each request as stateless).

## Router
Hono — thin route handlers, logic lives in `src/worker/lib/`.

## Frontend
Vite + React 19 + Tailwind CSS 4, built to `dist/` and served by the same Worker through the `ASSETS` Workers Static Assets binding with single-page-app fallback (all non-API, non-asset paths serve `index.html`).

Swipe animations: framer-motion (use `m.div` and `AnimatePresence` for drag and card transitions).
Respect `prefers-reduced-motion`: check `window.matchMedia('(prefers-reduced-motion: reduce)')` and disable tilt and drag animations when set.

## Auth
GitHub OAuth written directly in the Worker — no Passport, no Auth.js.
- Session = a signed HttpOnly Secure SameSite=Lax cookie containing a random session ID.
- Cookie signature = HMAC-SHA256 via `crypto.subtle` using `SESSION_SECRET`.
- Session data (GitHub token, user id, login, avatar) stored in `SESSIONS` KV with 7-day TTL.
- The GitHub access token never leaves the Worker; the client only sees `login`, `avatarUrl`, and `languages`.

## GitHub API
Plain `fetch` to `https://api.github.com` — no Octokit, no SDK. Keep the bundle small and Node-free.
Endpoints used:
- `GET /user` — load profile after OAuth
- `GET /users/:login/repos?per_page=100&sort=pushed` — derive top languages
- `GET /search/issues?q=label:"good+first+issue"+language:X+type:issue+state:open` — issue feed

Always send `Accept: application/vnd.github+json` and `X-GitHub-Api-Version: 2022-11-28`.
On a 403/429 with `X-RateLimit-Remaining: 0`, return HTTP 429 with `Retry-After` to the client.

## Storage
- **D1** (`env.DB`) — swipes and matches. Durable, consistent. The source of truth for which issues the user has seen.
- **KV** — two namespaces:
  - `env.SESSIONS` — session data, 7-day TTL. Eventually consistent; fine for auth.
  - `env.CACHE` — GitHub API response cache, 5-minute TTL per key. Eventually consistent; fine for a feed cache.
- Never use KV for swipes or matches — KV is eventually consistent and would allow a swiped issue to reappear.

## AI
`env.AI` Workers AI binding. Model: `@cf/meta/llama-4-scout-17b-16e-instruct` (verified in the [Workers AI model catalog](https://developers.cloudflare.com/workers-ai/models/): `@cf/meta/llama-3.1-8b-instruct` no longer exists and all Llama 3.1/3.2 instruct variants are deprecated as of 2026-11-20).
- Ask for JSON only. Parse with zod.
- Apply an 8-second timeout (`Promise.race` with a `setTimeout` rejection).
- If the AI call fails, times out, or returns invalid JSON, save a template blurb built from the issue labels and the user's languages.

## Validation
zod — validate every route body and query parameter. No `any` types anywhere.

## Testing
Vitest with `@cloudflare/vitest-pool-workers` — runs tests inside a real Workers environment.
Test files live in `test/`.

## Bindings declared in wrangler.jsonc
| Binding name | Type | Purpose |
|---|---|---|
| DB | D1 | Swipes and matches |
| SESSIONS | KV | Session storage |
| CACHE | KV | GitHub API cache |
| AI | Workers AI | Blurb generation |
| ASSETS | Static Assets | Serve the React build |

Secrets (never hard-code): `SESSION_SECRET`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`.
Local dev: put secrets in `.dev.vars`, add to `.gitignore`, commit only `.dev.vars.example`.

Run `npx wrangler types` after any binding change to regenerate `worker-configuration.d.ts`.

## Subrequest budget
Free plan: 50 subrequests per invocation.
- `/api/issues` makes at most one GitHub search per language (max 3 languages = max 3 GitHub calls), plus up to 1 KV read and 1 KV write. Total ≤ 8.
- Cache hits must skip GitHub calls entirely.
- Keep scoring to simple loops and arithmetic. Strip markdown with a small regex, not a library.

## Code style
- No `any`. Use `unknown` and narrow with zod or type guards.
- Named exports only (no default exports except React page components).
- Thin route handlers — route files only parse input, call a lib function, and return a response.
- Pure functions in `src/worker/lib/`; each lib file is independently testable.
- Prefer `const` and immutable data. Avoid mutation.
- Error responses are JSON: `{ error: string }`.
