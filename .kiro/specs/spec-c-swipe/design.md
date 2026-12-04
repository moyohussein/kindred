# Spec C — Swipe Deck and D1: Design

## Component architecture

```
Swipe.tsx (page)
├── useIssues() hook       — fetches issues, manages queue, prefetch
├── SwipeDeck.tsx          — renders top 3 cards as a stack, owns drag state
│   ├── IssueCard.tsx      — visual card (no logic)
│   │   └── Badge.tsx      — quiet / unassigned / recently opened chip
│   ├── Save cue (subtle text, opacity driven by dragX)
│   └── Pass cue (subtle text, opacity driven by dragX)
├── Controls (Save/Pass/Undo buttons + keyboard listener)
└── EmptyState.tsx         — shown when queue is empty
```

## SwipeDeck framer-motion design
```tsx
// Three cards rendered; only top card is draggable.
// Cards 2 and 3 are scaled/translated to give a stack effect.

const SWIPE_THRESHOLD = 120; // px

<AnimatePresence>
  {visibleCards.map((card, i) => (
    <m.div
      key={card.id}
      style={{
        x: i === 0 ? dragX : 0,
        rotate: i === 0 ? useTransform(dragX, [-200, 200], [-12, 12]) : 0,
        scale: 1 - i * 0.05,
        y: i * 10,
        zIndex: visibleCards.length - i,
      }}
      drag={i === 0 ? 'x' : false}
      dragConstraints={{ left: 0, right: 0 }}
      onDragEnd={handleDragEnd}
    />
  ))}
</AnimatePresence>
```

`dragX` is a framer-motion `MotionValue` from `useMotionValue(0)`.
`handleDragEnd` checks the final offset; if `|offset| > SWIPE_THRESHOLD`, trigger the swipe animation and call `recordSwipe`. Otherwise snap back (framer-motion's spring default).

## Subtle drag cues
```tsx
// Save cue — appears on right drag
<m.div
  style={{ opacity: useTransform(dragX, [60, 120], [0, 1]) }}
  className="absolute top-8 right-6 rotate-[-15deg] text-green-400 border-2 border-green-400 px-3 py-1 font-bold text-2xl"
>
  SAVE
</m.div>

// Pass cue — appears on left drag
<m.div
  style={{ opacity: useTransform(dragX, [-60, -120], [0, 1]) }}
  className="absolute top-8 left-6 rotate-[15deg] text-red-400 border-2 border-red-400 px-3 py-1 font-bold text-2xl"
>
  PASS
</m.div>
```

## `useIssues` hook
```ts
// State
const [queue, setQueue] = useState<IssueCard[]>([])
const [page, setPage] = useState(1)
const [isFetching, setIsFetching] = useState(false)
const [hasMore, setHasMore] = useState(true)

// Fetch on mount and when page increments
// When queue.length < 5 and hasMore and !isFetching: fetch next page
// recordSwipe(issue, direction): optimistic remove from queue; on API error, re-add
// undoLast(): call DELETE /api/swipes/last, prepend returned issue back to queue
```

## prefers-reduced-motion
```ts
const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
// Pass as prop to SwipeDeck; when true, set drag={false}, animate with no transition,
// and trigger swipes via buttons/keyboard only.
```

## Keyboard listener
Attached to the Swipe page via `useEffect`:
```ts
const handler = (e: KeyboardEvent) => {
  if (e.key === 'ArrowRight') triggerSwipe('right')
  if (e.key === 'ArrowLeft') triggerSwipe('left')
  if (e.key === 'z' || e.key === 'Z') triggerUndo()
}
document.addEventListener('keydown', handler)
return () => document.removeEventListener('keydown', handler)
```

## D1 migration (already in requirements but reproduced for reference)
```sql
-- migrations/0001_init.sql
CREATE TABLE swipes (
  user_id   TEXT    NOT NULL,
  issue_id  TEXT    NOT NULL,
  direction TEXT    NOT NULL CHECK (direction IN ('right','left')),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, issue_id)
);

CREATE TABLE matches (
  user_id    TEXT    NOT NULL,
  issue_id   TEXT    NOT NULL,
  issue_json TEXT    NOT NULL,
  blurb      TEXT,
  steps_json TEXT,
  saved_at   INTEGER NOT NULL,
  PRIMARY KEY (user_id, issue_id)
);

CREATE INDEX idx_swipes_user_time ON swipes (user_id, created_at DESC);
```

## Swipe route design

### `POST /api/swipes`
```ts
// Zod schema
const SwipeBody = z.object({
  issue: IssueCardSchema,  // zod version of IssueCard
  direction: z.enum(['right', 'left']),
})

// D1 operations (use db.batch for atomicity)
const ops = [
  db.prepare(`INSERT OR IGNORE INTO swipes VALUES (?,?,?,?)`)
    .bind(userId, issue.id, direction, Date.now()),
]
if (direction === 'right') {
  ops.push(
    db.prepare(`INSERT OR IGNORE INTO matches (user_id,issue_id,issue_json,saved_at) VALUES (?,?,?,?)`)
      .bind(userId, issue.id, JSON.stringify(issue), Date.now())
  )
}
await db.batch(ops)
```

### `DELETE /api/swipes/last`
```sql
-- Find latest swipe
SELECT issue_id FROM swipes WHERE user_id = ? ORDER BY created_at DESC LIMIT 1

-- Delete swipe and match
DELETE FROM swipes WHERE user_id = ? AND issue_id = ?
DELETE FROM matches WHERE user_id = ? AND issue_id = ?
```
Return `{ ok: true, issueId }` — the client must have stored the issue JSON locally (from the queue) to restore the card; it re-prepends it to the queue.

## IssueCard visual layout
```
┌─────────────────────────────┐
│ ⭐ 1.2k  •  owner/repo      │  ← faint text, top
│                              │
│  Issue title goes here in    │  ← 2 lines max, font-semibold
│  two lines if long           │
│                              │
│  Body excerpt up to 3 lines  │  ← text-sm, text-zinc-400
│  of the issue description... │
│                              │
│  [TypeScript]  Quiet      │  ← language chip + badge chips
└─────────────────────────────┘
```
Width: max 420px, centered. Height: auto but bounded at ~520px.
Background: warm off-white with a restrained green accent and soft neutral shadow.
