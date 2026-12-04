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

  return c.redirect(`https://github.com/login/oauth/authorize?${params.toString()}`)
})

auth.get('/callback', async (c) => {
  const { code, state } = c.req.query()
  const storedState = getCookie(c, '__Host-state')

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
    deleteCookie(c, '__Host-state', { path: '/' })

    return c.redirect('/swipe')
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

  deleteCookie(c, '__Host-session', { path: '/' })

  return c.json({ ok: true })
})

export { auth }
