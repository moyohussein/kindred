import { Hono } from 'hono'
import { getCookie } from 'hono/cookie'
import { auth } from './routes/auth'
import { profile } from './routes/profile'
import { issues } from './routes/issues'
import { swipes } from './routes/swipes'
import { matches } from './routes/matches'
import { contributions } from './routes/contributions'
import { publicApi } from './routes/public-api'
import { projects } from './routes/projects'
import { verifyCookie, getSession } from './lib/session'
import type { SessionData } from '../shared/types'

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

type Variables = {
  session: SessionData;
}

const app = new Hono<{ Bindings: Bindings; Variables: Variables }>()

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

// Catch-all 404 for unknown /api/ paths
app.notFound((c) => {
  if (c.req.path.startsWith('/api/')) {
    return c.json({ error: 'not_found' }, 404)
  }
  // For non-API paths, let ASSETS handle it (SPA fallback)
  return c.env.ASSETS.fetch(c.req.raw)
})

export default app
