# Spec D — Matches and AI Blurb: Tasks

Prerequisite: Spec C is complete, swipes are recorded in D1, and the UI deck works end-to-end.

## Task D-1: AI library
- [x] Verify the current model ID for `@cf/meta/llama-3.1-8b-instruct` in the [Workers AI catalog](https://developers.cloudflare.com/workers-ai/models/). Update if the ID has changed.
- [x] Implement `src/worker/lib/ai.ts` with `generateBlurb` and `templateBlurb` exactly as designed in design.md.
- [x] Write `test/ai.test.ts`:
  - Valid JSON from mock AI → parsed blurb and steps returned.
  - Invalid JSON from mock AI → template fallback, no throw.
  - Timeout (mock `Promise.race`) → template fallback, no throw.
  - `blurb` > 60 words is truncated with `…`.
  - Template always returns `steps.length >= 3`.

## Task D-2: Matches routes
- [x] Implement `src/worker/routes/matches.ts`:
  - `POST /api/matches/:issueId/blurb` — full flow from design.md.
  - `GET /api/matches` — query and deserialise, return `Match[]`.
  - `DELETE /api/matches/:issueId` — delete match only, not swipe.
- [x] Mount in `src/worker/index.ts`.
- [x] Add `Match` type to `src/shared/types.ts`.

## Task D-3: MatchCard component
- [x] Create `src/web/components/MatchCard.tsx`:
  - Props: `match: Match`, `blurbStatus: 'loading' | 'done' | 'error'`, `onRemove: () => void`.
  - Loading state: "Preparing your contribution plan..." with animated skeleton lines.
  - Done state: blurb paragraph + numbered steps list.
  - "Copy plan" button: writes `${blurb}\n\n${steps.map((s,i) => `${i+1}. ${s}`).join('\n')}` to `navigator.clipboard.writeText(...)`. Shows "Copied! ✓" for 2 seconds.
  - "View on GitHub ↗" link: `href={match.issue.url}`, `target="_blank" rel="noopener noreferrer"`.
  - "Remove" (✕) button: calls `onRemove()`, which triggers `DELETE /api/matches/:id` and removes the card optimistically.

## Task D-4: MatchList component and Matches page
- [x] Create `src/web/components/MatchList.tsx`:
  - Props: `matches: Match[]`, `blurbStatuses: Record<string, 'loading' | 'done' | 'error'>`, `onRemove: (issueId: string) => void`.
  - Renders a `MatchCard` for each match.
  - Empty state: "No saved issues yet. Browse recommendations and keep the issues you want to contribute to." + link to `/swipe`.
- [x] Implement `src/web/pages/Matches.tsx`:
  - On mount, fetches `GET /api/matches`.
  - Maintains `blurbStatuses` map.
  - On right-swipe events (via context or query param), starts the blurb request and updates status.
  - Renders `<MatchList>`.

## Task D-5: Wire blurb trigger to swipe flow
- [x] In `src/web/hooks/useIssues.ts`, after a successful right swipe (`matchCreated: true`), immediately call `POST /api/matches/:issueId/blurb` and update blurb status in context/state.
- [x] Expose blurb status state via a React context or prop so `Matches.tsx` can read it.
- [x] When navigating to `/matches` right after a swipe, the new match card shows the loading state until the blurb resolves.

## Task D-6: Polish and final integration
- [x] Add a navigation link to `/matches` in `Header.tsx` with an unread count badge (count of matches with no blurb yet, if any).
- [x] Ensure all error states have user-facing messages (blurb failed → still shows template, no crash).
- [x] Run the full test suite: `npx vitest run` — all tests pass.

## Task D-7: Deployment prep
- [x] Create the production Cloudflare resources:
  - `npx wrangler d1 create kindred` → paste ID into `wrangler.jsonc`.
  - `npx wrangler kv namespace create SESSIONS` → paste ID.
  - `npx wrangler kv namespace create CACHE` → paste ID.
- [x] Apply migrations remotely: `npx wrangler d1 migrations apply kindred --remote`.
- [x] Set secrets: `npx wrangler secret put SESSION_SECRET`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`.
- [x] Create a production GitHub OAuth app with callback `https://<your-worker>.workers.dev/auth/callback`.
- [x] Run `npm run build` then `npx wrangler deploy`. (Deployed: https://kindred.aqmhussein.workers.dev)
- [~] Test the full flow on the live URL from a mobile browser. (All server-side checks pass: login redirect carries the real client ID, GitHub accepts the app + callback; remaining is the user's manual mobile test.)
- [x] Write `README.md` covering: D1/KV creation commands, migration commands, secret setup, OAuth app creation, local dev (`wrangler dev`), and deploy (`wrangler deploy`).
