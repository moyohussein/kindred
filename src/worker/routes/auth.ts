import { Hono } from 'hono'
import { getCookie, setCookie, deleteCookie } from 'hono/cookie'
import {
  generateId,
  signCookie,
  verifyCookie,
  setSession,
  deleteSession,
} from '../lib/session'
import { exchangeCode, getUser } from '../lib/github'
import type { Context } from 'hono'
import type { Bindings, SessionData } from '../types'

const auth = new Hono<{ Bindings: Bindings }>()

function safeProjectReturnPath(value: string | undefined): string | null {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.includes('\\')) return null
  try {
    const url = new URL(value, 'https://kindred.invalid')
    if (url.origin !== 'https://kindred.invalid') return null
    const allowed = url.pathname === '/projects/new'
      || url.pathname === '/projects/mine'
      || /^\/projects\/[a-z0-9]+(?:-[a-z0-9]+)*$/i.test(url.pathname)
      // App pages, so a reconnect can return the user where they were.
      || /^\/(?:swipe|matches|skipped|profile|contributions)(?:\/[A-Za-z0-9_-]+)?$/.test(url.pathname)
    return allowed ? `${url.pathname}${url.search}` : null
  } catch {
    return null
  }
}

const OAUTH_REDIRECT = 'https://github.com/login/oauth/authorize'
const COOKIE_OPTIONS = {
  httpOnly: true,
  secure: true,
  sameSite: 'Lax',
  maxAge: 600,
  path: '/',
} as const

/**
 * One OAuth start for all three entry points. They differ only by the scopes
 * they ask for and by the marker that tells the callback which upgrade the user
 * just approved, so the state/cookie/redirect dance lives here once.
 */
function startOauth(c: Context<{ Bindings: Bindings }>, scope: string, next?: 'projects'): Response {
  const state = generateId(16)
  const redirectUri = new URL('/auth/callback', new URL(c.req.url).origin).toString()

  const params = new URLSearchParams({
    client_id: c.env.GITHUB_CLIENT_ID,
    redirect_uri: redirectUri,
    scope,
    state,
  })

  setCookie(c, '__Host-state', state, COOKIE_OPTIONS)
  if (next) {
    setCookie(c, '__Host-oauth-next', next, COOKIE_OPTIONS)
  } else {
    deleteCookie(c, '__Host-oauth-next', COOKIE_OPTIONS)
  }

  const returnPath = safeProjectReturnPath(c.req.query('next'))
  if (returnPath) {
    setCookie(c, '__Host-oauth-return', returnPath, COOKIE_OPTIONS)
  } else {
    deleteCookie(c, '__Host-oauth-return', COOKIE_OPTIONS)
  }

  return c.redirect(`${OAUTH_REDIRECT}?${params.toString()}`)
}

// Basic sign-in. Everything else is an optional upgrade requested only when a
// feature needs more access than reading the user's profile.
auth.get('/login', (c) => startOauth(c, 'read:user'))

// Repository access upgrade for project registration. Basic sign-in remains
// read:user. Repository listing does not need GitHub Projects access.
auth.get('/connect-repositories', (c) => startOauth(c, 'read:user public_repo read:org', 'projects'))

// Optional GitHub Projects V2 access upgrade. This is requested only when a
// maintainer links or manages a remote Projects board.
auth.get('/connect-projects', (c) => startOauth(c, 'read:user public_repo read:org project', 'projects'))

auth.get('/callback', async (c) => {
  const { code, state } = c.req.query()
  const storedState = getCookie(c, '__Host-state')
  const oauthNext = getCookie(c, '__Host-oauth-next')
  const returnPath = safeProjectReturnPath(getCookie(c, '__Host-oauth-return'))

  if (!code || !state || !storedState || state !== storedState) {
    return c.json({ error: 'invalid_state' }, 400)
  }

  try {
    const redirectUri = new URL('/auth/callback', new URL(c.req.url).origin).toString()
    const token = await exchangeCode(
      code,
      c.env.GITHUB_CLIENT_ID,
      c.env.GITHUB_CLIENT_SECRET,
      redirectUri,
    )
    const user = await getUser(token)

    const previousCookie = getCookie(c, '__Host-session') ?? ''
    const previousSessionId = await verifyCookie(previousCookie, c.env.SESSION_SECRET)
    if (previousSessionId) await deleteSession(previousSessionId, c.env.SESSIONS)

    const sessionId = generateId(32)
    const sessionData: SessionData = {
      userId: user.id,
      login: user.login,
      avatarUrl: user.avatarUrl,
      accessToken: token,
    }

    await setSession(sessionId, sessionData, c.env.SESSIONS)

    const signedCookie = await signCookie(sessionId, c.env.SESSION_SECRET)

    setCookie(c, '__Host-session', signedCookie, {
      httpOnly: true,
      secure: true,
      sameSite: 'Lax',
      maxAge: 604800,
      path: '/',
    })

    // Clear state cookie
    // A __Host- cookie can only be cleared by a Set-Cookie that also carries
    // Secure and Path=/; Hono throws otherwise.
    deleteCookie(c, '__Host-state', {
      path: '/',
      secure: true,
      httpOnly: true,
      sameSite: 'Lax',
    })

    deleteCookie(c, '__Host-oauth-next', {
      path: '/',
      secure: true,
      httpOnly: true,
      sameSite: 'Lax',
    })
    deleteCookie(c, '__Host-oauth-return', {
      path: '/',
      secure: true,
      httpOnly: true,
      sameSite: 'Lax',
    })

    return c.redirect(oauthNext === 'projects' ? (returnPath ?? '/projects') : (returnPath ?? '/swipe'))
  } catch (err) {
    console.error('OAuth callback error:', err)
    return c.redirect('/?error=auth_failed')
  }
})

auth.post('/logout', async (c) => {
  const raw = getCookie(c, '__Host-session') ?? ''
  const sessionId = await verifyCookie(raw, c.env.SESSION_SECRET)

  if (sessionId) {
    await deleteSession(sessionId, c.env.SESSIONS)
  }

  // Must repeat Secure/Path for a __Host- prefixed cookie, otherwise Hono's
  // serializer throws and the session cookie is never cleared.
  deleteCookie(c, '__Host-session', {
    path: '/',
    secure: true,
    httpOnly: true,
    sameSite: 'Lax',
  })

  return c.json({ ok: true })
})

export { auth }
