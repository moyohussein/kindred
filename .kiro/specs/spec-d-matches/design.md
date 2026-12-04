# Spec D — Matches and AI Blurb: Design

## `src/worker/lib/ai.ts`

```ts
import { z } from 'zod'

const BlurbSchema = z.object({
  blurb: z.string().min(1),
  steps: z.array(z.string().min(1)).min(3).max(5),
})

type BlurbResult = { blurb: string; steps: string[] }

export async function generateBlurb(
  issue: IssueCard,
  userLangs: Language[],
  ai: Ai   // Workers AI binding type from worker-configuration.d.ts
): Promise<BlurbResult> {
  const systemPrompt = `You are a helpful assistant. Respond ONLY with valid JSON matching this schema: {"blurb": string, "steps": string[]}. No markdown, no prose outside the JSON.`

  const userPrompt = `
Issue title: ${issue.title}
Repo: ${issue.repoFullName}
Labels: ${issue.labels.join(', ')}
Language: ${issue.language}
Body excerpt: ${issue.bodyExcerpt.slice(0, 300)}
User's top languages: ${userLangs.slice(0, 3).map(l => l.name).join(', ')}

Write a blurb (max 60 words) explaining why this issue is a good fit for this developer, and 3-5 concrete first steps to start contributing.
`.trim()

  const timeout = new Promise<never>((_, reject) =>
    setTimeout(() => reject(new Error('AI timeout')), 8000)
  )

  try {
    const response = await Promise.race([
      ai.run('@cf/meta/llama-4-scout-17b-16e-instruct', {
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      }),
      timeout,
    ])

    // Extract JSON from the response text
    const text = typeof response === 'string'
      ? response
      : (response as { response?: string }).response ?? ''

    const jsonMatch = text.match(/\{[\s\S]*\}/)
    if (!jsonMatch) throw new Error('No JSON in response')

    const parsed = BlurbSchema.parse(JSON.parse(jsonMatch[0]))

    // Enforce 60-word limit on blurb
    const words = parsed.blurb.split(/\s+/)
    if (words.length > 60) parsed.blurb = words.slice(0, 60).join(' ') + '…'

    return parsed
  } catch {
    return templateBlurb(issue, userLangs)
  }
}

function templateBlurb(issue: IssueCard, userLangs: Language[]): BlurbResult {
  const lang = issue.language || userLangs[0]?.name || 'your language'
  const topLabel = issue.labels[0] || 'help wanted'
  const assignedText = issue.assigned ? 'has an assignee' : 'is awaiting a contributor'

  return {
    blurb: `This ${lang} issue aligns with your skills. It's labeled "${topLabel}" and ${assignedText} — a solid place to start.`,
    steps: [
      `Read the issue description and linked discussion on ${issue.repoFullName}.`,
      `Clone the repository and run the existing tests locally.`,
      `Look for a related test file or component to understand the expected behavior.`,
    ],
  }
}
```

## `src/worker/routes/matches.ts`

### `POST /api/matches/:issueId/blurb`
```
1. Read session from context.
2. Query D1: SELECT * FROM matches WHERE user_id=? AND issue_id=? LIMIT 1
3. If not found: return 404.
4. Parse issue_json back to IssueCard.
5. Fetch user languages: getTopLanguages (uses CACHE KV).
6. Call generateBlurb(issue, langs, env.AI).
7. UPDATE matches SET blurb=?, steps_json=? WHERE user_id=? AND issue_id=?
8. Return { blurb, steps }.
```

### `GET /api/matches`
```sql
SELECT * FROM matches WHERE user_id = ? ORDER BY saved_at DESC
```
Deserialise `issue_json` → IssueCard, `steps_json` → string[].
Return `{ matches: Match[] }`.

### `DELETE /api/matches/:issueId`
```sql
DELETE FROM matches WHERE user_id = ? AND issue_id = ?
```
Return `{ ok: true }`. Do NOT touch the `swipes` table.

## `Match` type (add to `src/shared/types.ts`)
```ts
export interface Match {
  issue: IssueCard;
  blurb: string | null;    // null while still generating
  steps: string[] | null;
  savedAt: number;         // Unix ms
}
```

## React — triggering blurb after right swipe
In `useIssues.ts`, after `POST /api/swipes` succeeds with `matchCreated: true`:
```ts
// Immediately request the blurb (fire and forget into a local state map)
setBlurbStatus(issue.id, 'loading')
fetch(`/api/matches/${issue.id}/blurb`, { method: 'POST' })
  .then(r => r.json())
  .then(data => setBlurbStatus(issue.id, 'done', data))
  .catch(() => setBlurbStatus(issue.id, 'error'))
```
The Matches page reads from this status map to show the loading state.

## MatchCard component design
```
┌────────────────────────────────────┐
│ owner/repo    [TypeScript] Quiet       │
│                                    │
│  Issue title (2 lines max)         │
│                                    │
│  ── Blurb ────────────────────     │
│  "This TypeScript issue aligns..." │
│                                    │
│  ── First Steps ──────────────     │
│  1. Clone the repo and run tests.  │
│  2. Find the failing test file.    │
│  3. Add your fix and open a PR.    │
│                                    │
│  [Copy plan]  [View on GitHub ↗]  [✕ Remove] │
└────────────────────────────────────┘
```

While blurb is loading:
```
│  ── Preparing your contribution plan... ───     │
│  ░░░░░░░░░░░░░░░  (skeleton)       │
```

## Test cases for `test/ai.test.ts`
- `generateBlurb` with a mock AI that returns valid JSON → returns parsed result.
- Mock AI returns invalid JSON → returns template blurb (no throw).
- Mock AI times out after 8s → returns template blurb.
- Template blurb always returns exactly 3 steps and a non-empty blurb string.
- Blurb with > 60 words is truncated to 60 words with `…`.
