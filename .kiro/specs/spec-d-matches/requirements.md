# Spec D — Matches and AI Blurb: Requirements

## Overview
When a user swipes right, their match is saved with an AI-generated explanation and actionable first steps. The Matches page displays all saved matches with the blurb, steps, and links back to GitHub.

## Requirements (EARS notation)

### AI blurb generation
1. **WHEN** `POST /api/matches/:issueId/blurb` is called, **THE SYSTEM SHALL** retrieve the match row from D1, extract the `issue_json` and the user's languages from their profile, and call `env.AI.run` with model `@cf/meta/llama-4-scout-17b-16e-instruct` (verified current and non-deprecated in the Workers AI catalog; the previously planned `@cf/meta/llama-3.1-8b-instruct` no longer exists and all Llama 3.1/3.2 variants are deprecated).
2. **THE SYSTEM SHALL** send a system prompt requesting JSON-only output with schema `{ "blurb": string, "steps": string[] }` and a user prompt that includes the issue title, labels, body excerpt, and the user's top 3 languages.
3. **THE SYSTEM SHALL** apply an 8-second timeout to the AI call using `Promise.race`.
4. **THE SYSTEM SHALL** parse the AI response with zod: `blurb` must be a non-empty string ≤ 60 words, `steps` must be an array of 3–5 non-empty strings.
5. **IF** the AI call fails, times out, returns invalid JSON, or the zod parse fails, **THE SYSTEM SHALL** generate a template blurb of the form:
   - `blurb`: "This {language} issue aligns with your skills. It's labeled '{topLabel}' and {assigned ? 'is awaiting a contributor' : 'is unassigned'} — a solid place to start."
   - `steps`: three template steps based on the issue's repo and labels.
6. **THE SYSTEM SHALL** save the final `blurb` and `steps_json` to the `matches` D1 row and return `{ blurb: string, steps: string[] }`.
7. **IF** the match row does not exist (issue was not right-swiped), **THE SYSTEM SHALL** return HTTP 404 `{ "error": "not_found" }`.

### Matches list
8. **WHEN** `GET /api/matches` is called, **THE SYSTEM SHALL** return all match rows for the user from D1, ordered by `saved_at` descending, with `issue_json` deserialised into `IssueCard` and `steps_json` deserialised into `string[]`. Response: `{ matches: Match[] }`.
9. **WHEN** `DELETE /api/matches/:issueId` is called, **THE SYSTEM SHALL** delete the match row and return `{ ok: true }`. It SHALL NOT delete the swipe row (the user has still seen the issue).

### Matches page
10. **WHEN** the user opens `/matches`, **THE SYSTEM SHALL** display all saved matches, newest first.
11. **EACH** match card **SHALL** show: issue title, repo name, language chip, badges, blurb text, numbered steps list, a "Copy plan" button, a "Remove" button, and a "View on GitHub ↗" link.
12. **WHEN** the user clicks "Copy plan", **THE SYSTEM SHALL** copy the blurb and steps to the clipboard as plain text and show a brief "Copied!" confirmation.
13. **WHEN** the user clicks "Remove", **THE SYSTEM SHALL** call `DELETE /api/matches/:issueId` and remove the card from the list optimistically.
14. **IF** no matches exist, **THE SYSTEM SHALL** show "No saved issues yet. Browse recommendations and keep the issues you want to contribute to." with a link to `/swipe`.
15. **WHILE** a blurb is being generated (the match was just right-swiped and the client is awaiting the blurb response), **THE SYSTEM SHALL** show a "Preparing your contribution plan..." loading state on that match card.

## Acceptance criteria
- Right swiping an issue triggers an immediate call to `POST /api/matches/:issueId/blurb`.
- The match card shows a loading state until the blurb API responds.
- A valid AI response produces a blurb ≤ 60 words and 3–5 steps.
- Simulating an AI timeout (by disconnecting in devtools after swiping) still saves a readable template blurb within 8 seconds.
- Simulating invalid JSON from AI (force with a mock) saves the template fallback.
- `GET /api/matches` returns all saved matches in newest-first order.
- Clicking "Copy plan" copies blurb + steps to clipboard; "Copied!" shows.
- Clicking "Remove" deletes the match and removes the card from the UI.
- The swipe row for a removed match still exists in D1 (the issue will not reappear in the feed).
- Empty matches page shows the empty state copy.
