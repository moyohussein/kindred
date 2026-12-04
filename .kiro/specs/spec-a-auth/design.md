# Spec A — Authentication and Profile: Design

## Architecture decisions

### Session cookie format
`__Host-session` cookie value: `${sessionId}.${base64url(hmacSignature)}`
- `sessionId`: 32 random bytes, hex-encoded (64 chars).
- `hmacSignature`: HMAC-SHA256 of `sessionId` with key derived from `SESSION_SECRET` via `crypto.subtle.importKey`.
- Verification: re-compute the HMAC and use `crypto.subtle.verify` (constant-time compare) to prevent timing attacks.
- The `__Host-` prefix enforces `Secure`, forbids `Domain`, and requires `Path=/` — adds defence-in-depth.

### KV session schema
Key: `session:{sessionId}`
Value (JSON):
```ts
{
  userId: string;      // GitHub numeric id, stored as string
  login: string;
  avatarUrl: string;
  accessToken: string; // GitHub OAuth token — never sent to client
}
```
TTL: 7 days (604800 seconds).

### Top-language algorithm
```
repos = fetch up to 100 repos, sorted by pushed desc
for each repo:
  if repo.language is null, skip
  weight = repo.language already counted ? 1 : 1
  if repo.pushed_at > now - 90 days: weight += 1
  langMap[repo.language] += weight
sort langMap entries by value desc, take top 5
if result.length < 3: append defaults until length == 3
```

### Cache key scheme
- Profile: `profile:{userId}` — TTL 1 hour
- Issue feed: `issues:{sortedLangs}:{page}` — TTL 5 minutes
- Both use `env.CACHE` KV.

## Module design

### `src/worker/lib/session.ts`
```ts
export async function signCookie(sessionId: string, secret: string): Promise<string>
export async function verifyCookie(cookie: string, secret: string): Promise<string | null> // returns sessionId or null
export async function getSession(sessionId: string, kv: KVNamespace): Promise<SessionData | null>
export async function setSession(sessionId: string, data: SessionData, kv: KVNamespace): Promise<void>
export async function deleteSession(sessionId: string, kv: KVNamespace): Promise<void>
export function generateId(bytes?: number): string // crypto.getRandomValues, hex-encoded
```

### `src/worker/lib/github.ts` (auth-related portion)
```ts
export async function exchangeCode(code: string, env: Env): Promise<string> // returns access_token
export async function getUser(token: string): Promise<GitHubUser>
export async function getTopLanguages(userId: string, token: string, cache: KVNamespace): Promise<Language[]>
```

### `src/worker/routes/auth.ts`
Three Hono route handlers. Each is 10–20 lines: validate, call lib, return response.

### `src/worker/routes/profile.ts`
One Hono route handler: read session from context, call `getTopLanguages`, return JSON.

## Auth middleware
```ts
app.use('/api/*', async (c, next) => {
  const raw = getCookie(c, '__Host-session') ?? ''
  const sessionId = await verifyCookie(raw, c.env.SESSION_SECRET)
  if (!sessionId) return c.json({ error: 'unauthorized' }, 401)
  const session = await getSession(sessionId, c.env.SESSIONS)
  if (!session) return c.json({ error: 'unauthorized' }, 401)
  c.set('session', session)
  await next()
})
```

## React — Landing page
Renders when `useAuth()` hook returns `{ user: null }`.
- Full-bleed dark background with subtle neutral background treatment.
- Kindred wordmark with a Manrope headline and calm, editorial typography.
- Tagline and three-bullet description.
- One CTA button: `<a href="/auth/login">Sign in with GitHub</a>` (not a client fetch — a real navigation so the browser follows the redirect chain correctly).
- If `?error=auth_failed` is in the URL, show a dismissible error banner.

## React — Auth state
`useAuth` hook calls `GET /api/profile` on mount. While loading, show a skeleton. On 401, the user is signed out. The hook is in `src/web/hooks/useAuth.ts` and stores the result in React context (not localStorage — the Worker is the source of truth).

## Sequence diagram
```
Browser          Worker            GitHub           KV
  |                |                  |               |
  |-- GET /auth/login -->             |               |
  |                |-- set state cookie               |
  |<-- 302 github.com/oauth ?state=X --              |
  |                |                  |               |
  |-- GET github.com/oauth (user approves) -->        |
  |<-- 302 /auth/callback?code=Y&state=X --           |
  |                |                  |               |
  |-- GET /auth/callback?code=Y&state=X -->           |
  |                |-- verify state   |               |
  |                |-- POST /login/oauth/access_token |
  |                |<-- { access_token } --           |
  |                |-- GET /user ---> |               |
  |                |<-- { id, login, avatar_url } -   |
  |                |-- KV.put(session:ID, data) ----> |
  |                |-- set __Host-session cookie      |
  |<-- 302 /swipe --                 |               |
```
