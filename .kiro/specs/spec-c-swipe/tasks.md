# Spec C — Swipe Deck and D1: Tasks

Prerequisite: Spec B is complete, the feed returns real scored issues, and `migrations/0001_init.sql` exists.

## Task C-1: D1 migration
- [x] Confirm `migrations/0001_init.sql` contains the `swipes` and `matches` tables and the `idx_swipes_user_time` index as defined in design.md.
- [x] Run `npx wrangler d1 migrations apply kindred` locally and verify the tables exist.
- [x] Add a `IssueCardSchema` zod object to `src/worker/lib/validation.ts` (or inline in swipes route) that mirrors `IssueCard` from shared types — used to validate the POST body.

## Task C-2: Swipe routes
- [x] Implement `src/worker/routes/swipes.ts`:
  - `POST /api/swipes`: parse body with `SwipeBody` zod schema, `db.batch` insert swipe + match (if right), return `{ ok: true, matchCreated: boolean }`. Handle primary key conflicts with `INSERT OR IGNORE`.
  - `DELETE /api/swipes/last`: query latest swipe, delete from both tables, return `{ ok: true, issueId: string | null }`.
- [x] Mount in `src/worker/index.ts`.
- [x] Manual test: POST a swipe, then GET `/api/issues` with the same lang — the swiped issue is absent.

## Task C-3: Badge component
- [x] Create `src/web/components/Badge.tsx`:
  - Props: `type: Badge` ('ghost' | 'cursed' | 'fresh').
  - Quiet: neutral chip, `title="No activity for more than 90 days"`.
  - Unassigned: green chip, `title="Zero comments and no assignee"`.
  - Recently opened: muted accent chip, `title="Opened within the last 14 days"`.
  - Keep badge labels text-first and avoid decorative emoji.
  - Each chip has `role="img"` and an `aria-label`.

## Task C-4: IssueCard component
- [x] Create `src/web/components/IssueCard.tsx`:
  - Props: `issue: IssueCard`, `style?: React.CSSProperties` (for framer-motion transforms).
  - Layout matches the design.md wireframe.
  - Keeps issue content readable while the card tilts subtly with horizontal drag.
  - Shows understated Save/Pass drag cues, without decorative emoji or oversized stamp graphics.
  - Renders `<Badge />` for each badge in `issue.badges`.
  - Truncates title at 2 lines (`line-clamp-2`).
  - Truncates excerpt at 3 lines (`line-clamp-3`).

## Task C-5: SwipeDeck component
- [x] Create `src/web/components/SwipeDeck.tsx`:
  - Props: `cards: IssueCard[]`, `onSwipe: (issue, direction) => void`, `prefersReducedMotion: boolean`.
  - Internal state: `topIndex` (which card is on top).
  - Renders at most 3 cards as a stack using `AnimatePresence` and `m.div`.
  - Top card is draggable on x-axis (`drag="x"` when `!prefersReducedMotion`).
  - `dragX` MotionValue passed to the top `IssueCard` for subtle drag feedback.
  - On drag end: if `|offset| > 120`, call `onSwipe` and animate card off-screen; else spring back.
  - Cards 2 and 3 are scaled and translated to create depth (scale 0.95/0.90, y 10/20).
  - When `prefersReducedMotion`: disable drag and tilt; swipes still fire via controls.
  - Expose a `triggerSwipe(direction)` method via `useImperativeHandle` for keyboard/button use.

## Task C-6: Controls and keyboard
- [x] Add Save, Pass, and Undo (↩️) buttons below the card deck:
  - All three are `<button>` elements with `type="button"`, visible focus rings, and descriptive `aria-label`.
  - Save/Pass: call `deckRef.current?.triggerSwipe('right'/'left')`.
  - Undo: calls the undo handler.
- [x] Add a `useEffect` keyboard listener on the Swipe page for `ArrowRight`, `ArrowLeft`, and `Z` keys.
- [x] Add an ARIA live region (`aria-live="polite"`) that announces: "Saved {issue.title}" or "Skipped  {issue.title}" after each swipe.

## Task C-7: `useIssues` hook and Swipe page
- [x] Create `src/web/hooks/useIssues.ts`:
  - Fetches `GET /api/issues?lang={langs}&page={page}` on mount.
  - Maintains a queue (`IssueCard[]`) and a local set of swiped IDs (to prevent flash before the next API call).
  - Triggers prefetch when `queue.length < 5` and a next page exists.
  - Exposes `recordSwipe(issue, direction)`: optimistic remove + API call + rollback on failure.
  - Exposes `undoLast()`: API call, prepend returned issue to queue front.
- [x] Implement `src/web/pages/Swipe.tsx`:
  - Calls `useIssues`.
  - Renders `<SwipeDeck>` with the first 3 issues from queue.
  - Handles empty state with `<EmptyState>` component.
  - Shows a toast/banner on API failure ("We could not save your decision. The issue has been restored. Please try again.").
- [x] Create `src/web/components/EmptyState.tsx`: "You have reviewed the current recommendations. Try another language or check back later." with a language picker (simple `<select>` or button group for TypeScript/Python/JavaScript/Go/Rust).

## Task C-8: End-to-end swipe test
- [x] With `npx wrangler dev` and a signed-in session:
  - Load `/swipe` — 3 cards visible.
  - Drag card right > 120px — card flies off, next card comes forward.
  - Keyboard: press ArrowLeft — skip animation.
  - Press Z — card restores; check D1 (swipe row deleted).
  - Reload page — previously swiped issues not shown.
  - Sign in on a second tab — same swiped issues absent (D1 is per user, not session).
  - Disconnect network, swipe — card restores, error message shows.
- [x] `npx vitest run` — all tests still pass.
