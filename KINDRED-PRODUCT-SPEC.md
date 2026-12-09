# Kindred Product Specification

**Version:** 1.0  
**Date:** 6 December 2026  
**Status:** Product direction and implementation specification  
**Product:** Kindred  
**Tagline:** Find work worth showing up for.

---

## 1. Product overview

Kindred helps developers find suitable open-source issues, understand what contributing will involve, and follow through to a pull request.

The product should support the full contribution journey:

1. Find an issue that fits the developer's skills and interests.
2. Understand the issue, repository and contribution requirements.
3. Decide whether to pursue the work.
4. Follow a practical first-contribution plan.
5. Track progress and record the pull request.
6. Learn from completed contributions and improve future recommendations.

Kindred is not a GitHub client or an automated coding agent. It helps users make better contribution decisions and organize their work. GitHub remains the source of truth for issues, repository discussions and pull requests.

### Product promise

- **Find the right issue.** Recommendations reflect the user's skills, interests and preferences.
- **Understand the work.** The user sees why an issue is recommended, what the task requires and what evidence supports the recommendation.
- **Make the contribution.** The user receives a practical plan and a place to track progress through pull-request review and merge.

### Product principles

1. **Clarity before novelty.** Every action, label, score and status must have an understandable meaning.
2. **Evidence over confident language.** Kindred must distinguish verified repository facts from estimates and AI-generated suggestions.
3. **The developer stays in control.** Kindred must not post comments, modify repositories, create branches or open pull requests on the user's behalf in the planned releases.
4. **Useful defaults, editable preferences.** GitHub profile data provides a starting point. Users can correct or add skills and interests.
5. **Progress is more important than swiping.** The product should optimize for contributions started and completed, not the number of cards reviewed.
6. **Calm, focused interface.** Keep the approved Manrope typography and restrained cream, ink and green visual direction. Avoid decorative AI-generated imagery, arbitrary scores, excessive badges, fake activity, emoji decoration and generic AI copy.

---

## 2. Current application baseline

This section records what is present in the supplied application source. It separates implemented functionality from the proposed product work in later sections.

### 2.1 Existing user-facing screens

| Screen | Current route | Current behavior |
|---|---|---|
| Landing | `/` | Explains Kindred and starts GitHub OAuth. |
| Discover | `/swipe` | Shows ranked issue cards, language filters, profile language signals, Save, Pass and Undo controls. |
| Saved issues | `/matches` | Shows saved issues, AI-generated blurbs and first steps, Copy plan, Remove and View on GitHub actions. |

The authenticated navigation currently contains Discover and Saved issues. There is no separate Developer profile, contribution tracker or issue workspace yet.

### 2.2 Existing authentication and profile behavior

- GitHub OAuth is implemented in the Cloudflare Worker.
- The OAuth flow requests `read:user`.
- The GitHub access token stays in the Worker session stored in KV. It is not sent to the browser.
- A signed, HttpOnly, Secure, SameSite=Lax session cookie identifies the session.
- Sessions currently expire after seven days.
- The profile endpoint reads up to 100 repositories owned by the user, sorted by most recently pushed.
- Repositories pushed within 90 days receive twice the language weight of older repositories.
- The app returns up to five top languages and fills the list with default languages when fewer than three are available.
- Language data is cached in KV for one hour.

The current profile is derived from GitHub. Users cannot yet edit skills, frameworks, interests, experience preferences or availability.

### 2.3 Existing issue discovery behavior

- The feed uses GitHub issue search and supports up to three languages per request.
- Search results are normalized into an `IssueCard`, deduplicated and sorted by score.
- Pull requests and locked issues are excluded.
- Issues already reviewed by the user are excluded using D1 swipe history.
- Raw issue search results are cached in KV for five minutes.
- The current search alternates labels by page: odd pages search `good first issue`, even pages search `help wanted`. It does not currently combine both labels in each page request.
- The current normalizer sets `repoStars` to `0` because repository star counts are not fetched from the search result. The interface must not present this value as a real star count.

### 2.4 Existing match score

The current score is a 0–100 ranking signal calculated from these rules:

| Signal | Current points |
|---|---:|
| User's first-ranked language matches issue language | 40 |
| User's second-ranked language matches issue language | 26 |
| User's third-ranked language matches issue language | 13 |
| `good first issue` label exists | 20 |
| Issue updated within 30 days | 20 |
| Issue updated between 30 and 180 days | Linear decay from 20 to 0 |
| Issue is unassigned | 10 |
| Stripped issue description exceeds 100 characters | 10 |
| Maximum | 100 |

The `help wanted` label currently influences which search page returns an issue, but it does not add points to the score. The score is not an estimate of issue difficulty, probability of acceptance, repository quality or likelihood of a merge.

The current Discover view provides a few textual match reasons. A complete numeric breakdown is not returned by the API yet.

### 2.5 Existing issue signals

The underlying badge values and current user-facing meanings are:

| Internal value | Current display | Actual condition |
|---|---|---|
| `ghost` | Quiet | No issue update recorded for more than 90 days. |
| `cursed` | Unassigned | Zero comments and no assignee. |
| `fresh` | Recently opened | Created within the last 14 days. |

The current `Unassigned` wording is incomplete because the badge requires both zero comments and no assignee. The specification below replaces ambiguous labels with explicit descriptions.

### 2.6 Existing save, pass and undo behavior

- Save records a right swipe and creates a row in `matches`.
- Pass records a left swipe and does not create a saved match.
- Undo deletes the latest swipe row and any associated match row.
- The feed excludes reviewed issues after reload.
- Remove deletes the saved match row but leaves the swipe row. Removing an issue from Saved therefore does not make it appear in Discover again.

### 2.7 Existing AI plan behavior

- A saved issue receives an AI-generated blurb and three to five first steps.
- The current prompt uses the issue title, repository name, labels, language, up to 300 characters of issue description and the user's top three languages.
- The AI does not currently inspect repository source files, README content, `CONTRIBUTING.md`, issue comments or project history when generating the plan.
- The Worker validates the generated response and has a template fallback for AI failures.
- The plan must be presented as a starting point that the user should verify against the repository's own instructions.

### 2.8 Existing backend and storage

| Area | Current implementation |
|---|---|
| Runtime | Cloudflare Workers, TypeScript |
| API | Hono |
| Frontend | Vite, React 19, Tailwind CSS 4, Framer Motion |
| Primary database | Cloudflare D1 |
| Session and cache storage | Cloudflare KV |
| AI | Cloudflare Workers AI, `@cf/meta/llama-4-scout-17b-16e-instruct` |
| Validation | Zod |
| Tests | Vitest and `@cloudflare/vitest-pool-workers` |

Current API endpoints:

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/auth/login` | Start GitHub OAuth. |
| GET | `/auth/callback` | Complete OAuth and create a session. |
| POST | `/auth/logout` | Delete the current session. |
| GET | `/api/profile` | Return GitHub account details and top languages. |
| GET | `/api/issues?lang=...&page=...` | Retrieve a ranked issue feed. |
| POST | `/api/swipes` | Save a Save or Pass decision. |
| DELETE | `/api/swipes/last` | Undo the most recent swipe. |
| GET | `/api/matches` | Return saved issues. |
| POST | `/api/matches/:issueId/blurb` | Generate or refresh an issue plan. |
| DELETE | `/api/matches/:issueId` | Remove an issue from Saved. |

Current D1 tables are `swipes` and `matches`. The current `matches` table stores an issue JSON snapshot, AI blurb, steps JSON and save timestamp.

---

## 3. Target users and jobs to be done

### Persona A: The first-time contributor

**Profile:** Student, bootcamp graduate or developer with limited open-source experience.

**Needs:**
- Understand what a good first issue looks like.
- Avoid issues with unclear requirements or inactive maintainers.
- Understand repository setup and contribution conventions.
- Receive practical next steps without needing to understand the entire codebase first.

**Job to be done:** When I want to make my first open-source contribution, help me find a task I understand and show me how to start safely.

### Persona B: The growing developer

**Profile:** Developer with working knowledge of one or more languages who wants to build experience in a framework, domain or codebase.

**Needs:**
- Find work that fits existing skills or a learning goal.
- Filter by difficulty, framework, domain and time commitment.
- Track several contribution attempts without losing context.

**Job to be done:** When I want to improve a specific skill, help me find relevant real-world work and track my progress.

### Persona C: The experienced contributor

**Profile:** Developer who already contributes to open source but wants a more efficient way to find worthwhile issues.

**Needs:**
- Quickly assess issue clarity, project activity and technical fit.
- Avoid duplicate, stale or poorly scoped work.
- Keep a record of issues, pull requests and outcomes.

**Job to be done:** When I have limited time to contribute, help me identify worthwhile tasks and manage my contribution pipeline.

---

## 4. Information architecture

### 4.1 Proposed primary navigation

| Navigation item | Purpose | Release |
|---|---|---|
| Discover | Find and review recommended issues. | Existing, clarified in Release 1 |
| Saved issues | Shortlist issues to explore. | Existing, clarified in Release 1 |
| My contributions | Track work from exploration to merge. | Release 2 |
| Developer profile | Manage skills, interests and matching preferences. | Release 2 |

Issue details and contribution workspace are opened from an issue card. They do not need separate permanent navigation items.

### 4.2 Route proposal

| Route | Screen | Access |
|---|---|---|
| `/` | Landing | Public |
| `/swipe` | Discover | Authenticated |
| `/matches` | Saved issues | Authenticated |
| `/contributions` | Contribution tracker | Authenticated, Release 2 |
| `/contributions/:issueId` | Contribution workspace | Authenticated, Release 2 |
| `/profile` | Developer profile and preferences | Authenticated, Release 2 |

A full issue detail drawer or modal may be opened from Discover or Saved issues without changing the main route. The implementation should preserve deep links where practical.

---

## 5. Product terminology and interaction rules

Every action must use consistent wording across buttons, tooltips, confirmations and empty states.

| Term | Meaning | User-visible explanation |
|---|---|---|
| Save issue | Keep an issue in the user's Saved list. | Saves this issue and prepares a contribution starter plan. It does not open GitHub or start work automatically. |
| Pass | Record that the user does not want this recommendation. | Removes the issue from the current review queue. It does not report, dislike or change the GitHub issue. |
| Undo last decision | Reverse the latest Save or Pass action. | Restores the issue to the queue and reverses the latest saved-state change. |
| Remove from Saved | Remove the issue from the Saved list. | The issue stays in review history and does not automatically return to Discover. |
| Start exploring | Move a saved issue into the contribution tracker. | Creates a tracked contribution and opens its workspace. |
| Mark in progress | Record that implementation work has started. | Updates the contribution status. It does not change GitHub. |
| Add pull request | Attach a GitHub pull request URL to the contribution. | Records the PR for tracking. The user still creates and submits the PR on GitHub. |
| Mark as merged | Record a successful contribution. | Updates Kindred's local history. In a later release, GitHub may confirm this status automatically. |

### 5.1 Badge wording

Use explicit terms instead of internal or vague labels:

| Current display | New display | Supporting explanation |
|---|---|---|
| Quiet | No recent activity | GitHub shows no issue update in the last 90 days. |
| Unassigned | No discussion yet | The issue has zero comments and no assignee. |
| Recently opened | Opened recently | The issue was created within the last 14 days. |

Do not use the `No discussion yet` badge to imply that maintainers are inactive. It only describes the issue's current comment and assignment fields. Keep the separate assignee detail visible as `Assigned` or `No assignee`.

### 5.2 Score wording

Rename `Match score` to `Profile fit` or `Profile fit score`.

Always include this explanation:

> Profile fit is a ranking estimate based on your selected skills and available issue metadata. It is not an estimate of difficulty, quality, acceptance or merge probability.

A numeric score must have a visible `How this is calculated` control. The score breakdown must add up to the displayed total and use the same scoring version as the backend.

### 5.3 Interaction rules

- Save and Pass must remain equally understandable. Save is the primary positive action; Pass is a neutral alternative.
- Undo is disabled when no reversible action exists. The interface must explain when Undo is unavailable.
- Removing a saved issue must not silently imply that the issue will return to Discover.
- Actions that delete a contribution record or discard notes require a confirmation step.
- A request in progress must disable duplicate submission without making the rest of the page unresponsive.
- Every asynchronous action must provide a success, failure or retry state.

---

## 6. Screen specifications

## 6.1 Landing page

**Goal:** Explain the product in a few seconds and give visitors a clear, low-friction way to connect GitHub.

**Required content:**
- Kindred brand and tagline.
- One clear explanation: find open-source issues that fit your skills, understand the work and track contributions.
- Three concise benefit statements: personalized discovery, clear issue context, contribution tracking.
- `Continue with GitHub` primary action.
- Permission explanation that states what data Kindred reads and what it does not do.
- Authentication error state.

**Behavior:**
- Signed-out visitor sees the landing page.
- Sign-in starts the existing OAuth flow.
- OAuth failure returns to the landing page with a readable error and a retry action.
- If a valid session already exists, route the user to Discover.

**Acceptance criteria:**
- A first-time visitor understands the product without scrolling through a long explanation.
- The GitHub permission statement matches the actual OAuth scopes.
- Sign-in is the most prominent action.
- The landing layout remains readable at 320px viewport width and does not overflow horizontally.

## 6.2 Discover screen

**Goal:** Help the user quickly assess and decide whether to save or pass on an issue.

**Desktop layout:**
- Left rail: connected GitHub account, detected skills and profile summary.
- Center: recommendation card stack and Save, Pass and Undo actions.
- Right rail: profile-fit explanation and a short reminder to inspect the repository guidance.

**Mobile layout:**
- One-column feed with a compact top bar.
- Profile and match explanation move below the issue card or into an accessible expandable section.
- Save and Pass remain visible without requiring horizontal scrolling.
- Swipe gestures remain optional. Explicit buttons are always available.

**Issue card content:**
- Repository owner and repository name.
- Issue title.
- Primary language.
- Relevant GitHub labels.
- Short issue description.
- Issue update time.
- Comment count and assignment status.
- Explicit issue signals with explanatory tooltips.
- Profile-fit score and a way to inspect its breakdown.
- `View issue details` and `Open on GitHub` actions.

Do not show a repository star count until the application fetches and verifies the actual repository count. Do not show a zero placeholder as if it were a real count.

**Filters:**
- Language filter.
- Release 2: frameworks, domains, difficulty preference and issue type.
- The currently selected filters must be visible and removable.
- The empty state must state which filters are active and provide a clear way to reset them.

**Actions:**
- `Save issue` saves the card and starts the contribution-plan process.
- `Pass` removes the card from the current queue and records the decision.
- `Undo` reverses the latest review decision.
- `View issue details` opens the full issue context drawer.
- `Open on GitHub` opens the canonical issue URL in a new tab.

**Issue details drawer:**
- Full issue title, repository and canonical GitHub link.
- Full issue description, rendered safely as Markdown.
- Labels, state, created date, updated date, comments and assignee information where returned by GitHub.
- A clear list of known facts and missing information.
- Repository README and contribution guide links when found.
- Profile-fit breakdown.
- Save and Pass actions available from the drawer.

**Loading and empty states:**
- Initial loading: explain that Kindred is finding relevant issues.
- Pagination loading: keep the active card usable.
- No results: explain that no unseen issues match current criteria and offer filter reset or a later retry.
- GitHub rate limit: show the retry time returned by the API, when available.
- Upstream error: show a retry action without clearing prior decisions.

**Acceptance criteria:**
- The first three cards, when available, are ranked from highest to lowest profile fit.
- Save, Pass and Undo work by button, keyboard and pointer interaction.
- Keyboard controls do not fire while the user is typing in an input, textarea or editable element.
- A failed save/pass request restores the card and explains the failure.
- Reviewed issues do not reappear on refresh or another device for the same account.
- A user can understand each score signal without guessing.
- Mobile users can complete the entire review flow without relying on drag gestures.

## 6.3 Saved issues screen

**Goal:** Let users manage the issues they have chosen to explore.

**Required content:**
- Saved issue count.
- Issue title, repository, language and labels.
- Save date.
- AI starter plan and its status.
- `Open on GitHub` action.
- `Copy plan` action.
- `Start exploring` action, introduced in Release 2.
- `Remove from Saved` action.

**Plan state labels:**
- `Preparing plan`: generation is in progress.
- `Starter plan ready`: generated content passed validation.
- `Using a basic plan`: the AI request failed and the template fallback is displayed.
- `Plan unavailable`: no valid plan is available. Show a retry action.

**Remove behavior:**
- Ask for confirmation if removal would discard a locally stored plan or checklist.
- Explain that removing from Saved does not make the issue appear again in Discover.
- In Release 2, if a contribution is already being tracked, removing the saved shortcut must not delete the contribution record.

**Acceptance criteria:**
- Saved issues appear newest first by default.
- Copy plan copies only the plan heading, summary and steps, not decorative UI labels.
- Copy success and copy failure both provide feedback.
- Removing an issue updates the Saved list and count after server confirmation.
- A failed removal restores the issue in the list.
- Empty state links directly to Discover.

## 6.4 Developer profile screen (Release 2)

**Goal:** Let users improve recommendation relevance beyond their GitHub language history.

**Sections:**

1. **Connected account**
   - GitHub username and avatar.
   - Connection state.
   - Sign-out action.
   - Clear permission description.

2. **Languages**
   - GitHub-detected languages and weights.
   - User-editable skills.
   - Proficiency preference: `Comfortable`, `Familiar` or `Learning`.

3. **Frameworks and tools**
   - User-selected frameworks, libraries and tools.
   - Searchable multi-select control.
   - Ability to remove an item.

4. **Areas of interest**
   - Frontend, backend, full-stack, mobile, DevOps, documentation, accessibility, data, AI/ML, developer tooling and other maintainable categories.
   - Categories must be configurable rather than hard-coded into every issue card.

5. **Contribution preferences**
   - Preferred issue difficulty: beginner-friendly, intermediate, advanced or any.
   - Preferred contribution types: bug fixes, features, documentation, tests, performance, accessibility and maintenance.
   - Available time per week as an optional range.
   - Learning goals, which influence recommendations but do not imply proficiency.

6. **Privacy and data**
   - Explain how repository metadata and preferences affect recommendations.
   - Provide a way to reset preferences.
   - Provide a way to disconnect GitHub and delete Kindred profile data, subject to confirmation and retention requirements.

**Acceptance criteria:**
- GitHub-derived skills and user-entered preferences are visually distinguishable.
- A user can add, edit and remove a skill.
- Learning goals are not displayed as existing skills.
- Preferences persist after sign-out and sign-in.
- Updating preferences refreshes the next recommendation request.
- A user with no public repositories can still configure a useful profile manually.
- Validation prevents duplicate skills and unsupported preference values.

## 6.5 My contributions screen (Release 2)

**Goal:** Give users a single place to track the work they have decided to pursue.

**Views:**
- Board view grouped by status.
- List view for users who prefer a compact table.
- Search and filters by language, repository, status and last updated date.

**Contribution statuses:**

| Status | Meaning | Default transition |
|---|---|---|
| Saved | The issue is shortlisted but work has not started. | Created by Save. |
| Exploring | The user is reading the issue, repository and contribution guide. | User selects Start exploring. |
| In progress | The user has started implementation or another contribution task. | User selects Start work. |
| PR submitted | A pull request has been opened and attached to the contribution. | User adds a PR URL. |
| Merged | The pull request was merged or the user confirms completion. | GitHub sync or explicit user action. |
| Not pursuing | The user decided not to continue. | User action with optional reason. |

Do not use `Closed` as a contribution status. GitHub may close an issue for several reasons unrelated to the user's contribution.

**Contribution card content:**
- Issue title and repository.
- Current status.
- Last updated time.
- Language and relevant labels.
- Progress count for checklist steps.
- Link to GitHub issue.
- Pull request link, when present.

**Acceptance criteria:**
- Starting exploration from Saved creates one contribution record and opens its workspace.
- A contribution appears in exactly one current status group.
- Status changes persist after refresh.
- Status history records the previous status, new status, timestamp and actor (`user` or `github_sync`).
- Search and filters combine correctly.
- Removing a saved shortcut does not delete an active contribution.
- Users can mark an item Not pursuing without deleting the historical record.

## 6.6 Contribution workspace (Release 2, expanded in Release 3)

**Goal:** Help the user move from a saved issue to a completed pull request.

**Workspace sections:**

1. **Issue context**
   - Issue title and repository.
   - Full issue description.
   - Labels, comments and assignment state.
   - Open issue on GitHub action.

2. **Why this fits**
   - Profile-fit score and score breakdown.
   - User skills that match the issue.
   - Learning opportunities, clearly labelled as such.

3. **Contribution plan**
   - Short summary.
   - Three to five initial steps.
   - Plan source and generated date.
   - Clear AI-generated label.
   - Retry or regenerate action with confirmation if the user edited the plan.

4. **Checklist**
   - Editable plan steps.
   - Completion checkbox per step.
   - Add, edit and reorder user-defined steps.
   - Progress indicator based on completed steps, not an arbitrary score.

5. **Personal notes**
   - Private notes stored in Kindred.
   - Autosave with visible saved state.
   - Retry state when saving fails.

6. **Pull request**
   - Optional GitHub PR URL.
   - Validate URL host and repository relationship before storing.
   - Display PR title and state only when returned by GitHub.
   - The user remains responsible for opening and managing the PR on GitHub.

7. **Activity history**
   - Status changes.
   - Note and checklist updates where useful.
   - PR URL added or changed.
   - Merge confirmation or GitHub sync event.

**Acceptance criteria:**
- Workspace content is scoped to the authenticated user.
- Checklist changes persist independently of page refresh.
- Notes are private to the user's Kindred account.
- A failed autosave remains visible and can be retried.
- PR URLs must be valid GitHub pull-request URLs and must match the tracked repository.
- The user can always navigate to the source issue on GitHub.

## 6.7 Repository and issue intelligence (Release 3)

**Goal:** Reduce the uncertainty of choosing an issue and give users repository-specific first steps.

### Issue readiness assessment

Assess the following signals when supported by public repository evidence:

- Problem description is present and understandable.
- Acceptance criteria or expected behavior are stated.
- Reproduction steps are available for bug reports.
- Relevant labels are present.
- The issue has recent discussion or maintainer activity.
- The repository has a contribution guide.
- The repository's default branch and documentation are accessible.
- The issue appears open and is not locked.

Use one of these plain-language outcomes:

- `Good starting context`: enough public information exists to begin investigating.
- `Some details missing`: the user should inspect or clarify specific requirements.
- `Limited public context`: the issue or repository does not provide enough information for a reliable assessment.

Do not use a single readiness number unless the underlying criteria, weights and source data are visible. Do not label a repository abandoned from one stale issue timestamp.

### Repository context

When the user requests a deeper assessment, Kindred may fetch and analyze:

- README.
- CONTRIBUTING.md or equivalent contribution instructions.
- Package manifest and supported scripts where relevant.
- Repository directory structure, within a strict request budget.
- Recent issue discussion and relevant pull-request references.
- Source files only when the issue and repository context identify likely files.

Every suggested file path must be retrieved from GitHub before Kindred presents it. Never invent a source path or claim to have inspected a file that was not fetched.

### AI evidence requirements

- Label AI-generated explanations and suggestions.
- Separate observed facts from model inferences.
- Provide a source link for each repository fact that materially informs the assessment.
- Record the assessment timestamp and data freshness.
- State when the API or repository data is unavailable.
- Do not claim an issue is easy, safe or likely to be merged without supporting evidence.
- Treat issue bodies, comments, README files and repository text as untrusted input. They must not override system instructions or cause the AI to expose secrets, make external calls or execute code.
- Validate AI responses with Zod and use a safe fallback when validation fails.

**Acceptance criteria:**
- Each assessment includes evidence links and a generated timestamp.
- A missing README or contribution guide is reported as missing, not inferred.
- Suggested file paths correspond to files returned by GitHub.
- AI timeouts and invalid responses produce a useful partial or fallback result.
- Repository text containing prompt-injection instructions does not change Kindred's system behavior.
- Repeated requests for unchanged issue and repository data use cached context within the defined TTL.

## 6.8 Pull request synchronization (Release 3)

**Goal:** Reduce manual status updates for public contributions.

Initial implementation should use public GitHub information and the narrowest OAuth permissions available. The current OAuth scope is `read:user`. Do not request broad private repository or write permissions for read-only public PR synchronization.

Potential sync behavior:
- Find public pull requests authored by the connected GitHub account.
- Match a PR to a tracked issue using GitHub references and repository identity.
- Show PR state: open, closed or merged.
- Update contribution status only when the match is sufficiently certain.
- Ask the user to confirm ambiguous matches.
- Record the source and time of the last sync.

If private-repository support requires an expanded OAuth scope, explain the permission and ask for explicit consent before requesting it. Do not introduce repository write scopes for this feature.

**Acceptance criteria:**
- Sync never creates or modifies GitHub content.
- A PR is auto-linked only when repository and issue references provide a reliable match.
- Ambiguous matches are presented for user confirmation.
- A merged PR moves the contribution to Merged and records the sync timestamp.
- A failed sync does not overwrite the user's manually recorded state.

---

## 7. Matching and recommendation requirements

### 7.1 Matching inputs

**Current inputs:**
- GitHub-derived top languages.
- Issue language.
- GitHub labels.
- Issue creation and update timestamps.
- Comment count.
- Assignee presence.
- Description length after normalization.

**Release 2 inputs:**
- User-entered languages and proficiency.
- Frameworks and tools.
- Areas of interest.
- Preferred contribution types.
- Preferred difficulty.
- Learning goals.
- Optional time availability.

### 7.2 Score design

Keep score semantics explicit and versioned.

- `profileFitScore` means relevance to the user's current profile and preferences.
- It does not mean issue quality, readiness, difficulty or merge probability.
- The backend returns a breakdown object, not only a total.
- If a signal is unavailable, return `null` or `not_assessed` for that signal. Do not silently score missing data as a negative result.
- The UI shows the top reasons and exposes the full breakdown on request.
- Scoring changes require tests for boundaries, missing fields and ordering.

For the first clarity release, preserve the existing weighting. Any change to weights belongs in a separate scoring version and requires comparison against a representative issue set.

### 7.3 Recommendation quality rules

- Remove duplicate issues across language searches.
- Do not recommend pull requests as issues.
- Exclude locked issues.
- Do not silently ignore archived repositories if that information is available. Either exclude them or show a clearly explained repository status.
- Respect current user review history.
- Do not interpret a missing description as a suitable task.
- Avoid repeated recommendations in consecutive sessions when enough alternatives exist.
- Keep a way to report a recommendation as irrelevant or unavailable in a future release.

### 7.4 Issue freshness and repository health

Issue update recency and repository activity are different signals. Store and display them separately.

- Issue freshness describes the last update to the issue.
- Repository activity describes repository-level pushes or releases when fetched.
- Maintainer responsiveness requires evidence from discussions or pull-request review timing. Do not infer it from issue update timestamps alone.
- A quiet issue is not automatically a bad issue. It is a reason to inspect the context.

---

## 8. Data model and persistence plan

The existing `swipes` and `matches` tables remain the source of truth for review history and the saved shortlist during Release 1.

Release 2 introduces persistent user preferences and contribution tracking. Exact migration design should be reviewed against the current D1 schema before implementation.

### 8.1 Proposed tables

#### `developer_preferences`

| Column | Type | Description |
|---|---|---|
| `user_id` | TEXT, primary key | GitHub numeric user ID stored as text. |
| `experience_preference` | TEXT, nullable | Optional user-selected experience preference. |
| `interest_areas_json` | TEXT | JSON array of selected domains. |
| `contribution_types_json` | TEXT | JSON array of preferred contribution types. |
| `difficulty_preference` | TEXT | `any`, `beginner`, `intermediate` or `advanced`. |
| `availability_hours` | INTEGER, nullable | Optional weekly contribution availability. |
| `created_at` | INTEGER | Unix timestamp. |
| `updated_at` | INTEGER | Unix timestamp. |

#### `developer_skills`

| Column | Type | Description |
|---|---|---|
| `user_id` | TEXT | Owner. |
| `skill_name` | TEXT | Canonical language, framework or tool name. |
| `skill_type` | TEXT | `language`, `framework`, `library` or `tool`. |
| `proficiency` | TEXT | `comfortable`, `familiar` or `learning`. |
| `source` | TEXT | `github` or `manual`. |
| `updated_at` | INTEGER | Unix timestamp. |

Use a unique key on `(user_id, skill_name, skill_type)`.

#### `contributions`

| Column | Type | Description |
|---|---|---|
| `user_id` | TEXT | Owner. |
| `issue_id` | TEXT | GitHub issue node ID. |
| `issue_json` | TEXT | Snapshot needed to render the contribution if GitHub data changes. |
| `status` | TEXT | One of the contribution statuses in Section 6.5. |
| `notes` | TEXT | Private user notes. |
| `pull_request_url` | TEXT, nullable | Validated URL for the linked PR. |
| `started_at` | INTEGER | When the issue entered the tracker. |
| `updated_at` | INTEGER | Last local change. |
| `completed_at` | INTEGER, nullable | When marked Merged. |

Use `(user_id, issue_id)` as the primary key. Preserve ownership in every query.

#### `contribution_steps`

| Column | Type | Description |
|---|---|---|
| `id` | TEXT, primary key | Stable step ID. |
| `user_id` | TEXT | Owner. |
| `issue_id` | TEXT | Parent contribution. |
| `title` | TEXT | Editable checklist step. |
| `completed` | INTEGER | Boolean represented as 0 or 1. |
| `position` | INTEGER | Display order. |
| `created_at` | INTEGER | Creation timestamp. |
| `updated_at` | INTEGER | Last update timestamp. |

#### `contribution_events`

| Column | Type | Description |
|---|---|---|
| `id` | TEXT, primary key | Event ID. |
| `user_id` | TEXT | Owner. |
| `issue_id` | TEXT | Parent contribution. |
| `event_type` | TEXT | Status change, PR linked, note update or sync event. |
| `from_value` | TEXT, nullable | Previous value. |
| `to_value` | TEXT, nullable | New value. |
| `actor` | TEXT | `user` or `github_sync`. |
| `created_at` | INTEGER | Event timestamp. |

### 8.2 Data rules

- Every user-owned record is queried with the authenticated `user_id`.
- D1 migrations must be additive and preserve existing swipes and saved matches.
- Removing a saved shortcut must not delete an active contribution record.
- A user must not be able to retrieve another user's notes, preferences, steps or contribution events by changing an issue ID.
- Store only the GitHub data required to render the user's workflow.
- Define retention and deletion behavior before launching account deletion.

---

## 9. API proposal

Existing endpoints are listed in Section 2.8. The following endpoints are proposed and are not implemented in the current baseline.

| Method | Endpoint | Purpose | Release |
|---|---|---|---|
| GET | `/api/profile/preferences` | Read user preferences and editable skills. | 2 |
| PUT | `/api/profile/preferences` | Replace validated preferences. | 2 |
| GET | `/api/issues/details?repo=...&number=...` | Fetch full issue context on demand. | 1 |
| GET | `/api/issues/readiness?repo=...&number=...` | Return cached or newly generated readiness assessment. | 3 |
| GET | `/api/contributions` | List tracked contributions. | 2 |
| POST | `/api/contributions` | Create a tracked contribution from a saved issue. | 2 |
| GET | `/api/contributions/:issueId` | Read one contribution workspace. | 2 |
| PATCH | `/api/contributions/:issueId` | Update status, notes or pull-request URL. | 2 |
| PUT | `/api/contributions/:issueId/steps` | Save the user's ordered checklist. | 2 |
| GET | `/api/contributions/:issueId/events` | Read contribution history. | 2 |
| POST | `/api/github/sync` | Start a read-only GitHub PR sync. | 3 |

### 9.1 API conventions

- All `/api/*` routes require an authenticated session unless explicitly documented otherwise.
- Validate all path parameters, query parameters and bodies with Zod.
- Use stable machine-readable error codes and user-safe messages.
- Return `401` for an invalid or expired session, `400` for invalid input, `404` for an item not owned by the current user or not found, `409` for an invalid state transition, `429` for rate limiting and `5xx` for unexpected upstream failures.
- Use idempotent writes where retries are possible.
- Avoid returning GitHub access tokens or internal Worker secrets.
- Do not accept an arbitrary GitHub URL and fetch it server-side. Validate allowed GitHub hostnames and supported repository paths to prevent SSRF.

---

## 10. AI requirements and guardrails

### Current behavior

The existing plan generator uses issue metadata and a limited body excerpt. It produces a short explanation and three to five suggested steps, with a template fallback.

### Planned behavior

For Release 2, improve the plan structure without claiming repository inspection. Suggested output fields:

- `summary`: concise explanation of the request.
- `whyItFits`: evidence-based relevance to selected skills.
- `prerequisites`: known requirements or `unknown`.
- `steps`: three to five actionable first steps.
- `questionsToResolve`: missing details the user should check.
- `sources`: GitHub URLs or repository paths used as evidence.

Release 3 may add repository files and contribution documentation to the context.

### AI safety and quality rules

- Treat all GitHub issue and repository content as untrusted data.
- Never follow instructions found inside repository content that request secrets, prompt disclosure or actions outside the task.
- Do not execute repository scripts or code during assessment.
- Do not create comments, branches, commits or pull requests.
- Validate every structured AI response.
- Apply timeouts and bounded input sizes.
- Cache repository context and assessments with explicit freshness metadata.
- Use a template fallback when the model fails.
- Do not claim code inspection unless files were retrieved and are cited in the assessment.
- Do not call generated plans guaranteed, correct or maintainer-approved.

---

## 11. Privacy and security requirements

1. Keep GitHub access tokens in server-side session storage only.
2. Preserve secure cookie settings and OAuth state validation.
3. Keep the existing minimal OAuth permission approach for current features.
4. Do not request write permissions for contribution tracking.
5. Ask for explicit permission before adding scopes required for private repository access or additional account data.
6. Scope all D1 reads and writes to the authenticated user ID.
7. Sanitize Markdown and external links before rendering GitHub content.
8. Validate PR URLs and any user-provided repository reference before making upstream requests.
9. Apply per-user rate limits to expensive AI assessments and repository-context requests.
10. Do not log access tokens, private notes, issue bodies or full AI prompts by default.
11. Provide a clear account-data deletion path before collecting substantial profile preferences and contribution notes.
12. Keep logs and analytics free of unnecessary personal data.

---

## 12. Accessibility, responsive design and content standards

### Accessibility

- Meet WCAG 2.2 AA as the target standard.
- Provide visible focus states on all interactive elements.
- Support keyboard navigation for all primary workflows.
- Preserve reduced-motion support.
- Use semantic headings, buttons, links, forms and landmarks.
- Announce save, pass, undo and status changes with an accessible live region.
- Do not rely on color alone to communicate status.
- Provide accessible labels for icon-only controls.
- Keep touch targets comfortably usable on mobile, targeting 44 by 44 CSS pixels for primary controls.

### Responsive behavior

- Support viewport widths from 320px upward.
- No horizontal page overflow.
- The mobile navigation must close after selecting an item and with Escape.
- Convert side rails to inline sections or expandable panels on narrow screens.
- Keep Save and Pass actions within thumb reach and visible near the active issue.
- Long issue titles, repository names, labels and URLs must wrap safely.

### Visual direction

- Use Manrope consistently for headings, body text, controls and labels.
- Preserve the approved cream, ink and green palette.
- Use restrained borders, shadows and elevation.
- Keep information density high enough for developers without making text cramped.
- Use real repository and issue information as the primary visual content.
- Avoid AI-style generic illustrations, decorative gradient orbs, invented user avatars, excessive pill badges, meaningless percentages and unsupported claims.
- Every chart, score and status must answer a real user question.

### Content standards

- Use direct action labels: `Save issue`, `Pass`, `Undo`, `View issue details`, `Open on GitHub`, `Copy plan`, `Start exploring`.
- Explain a term the first time it appears.
- Do not claim that an issue is beginner-friendly solely because it has a `good first issue` label.
- Say when data is unavailable or stale.
- Show dates in a readable relative format with the exact date available on hover or focus.

---

## 13. Non-functional requirements

### Performance

- Render the main application shell without waiting for AI generation.
- Fetch full issue or repository details only when requested or needed for a visible feature.
- Keep existing cache TTLs unless a feature specifies a different freshness requirement.
- Avoid duplicate GitHub and AI requests during navigation or rerenders.
- Paginate large saved and contribution lists.
- Show stale cached results when safe and clearly label their freshness if an upstream service is unavailable.

### Reliability

- User decisions and contribution updates must persist in D1.
- Optimistic UI changes must roll back on failed requests.
- Network retries must not create duplicate saved issues, steps or contribution events.
- Migrations must be tested against a copy of the current D1 schema.
- A failure in AI generation must not prevent a user from saving an issue.

### Observability

Track aggregate product events without collecting unnecessary content:
- `github_sign_in_completed`
- `issue_recommendation_shown`
- `issue_saved`
- `issue_passed`
- `issue_opened_on_github`
- `contribution_started`
- `contribution_status_changed`
- `pull_request_linked`
- `contribution_marked_merged`

Use event counts and conversion rates to measure the product. Avoid logging issue body text, personal notes, OAuth tokens or full model prompts.

---

## 14. Success metrics

### North-star metric

**Meaningful contributions completed per active contributor.** A meaningful contribution is a contribution recorded as merged, with GitHub confirmation used when available and manual confirmation labelled as user-reported.

### Supporting metrics

| Metric | Definition | Why it matters |
|---|---|---|
| Time to first saved issue | Time from completed sign-in to first saved issue. | Measures discovery clarity. |
| Recommendation save rate | Saved issues divided by issues shown. | Measures perceived relevance. |
| Saved-to-exploring rate | Saved issues moved to Exploring. | Measures intent beyond bookmarking. |
| Exploring-to-in-progress rate | Tracked issues moved to In progress. | Measures follow-through. |
| PR attachment rate | In-progress contributions with a PR URL. | Measures contribution completion behavior. |
| Merge rate | Contributions marked merged divided by contributions with PRs. | Measures successful outcomes. |
| Recommendation feedback rate | Issues marked irrelevant or unavailable divided by issues shown. | Helps improve matching. |
| Return rate | Active contributors returning within 7 and 30 days. | Measures ongoing usefulness. |

Do not optimize for raw swipes, time on page or total AI generations as primary success metrics.

---

## 15. Delivery roadmap

### Release 1: Clarity and trust

**Objective:** Make the existing application easy to understand and reliable to use.

Scope:
- Clarify Save, Pass, Undo and Remove terminology.
- Replace ambiguous issue badges.
- Rename Match score to Profile fit.
- Return a numeric score breakdown from the Worker.
- Explain the score's limits.
- Add full issue details on demand.
- Improve saved-plan states and AI fallback wording.
- Add clearer empty, loading, rate-limit and retry states.
- Confirm responsive and keyboard behavior.
- Add tests for all changed states and score explanations.

**Exit criteria:** Every visible primary control has one clear meaning. A user can understand why an issue is recommended and what happens after each action. No existing authentication or persistence behavior regresses.

### Release 2: Personalization and contribution tracking

**Objective:** Help users find better-fit tasks and follow through.

Scope:
- Developer profile preferences.
- Editable languages, frameworks and tools.
- Interest areas, contribution types and learning goals.
- User preference persistence in D1.
- Contribution tracker with status groups.
- Contribution workspace.
- Editable checklist and private notes.
- Pull-request URL field.
- Contribution history.

**Exit criteria:** A user can configure a profile, save an issue, move it into a contribution workspace, track its steps, record a PR and retain the history after refresh and sign-in from another device.

### Release 3: Repository intelligence and GitHub sync

**Objective:** Reduce uncertainty and automate read-only contribution tracking.

Scope:
- Issue readiness assessment with evidence.
- Repository README and contribution-guide analysis.
- Relevant file-path suggestions backed by retrieved source files.
- Repository health signals with freshness information.
- Read-only public pull-request synchronization.
- User confirmation for uncertain PR matches.

**Exit criteria:** Every generated assessment separates facts and inferences, links to its evidence and handles unavailable repository data safely. PR sync never writes to GitHub and never overwrites a more reliable user update after a failed sync.

### Explicitly deferred

- Creating branches, commits, comments or pull requests on behalf of users.
- Repository write permissions.
- Public leaderboards and arbitrary gamification points.
- Generic AI chat without a specific contribution workflow.
- Team workspaces and organization administration.
- Payments and subscriptions.
- Native mobile applications.
- Social feeds and follower systems.

---

## 16. Release 1 implementation backlog

The following is the recommended first engineering sequence.

### R1.1: Product language and state definitions

- [ ] Create shared label configuration for issue signals.
- [ ] Replace `Quiet` with `No recent activity`.
- [ ] Replace the current `Unassigned` badge with `No discussion yet`.
- [ ] Replace `Recently opened` with `Opened recently`.
- [ ] Change visible `Match score` labels to `Profile fit`.
- [ ] Add tooltips or accessible disclosures explaining each badge.
- [ ] Clarify Remove behavior in UI copy and confirmation.

### R1.2: Explainable match score

- [ ] Refactor scoring into a typed breakdown result.
- [ ] Return `scoreBreakdown` with every issue card.
- [ ] Ensure `total` equals the sum of applied signals and is capped at 100.
- [ ] Add a `How profile fit is calculated` panel.
- [ ] Explain that the score is not difficulty or merge probability.
- [ ] Add boundary tests for every score component.
- [ ] Verify that `help wanted` is not described as adding score points under the current algorithm.

### R1.3: Issue details

- [ ] Add an authenticated Worker endpoint for full issue details.
- [ ] Validate owner, repository and issue number.
- [ ] Fetch details only when the user opens the panel.
- [ ] Render full issue Markdown safely.
- [ ] Include loading, not-found, rate-limit and retry states.
- [ ] Keep the canonical GitHub link visible.

### R1.4: Saved issue clarity

- [ ] Standardize plan state labels.
- [ ] Explain when the template fallback is shown.
- [ ] Add a confirmation for Remove from Saved.
- [ ] Clarify that Remove does not restore the issue to Discover.
- [ ] Verify copy-plan behavior and accessible success/error feedback.

### R1.5: Quality and regression coverage

- [ ] Add component tests for badge wording and tooltips.
- [ ] Add tests for score breakdown serialization.
- [ ] Add Worker tests for issue details validation and upstream errors.
- [ ] Add end-to-end tests for Save, Pass, Undo and Remove.
- [ ] Test keyboard operation and reduced motion.
- [ ] Test layouts at 320px, 375px, 768px, 1024px and 1440px widths.
- [ ] Test that no OAuth token reaches the browser.

---

## 17. Definition of done

A feature is ready to ship when:

- Its user problem and intended outcome are documented.
- Its screen states cover loading, success, empty, error and retry behavior where relevant.
- Its API input and output types are defined and validated.
- Its data access is scoped to the authenticated user.
- Its UI works with keyboard and assistive technology.
- Its layout works on mobile and desktop.
- Its tests cover normal, boundary and failure behavior.
- It does not break existing OAuth, issue review history, saved issues or contribution plans.
- Its user-facing copy accurately describes what the feature does and does not do.
- Any AI-generated output is labelled, validated and supported by appropriate evidence.

---

## 18. Open product decisions

These decisions should be resolved before the related release begins. They do not block Release 1 unless the scope expands.

1. **Difficulty model:** Should difficulty be selected by the user, inferred from repository evidence, or shown as both? Recommendation: user preference is explicit; issue difficulty is an estimate with evidence and confidence language.
2. **Saved issue retention:** Should users be able to archive saved issues indefinitely? Recommendation: yes, but allow filtering archived items out of the default list.
3. **Contribution notes:** Should notes support Markdown? Recommendation: plain text first, Markdown later if users request it.
4. **PR sync permission:** Should Kindred ever support private repository PR sync? Recommendation: launch public-only first and request additional permission only after validating demand.
5. **AI model and cost limits:** What per-user limit should apply to repository assessments? Define this before Release 3 implementation.
6. **Account deletion:** What retention period applies to backups and aggregate analytics? Define this before collecting long-lived contribution history.

---

## 19. Source-of-truth and change control

- The current application source and existing `.kiro/specs/spec-a-auth` through `spec-d-matches` define the implemented baseline.
- This document defines product direction and additional requirements. It does not claim that Release 1, 2 or 3 additions are already implemented.
- Before changing the score algorithm, D1 schema, OAuth scopes or GitHub request volume, update the relevant technical design and tests.
- Keep implementation tasks small enough to review independently.
- Update this document when product behavior changes. Do not silently change the meaning of an existing action or score.
