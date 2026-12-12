import { Hono } from 'hono'
import { getCookie, deleteCookie } from 'hono/cookie'
import { HTTPException } from 'hono/http-exception'
import { auth } from './routes/auth'
import { profile } from './routes/profile'
import { issues } from './routes/issues'
import { swipes } from './routes/swipes'
import { matches } from './routes/matches'
import { contributions } from './routes/contributions'
import { publicApi } from './routes/public-api'
import { projects } from './routes/projects'
import { membership, userMembership, invitationActions } from './routes/membership'
import { GitHubAuthError } from './lib/github'
import { verifyCookie, getSession, deleteSession } from './lib/session'
import type { AppEnv } from './types'

const app = new Hono<AppEnv>()

// Health check
app.get('/health', (c) => c.json({ ok: true }))

// Auth routes (public)
app.route('/auth', auth)

// Read-only API for agents and scripts: no session, no per-user data.
app.route('/public', publicApi)

// Auth middleware for all /api/* routes
app.use('/api/*', async (c, next) => {
  const raw = getCookie(c, '__Host-session') ?? ''
  const sessionId = await verifyCookie(raw, c.env.SESSION_SECRET)

  if (!sessionId) {
    return c.json({ error: 'unauthorized' }, 401)
  }

  const session = await getSession(sessionId, c.env.SESSIONS)

  if (!session) {
    return c.json({ error: 'unauthorized' }, 401)
  }

  c.set('session', session)
  await next()
})

// API routes (protected)
app.route('/api/profile', profile)
app.route('/api/issues', issues)
app.route('/api/swipes', swipes)
app.route('/api/matches', matches)
app.route('/api/contributions', contributions)
app.route('/api/projects', projects)
app.route('/api/projects', membership)
app.route('/api/users/me', userMembership)
app.route('/api/project-invitations', invitationActions)

// Every failure leaves the API in the same `{ error: string }` shape the client
// parses. Without this, an unexpected throw (a D1 batch failing, a GitHub
// outage) surfaces Hono's plain-text 500 and the web app cannot read it.
app.onError(async (error, c) => {
  console.error('Unhandled Worker error:', error)
  if (error instanceof HTTPException) {
    return c.json({ error: error.message || 'request_failed' }, error.status)
  }
  // GitHub rejected the user's stored token (revoked, scope changed). The
  // session can never recover, so tear it down and tell the client to send the
  // user back through OAuth instead of leaving them "signed in" but broken.
  if (error instanceof GitHubAuthError && c.req.path.startsWith('/api/')) {
    const raw = getCookie(c, '__Host-session') ?? ''
    const sessionId = await verifyCookie(raw, c.env.SESSION_SECRET)
    if (sessionId) await deleteSession(sessionId, c.env.SESSIONS)
    deleteCookie(c, '__Host-session', {
      path: '/',
      secure: true,
      httpOnly: true,
      sameSite: 'Lax',
    })
    return c.json({ error: 'github_reconnect' }, 401)
  }
  return c.json({ error: 'server_error' }, 500)
})

// Catch-all 404 for unknown /api/ paths
app.notFound((c) => {
  if (c.req.path.startsWith('/api/')) {
    return c.json({ error: 'not_found' }, 404)
  }
  // For non-API paths, let ASSETS handle it (SPA fallback)
  return c.env.ASSETS.fetch(c.req.raw)
})

export default app
