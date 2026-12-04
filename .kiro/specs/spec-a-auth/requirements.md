# Spec A — Authentication and Profile: Requirements

## Overview
This spec covers GitHub OAuth sign-in, secure session management, and top-language detection from the user's public repos. It is the foundation for all other specs.

## Requirements (EARS notation)

### Landing and sign-in
1. **WHEN** a visitor opens the app without an active session, **THE SYSTEM SHALL** show a landing page with a "Sign in with GitHub" button, a tagline ("Swipe right on open source"), and a brief product description.
2. **WHEN** the visitor clicks "Sign in with GitHub", **THE SYSTEM SHALL** navigate to `GET /auth/login`.

### OAuth flow
3. **WHEN** `GET /auth/login` is called, **THE SYSTEM SHALL** generate a cryptographically random `state` value (at least 16 bytes, hex-encoded), store it as a `__Host-state` HttpOnly Secure SameSite=Lax cookie with a 10-minute max-age, and redirect the browser to GitHub's authorize URL with `client_id`, `redirect_uri`, `scope=read:user`, and `state`.
4. **WHEN** GitHub redirects to `GET /auth/callback` with `code` and `state` parameters, **THE SYSTEM SHALL** read the `__Host-state` cookie, compare it to the `state` query parameter, and reject the request if either is absent or they do not match.
5. **IF** the state check fails, **THEN THE SYSTEM SHALL** respond HTTP 400 with `{ "error": "invalid_state" }` and create no session.
6. **WHEN** the state check passes, **THE SYSTEM SHALL** exchange the `code` for a GitHub access token using a server-side `fetch` POST to `https://github.com/login/oauth/access_token`.
7. **WHEN** the token exchange succeeds, **THE SYSTEM SHALL** fetch the authenticated user's profile from `GET /user`, store `{ userId, login, avatarUrl, accessToken }` in `SESSIONS` KV under a randomly generated session ID with a 7-day TTL, set a signed HttpOnly Secure SameSite=Lax `__Host-session` cookie containing `sessionId.HMAC-SHA256-signature`, clear the state cookie, and redirect to `/swipe`.
8. **THE SYSTEM SHALL** sign the session cookie using HMAC-SHA256 via `crypto.subtle` with the `SESSION_SECRET` binding. The signature must cover the session ID string.
9. **THE SYSTEM SHALL NEVER** include the GitHub access token in any response body, cookie, header, or log visible to the client.

### Logout
10. **WHEN** `POST /auth/logout` is called, **THE SYSTEM SHALL** delete the KV session entry and set the `__Host-session` cookie with `Max-Age=0` to clear it, then respond `{ "ok": true }`.

### Auth middleware
11. **WHEN** any request to `/api/*` arrives, **THE SYSTEM SHALL** verify the session cookie signature, look up the session in KV, and attach the session data to the Hono context.
12. **IF** the cookie is absent, the signature is invalid, or the KV session is missing or expired, **THEN THE SYSTEM SHALL** respond HTTP 401 `{ "error": "unauthorized" }` and not call the route handler.

### Profile — top languages
13. **WHEN** `GET /api/profile` is called by an authenticated user, **THE SYSTEM SHALL** fetch up to 100 of the user's public repos sorted by `pushed`, count occurrences of each repo's primary language, weight recent repos more (pushed within 90 days × 2), deduplicate, and return `{ login, avatarUrl, languages: [{ name, weight }] }` with languages sorted by weight descending, limited to the top 5.
14. **IF** the user has fewer than 3 distinct languages, **THE SYSTEM SHALL** fill the list from a default set `["TypeScript", "Python", "JavaScript"]` until at least 3 languages are present.
15. **THE SYSTEM SHALL** cache the profile response in `CACHE` KV under key `profile:{userId}` for 1 hour. A second call within the TTL must not make any GitHub API requests.

### Error handling
16. **IF** GitHub returns a 403 or 429 with `X-RateLimit-Remaining: 0`, **THE SYSTEM SHALL** respond HTTP 429 `{ "error": "rate_limited", "retryAfter": N }` where N is the value of the `X-RateLimit-Reset` header minus the current Unix timestamp.
17. **IF** any unexpected error occurs during OAuth, **THE SYSTEM SHALL** redirect to `/?error=auth_failed` so the landing page can show a user-friendly message.

## Acceptance criteria
- Visiting `/` signed out shows the landing page (not a redirect to `/swipe`).
- Clicking sign-in starts the OAuth flow; after completing it the user lands on `/swipe`.
- Opening `/swipe` signed out redirects to `/`.
- A cookie with a valid session ID but tampered HMAC returns 401 on any `/api/*` call.
- An OAuth callback with a missing or mismatched state returns 400 and stores nothing in KV.
- `GET /api/profile` called twice within 1 hour makes exactly 1 set of GitHub API calls.
- A user with 0 public repos receives `["TypeScript", "Python", "JavaScript"]` as languages.
