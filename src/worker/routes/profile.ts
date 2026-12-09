import { Hono } from 'hono'
import { getAccountDetails, getTopLanguages } from '../lib/github'
import type { ProfileResponse } from '../../shared/types'
import { loadProfileStats } from '../lib/stats'
import type { AppEnv, SessionData } from '../types'

const profile = new Hono<AppEnv>()

profile.get('/', async (c) => {
  const session = c.get('session')
  const { userId, accessToken, login, avatarUrl } = session

  // The three reads are independent: a GitHub outage or a cold database must
  // not blank the whole profile.
  const [languages, account, stats] = await Promise.all([
    getTopLanguages(userId, accessToken, c.env.CACHE).catch(() => []),
    getAccountDetails(userId, accessToken, c.env.CACHE),
    loadProfileStats(c.env.DB, userId),
  ])

  const body: ProfileResponse = { login, avatarUrl, languages, account, stats }
  return c.json(body)
})

export { profile }
