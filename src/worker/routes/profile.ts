import { Hono } from 'hono'
import { getTopLanguages } from '../lib/github'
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

type Variables = {
  session: SessionData;
}

const profile = new Hono<{ Bindings: Bindings; Variables: Variables }>()

profile.get('/', async (c) => {
  const session = c.get('session')
  const languages = await getTopLanguages(session.userId, session.accessToken, c.env.CACHE)

  return c.json({
    login: session.login,
    avatarUrl: session.avatarUrl,
    languages,
  })
})

export { profile }
