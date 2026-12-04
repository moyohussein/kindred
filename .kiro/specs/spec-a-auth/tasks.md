# Spec A — Authentication and Profile: Tasks

Complete tasks in order. Each task should leave the codebase in a working, type-safe state.

## Task A-1: Project scaffold
- [x] Delete the existing Next.js-specific files (`app/`, `next.config.ts`, `next-env.d.ts`) and clear `package.json` scripts and dependencies.
- [x] Install dependencies:
  - Worker: `hono`, `zod`, `wrangler` (dev)
  - Frontend: `vite`, `@vitejs/plugin-react`, `react`, `react-dom`, `react-router-dom`, `tailwindcss`, `framer-motion`
  - Testing: `vitest`, `@cloudflare/vitest-pool-workers`
  - Types: `@types/react`, `@types/react-dom`, `typescript`
- [x] Create `wrangler.jsonc` with:
  - `name: "kindred"`
  - `main: "src/worker/index.ts"`
  - `compatibility_date: "2024-11-01"` (or the latest stable date)
  - `compatibility_flags: ["nodejs_compat"]`
  - `assets: { directory: "./dist", binding: "ASSETS", not_found_handling: "single-page-application" }`
  - Placeholder D1, KV, and AI bindings (IDs to be filled after `wrangler d1 create` and `wrangler kv namespace create`)
- [x] Run `npx wrangler types` to generate `worker-configuration.d.ts`.
- [x] Create `tsconfig.json` with `strict: true`, `moduleResolution: "bundler"`, and path alias `@shared/*` → `src/shared/*`.
- [x] Create `vite.config.ts` targeting `dist/` output.
- [x] Create `.dev.vars.example` with keys `SESSION_SECRET`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` and instructions.
- [x] Add `.dev.vars` to `.gitignore`.
- [x] Create `src/shared/types.ts` with stub exports (fill in details in later tasks).
- [x] Create `src/worker/index.ts` with a bare Hono app that returns `{ ok: true }` on `GET /health`.
- [x] Verify `npx wrangler dev` starts on port 8787 and `GET /health` returns 200.

## Task A-2: Session library
- [x] Implement `src/worker/lib/session.ts`:
  - `generateId(bytes = 32): string` — `crypto.getRandomValues`, returns hex string.
  - `signCookie(sessionId, secret): Promise<string>` — imports the secret as HMAC-SHA256 key, signs the UTF-8 sessionId, returns `${sessionId}.${base64url(sig)}`.
  - `verifyCookie(cookie, secret): Promise<string | null>` — splits on `.`, verifies HMAC with `crypto.subtle.verify` (constant-time), returns sessionId on success or null on failure.
  - `getSession(sessionId, kv): Promise<SessionData | null>` — `kv.get(key, 'json')`, returns null if missing.
  - `setSession(sessionId, data, kv): Promise<void>` — `kv.put(key, JSON.stringify(data), { expirationTtl: 604800 })`.
  - `deleteSession(sessionId, kv): Promise<void>` — `kv.delete(key)`.
- [x] Write `test/session.test.ts`:
  - Sign and verify a cookie — passes.
  - Verify with wrong secret — returns null.
  - Tampered sessionId (flip one char) — returns null.
  - Tampered signature — returns null.
  - `getSession` with unknown key — returns null.

## Task A-3: GitHub auth lib
- [x] Implement these functions in `src/worker/lib/github.ts`:
  - `exchangeCode(code, env): Promise<string>` — POST to `https://github.com/login/oauth/access_token`, parse `access_token` from the JSON response. Throw a typed `GitHubAuthError` if the response contains `error`.
  - `getUser(token): Promise<GitHubUser>` — GET `/user`, return `{ id: string, login: string, avatarUrl: string }`.
  - `getTopLanguages(userId, token, cache): Promise<Language[]>` — fetch repos, compute weights, fill defaults if < 3, cache in KV for 1 hour. Return `Language[]` sorted by weight desc.
- [x] Add types to `src/shared/types.ts`: `GitHubUser`, `Language`, `SessionData`.
- [x] Write `test/github.test.ts`:
  - `getTopLanguages` with a mix of repos returns top 5 sorted by weight.
  - A user with 0 repos returns exactly `["TypeScript", "Python", "JavaScript"]`.
  - A KV cache hit returns cached data without fetching repos again (mock `fetch`).

## Task A-4: Auth routes
- [x] Implement `src/worker/routes/auth.ts` with three Hono route handlers:
  - `GET /auth/login`: generate state with `generateId(16)`, set `__Host-state` cookie (HttpOnly, Secure, SameSite=Lax, Max-Age=600), redirect to `https://github.com/login/oauth/authorize?...`.
  - `GET /auth/callback`: read state cookie, compare to query param (400 on mismatch), call `exchangeCode`, `getUser`, `setSession`, sign cookie with `signCookie`, set `__Host-session` cookie (HttpOnly, Secure, SameSite=Lax, Max-Age=604800), clear state cookie, redirect to `/swipe`.
  - `POST /auth/logout`: verify session cookie, `deleteSession`, clear `__Host-session` cookie with `Max-Age=0`, return `{ ok: true }`.
- [x] Mount auth routes on the Hono app in `src/worker/index.ts`.
- [x] Add auth middleware for `/api/*` as described in the design.

## Task A-5: Profile route
- [x] Implement `src/worker/routes/profile.ts`:
  - `GET /api/profile`: read `session` from Hono context, call `getTopLanguages`, return `{ login, avatarUrl, languages }`.
- [x] Mount in `src/worker/index.ts`.

## Task A-6: React app scaffold and landing page
- [x] Create `src/web/main.tsx` with `ReactDOM.createRoot` and `<App />`.
- [x] Create `src/web/App.tsx` with `react-router-dom` routes: `/` → `<Landing />`, `/swipe` → `<Swipe />` (stub), `/matches` → `<Matches />` (stub). Wrap with `AuthProvider`.
- [x] Create `src/web/hooks/useAuth.ts`: calls `GET /api/profile`, stores result in React context, exposes `{ user, isLoading }`.
- [x] Create `src/web/components/Header.tsx`: shows avatar, "Kindred" text, and a sign-out button (POST `/auth/logout` then redirect to `/`).
- [x] Create `src/web/pages/Landing.tsx`:
  - Use the Kindred editorial design system, Manrope typography, calm neutral surfaces, and a responsive layout.
  - "Continue with GitHub" `<a href="/auth/login">` button with the primary green treatment.
  - If `?error=auth_failed` present, show dismissible error banner.
- [x] Add Tailwind CSS base styles and the Kindred theme tokens (cream, ink, forest green, muted orange) in `src/web/index.css`.
- [x] Verify: `npm run build` produces `dist/`, `npx wrangler dev` serves the React app at `/`, and clicking sign-in starts the OAuth flow.

## Task A-7: End-to-end auth test
- [x] Manually run the full OAuth flow on `localhost:8787`:
  - Visit `/` — landing page renders.
  - Click sign in — GitHub redirects to callback — session cookie set — land on `/swipe` stub.
  - Open DevTools — confirm no `accessToken` in any response body, cookie, or header.
  - Visit `/api/profile` — returns languages JSON.
  - Click sign out — `__Host-session` cleared — visit `/api/profile` — 401.
  - Visit `/swipe` signed out — redirected to `/`.
- [x] Record any failures and fix them before moving to Spec B.
