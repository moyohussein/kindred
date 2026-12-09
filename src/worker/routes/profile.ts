import { Hono } from 'hono'
import { getAccountDetails, getTopLanguages } from '../lib/github'
import type { ProfileResponse, ProfileStats, SessionData } from '../../shared/types'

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

interface StatsRow {
  saved: number
  tracked: number
  in_progress: number
  merged: number
  skipped: number
}

profile.get('/', async (c) => {
  const session = c.get('session')
  const { userId, accessToken, login, avatarUrl } = session

  // The three reads are independent: a GitHub outage or a cold database must
  // not blank the whole profile.
  const [languages, account, statsRow] = await Promise.all([
    getTopLanguages(userId, accessToken, c.env.CACHE).catch(() => []),
    getAccountDetails(userId, accessToken, c.env.CACHE),
    c.env.DB.prepare(
      `SELECT
         (SELECT COUNT(*) FROM matches WHERE user_id = ?) AS saved,
         (SELECT COUNT(*) FROM contributions WHERE user_id = ?) AS tracked,
         (SELECT COUNT(*) FROM contributions WHERE user_id = ? AND status = 'in_progress') AS in_progress,
         (SELECT COUNT(*) FROM contributions WHERE user_id = ? AND status = 'merged') AS merged,
         (SELECT COUNT(*) FROM swipes WHERE user_id = ? AND direction = 'left') AS skipped`,
    )
      .bind(userId, userId, userId, userId, userId)
      .first<StatsRow>()
      .catch(() => null),
  ])

  const stats: ProfileStats | undefined = statsRow
    ? {
        saved: statsRow.saved,
        tracked: statsRow.tracked,
        inProgress: statsRow.in_progress,
        merged: statsRow.merged,
        skipped: statsRow.skipped,
      }
    : undefined

  const body: ProfileResponse = { login, avatarUrl, languages, account, stats }
  return c.json(body)
})

export { profile }
