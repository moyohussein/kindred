---
inclusion: always
---

# Product: Kindred

Kindred helps developers find open-source issues that match their skills through a focused, swipe-based discovery experience.

## Core purpose
A user signs in with GitHub. Kindred reads their top programming languages from their public repositories, fetches open issues labeled "good first issue" or "help wanted", scores each issue for relevance, and presents recommendations as swipeable cards. A right swipe saves an issue with an AI-generated explanation and first steps. A left swipe skips the issue.

## Tone and voice
Clear, thoughtful, and encouraging. Keep the interface calm and direct. Lead with useful issue details, practical next steps, and clear actions. Avoid themed metaphors, novelty effects, clutter, and decorative AI-style copy.

## Product vocabulary
| Term | Meaning |
|------|---------|
| Saved issue | An issue kept for later exploration (right swipe) |
| Skipped issue | An issue dismissed from the current recommendations (left swipe) |
| Quiet | No activity for more than 90 days |
| Unassigned | Zero comments and no assignee |
| Recently opened | Opened within the last 14 days |
| Contribution plan | AI-generated context and first steps for a saved issue |

## Core entities
- **Issue card** — a normalised GitHub issue with score, badges, and excerpt
- **Swipe** — a user's directional decision on an issue (right or left), persisted in D1
- **Match** — a right-swiped issue stored in D1 with an AI-generated blurb and steps

## Hard rules
- Never post to GitHub on the user's behalf (no comments, no PR creation).
- Never expose the GitHub access token to browser code or logs.
- Never show an issue the user has already swiped, even after a reload or on a second device.
- The app works without a GitHub token for the landing page; everything under /api requires auth.

## MVP scope (hackathon)
Must: GitHub OAuth sign-in, top-language detection, issue feed, swipe deck, saved issues list, AI contribution plan.
Should: Quiet / Unassigned / Recently opened badges, language and difficulty filters.
Could: Undo last swipe, share a saved issue card as an image.
Out of scope: Posting comments, opening PRs, team features, mobile native app, payments.

## Target users
Students, bootcamp grads, and developers with a few free hours who want a real first open-source contribution.
