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
import type { SessionData } from '../../shared/types'

type Bindings = {
  DB: D1Database;
  SESSIONS: KVNamespace;
  CACHE: KVNamespace;
  AI: Ai;
  ASSETS: Fetcher;
  SESSION_SECRET: string;
  GITHUB_CLIENT_ID: string;
  GITHUB_CLIENT_SECRET: string;
}

const auth = new Hono<{ Bindings: Bindings }>()

function safeProjectReturnPath(value: string | undefined): string | null {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.includes('\\')) return null
  try {
    const url = new URL(value, 'https://kindred.invalid')
    if (url.origin !== 'https://kindred.invalid') return null
    const allowed = url.pathname === '/projects/new'
      || url.pathname === '/projects/mine'
      || /^\/projects\/[a-z0-9]+(?:-[a-z0-9]+)*$/i.test(url.pathname)
    return allowed ? `${url.pathname}${url.search}` : null
  } catch {
    return null
  }
}

auth.get('/login', (c) => {
  const state = generateId(16)
  const redirectUri = new URL('/auth/callback', new URL(c.req.url).origin).toString()

  const params = new URLSearchParams({
    client_id: c.env.GITHUB_CLIENT_ID,
    redirect_uri: redirectUri,
    scope: 'read:user',
    state,
  })

  setCookie(c, '__Host-state', state, {
    httpOnly: true,
    secure: true,
    sameSite: 'Lax',
    maxAge: 600,
    path: '/',
  })
  deleteCookie(c, '__Host-oauth-next', {
    path: '/',
    secure: true,
    httpOnly: true,
    sameSite: 'Lax',
  })
  const returnPath = safeProjectReturnPath(c.req.query('next'))
  if (returnPath) {
    setCookie(c, '__Host-oauth-return', returnPath, {
      httpOnly: true,
      secure: true,
      sameSite: 'Lax',
      maxAge: 600,
      path: '/',
    })
  } else {
    deleteCookie(c, '__Host-oauth-return', { path: '/', secure: true, httpOnly: true, sameSite: 'Lax' })
  }

  return c.redirect(`https://github.com/login/oauth/authorize?${params.toString()}`)
})


// Optional repository access upgrade for project registration. Basic sign-in
// remains read:user. Repository listing does not need GitHub Projects access.
auth.get('/connect-repositories', (c) => {
  const state = generateId(16)
  const redirectUri = new URL('/auth/callback', new URL(c.req.url).origin).toString()
  const params = new URLSearchParams({
    client_id: c.env.GITHUB_CLIENT_ID,
    redirect_uri: redirectUri,
    scope: 'read:user public_repo read:org',
    state,
  })

  setCookie(c, '__Host-state', state, {
    httpOnly: true,
    secure: true,
    sameSite: 'Lax',
    maxAge: 600,
    path: '/',
  })
  setCookie(c, '__Host-oauth-next', 'projects', {
    httpOnly: true,
    secure: true,
    sameSite: 'Lax',
    maxAge: 600,
    path: '/',
  })
  const returnPath = safeProjectReturnPath(c.req.query('next'))
  if (returnPath) {
    setCookie(c, '__Host-oauth-return', returnPath, {
      httpOnly: true,
      secure: true,
      sameSite: 'Lax',
      maxAge: 600,
      path: '/',
    })
  } else {
    deleteCookie(c, '__Host-oauth-return', { path: '/', secure: true, httpOnly: true, sameSite: 'Lax' })
  }

  return c.redirect(`https://github.com/login/oauth/authorize?${params.toString()}`)
})

// Optional GitHub Projects V2 access upgrade. This is requested only when a
// maintainer links or manages a remote Projects board.
auth.get('/connect-projects', (c) => {
  const state = generateId(16)
  const redirectUri = new URL('/auth/callback', new URL(c.req.url).origin).toString()
  const params = new URLSearchParams({
    client_id: c.env.GITHUB_CLIENT_ID,
    redirect_uri: redirectUri,
    scope: 'read:user public_repo read:org project',
    state,
  })

  setCookie(c, '__Host-state', state, {
    httpOnly: true,
    secure: true,
    sameSite: 'Lax',
    maxAge: 600,
    path: '/',
  })
  setCookie(c, '__Host-oauth-next', 'projects', {
    httpOnly: true,
    secure: true,
    sameSite: 'Lax',
    maxAge: 600,
    path: '/',
  })
  const returnPath = safeProjectReturnPath(c.req.query('next'))
  if (returnPath) {
    setCookie(c, '__Host-oauth-return', returnPath, {
      httpOnly: true,
      secure: true,
      sameSite: 'Lax',
      maxAge: 600,
      path: '/',
    })
  } else {
    deleteCookie(c, '__Host-oauth-return', { path: '/', secure: true, httpOnly: true, sameSite: 'Lax' })
  }

  return c.redirect(`https://github.com/login/oauth/authorize?${params.toString()}`)
})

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
