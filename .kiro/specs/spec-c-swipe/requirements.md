# Spec C — Swipe Deck and D1: Requirements

## Overview
The swipe deck is the core interaction surface. It presents issue cards as a draggable stack, records swipe decisions in D1, and supports undo. Swipes must persist across reloads and devices.

## Requirements (EARS notation)

### Card stack presentation
1. **WHEN** the user visits `/swipe` while signed in, **THE SYSTEM SHALL** display the top 3 issues from the feed as a stacked card arrangement, with the highest-scored card on top.
2. **THE SYSTEM SHALL** show each card's repo name, star count, issue title, body excerpt (≤ 400 chars), primary language chip, and all computed badges.
3. **WHEN** fewer than 5 cards remain in the client's current batch, **THE SYSTEM SHALL** prefetch the next page of issues and append them to the queue without interrupting the user.

### Drag-to-swipe
4. **WHEN** the user drags a card more than 120px horizontally and releases, **THE SYSTEM SHALL** animate the card off-screen in the drag direction and record the swipe.
5. **WHEN** the drag distance is less than 120px, **THE SYSTEM SHALL** animate the card back to its resting position.
6. **WHILE** the user is dragging, **THE SYSTEM SHALL** tilt the card subtly in proportion to the drag offset and show restrained Save or Pass cues as appropriate. Keep issue content readable and avoid decorative effects.

### Button and keyboard controls
7. **WHEN** the user presses the **right arrow key** or clicks the **Save** button, **THE SYSTEM SHALL** animate a right swipe identically to a drag-right release.
8. **WHEN** the user presses the **left arrow key** or clicks the **Pass** button, **THE SYSTEM SHALL** animate a left swipe identically to a drag-left release.
9. **WHEN** the user presses **Z** or clicks the **Undo** button, **THE SYSTEM SHALL** call `DELETE /api/swipes/last` and restore the most recently swiped card to the top of the stack.

### Recording swipes
10. **WHEN** a swipe is recorded (by drag, button, or keyboard), **THE SYSTEM SHALL** send `POST /api/swipes` with `{ issue: IssueCard, direction: "right" | "left" }` optimistically and remove the card from the visible stack immediately.
11. **IF** the swipe request fails, **THE SYSTEM SHALL** restore the card to the top of the stack and display a brief retry message ("We could not save your decision. The issue has been restored. Please try again.").
12. **THE SYSTEM SHALL NEVER** show an issue the user has already swiped, even after a page reload or when using a second device (enforced server-side via D1).

### Swipe API
13. **WHEN** `POST /api/swipes` is called with `{ issue: IssueCard, direction: "right" | "left" }`, **THE SYSTEM SHALL** validate the body with zod, insert a row into the `swipes` D1 table (`user_id`, `issue_id`, `direction`, `created_at`), insert a row into `matches` if direction is `"right"` (with `issue_json` serialised), and return `{ ok: true, matchCreated: boolean }`.
14. **IF** a swipe row already exists for that user and issue (D1 primary key conflict), **THE SYSTEM SHALL** return `{ ok: true, matchCreated: false }` without error (idempotent).
15. **WHEN** `DELETE /api/swipes/last` is called, **THE SYSTEM SHALL** find the most recent swipe row for the user, delete it from `swipes`, delete any corresponding `matches` row, and return `{ ok: true, issueId: string | null }` (null if no swipes exist).

### Accessibility and motion
16. **THE SYSTEM SHALL** make Save and Pass buttons keyboard-focusable with visible focus rings.
17. **WHERE** `prefers-reduced-motion` is active, **THE SYSTEM SHALL** disable card tilt and nonessential transition animations; swipes still work but cards disappear/appear instantly.
18. **THE SYSTEM SHALL** include an ARIA live region that announces each swipe outcome (e.g., "Saved  issue title") to screen readers.

### Empty state
19. **WHEN** the issue queue is empty and no next page exists, **THE SYSTEM SHALL** show the message "You have reviewed the current recommendations. Try another language or check back later." with a language picker.

## Acceptance criteria
- Dragging > 120px and releasing records a swipe and removes the card.
- Dragging < 120px returns the card to its starting position.
- Pressing right arrow records a right swipe; left arrow records a left swipe.
- Clicking Undo restores the last swiped card and removes the swipe row from D1.
- A swiped issue does not reappear after a page reload.
- If `POST /api/swipes` returns a network error, the card reappears.
- With `prefers-reduced-motion`, all interactions still work (no animations).
- Save and Pass buttons are reachable by Tab and activated by Enter/Space.
- The D1 `swipes` table has the correct schema and primary key constraint.
