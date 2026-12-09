#!/usr/bin/env node
/**
 * Creates signed test sessions for the e2e scripts and stores them in the
 * local dev KV, so `npm run test:e2e` works on a clean checkout.
 *
 * The e2e scripts hardcode the user ids they clean up after, so each one gets
 * a session for exactly that user. The secret is read from the environment or
 * .dev.vars and never printed.
 *
 * Run: node scripts/seed-sessions.mjs
 */
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const OUT = path.join(root, '.e2e-sessions.json')

const USERS = [
  { name: 'plan', userId: 'user_plan_920', login: 'planuser' },
  { name: 'workspace', userId: 'user_ws_910', login: 'wsuser' },
  { name: 'contributions', userId: 'user_e2e_900', login: 'e2euser' },
]

function loadSecret() {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET
  try {
    const vars = fs.readFileSync(path.join(root, '.dev.vars'), 'utf8')
    const match = vars.match(/^SESSION_SECRET=(.+)$/m)
    if (match) return match[1].trim()
  } catch {
    // fall through to the error below
  }
  console.error('SESSION_SECRET not found. Set it in .dev.vars or the environment.')
  process.exit(1)
}

const secret = loadSecret()

function signCookie(sessionId) {
  const signature = crypto
    .createHmac('sha256', secret)
    .update(sessionId)
    .digest('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=/g, '')
  return `${sessionId}.${signature}`
}

function putSession(sessionId, data) {
  execFileSync(
    'npx',
    ['wrangler', 'kv', 'key', 'put', '--local', '--binding', 'SESSIONS', `session:${sessionId}`, JSON.stringify(data)],
    { cwd: root, stdio: 'ignore' },
  )
}

const sessions = {}
for (const user of USERS) {
  const sessionId = `e2e-${user.name}-${crypto.randomBytes(8).toString('hex')}`
  const data = {
    userId: user.userId,
    login: user.login,
    avatarUrl: 'https://avatars.githubusercontent.com/u/1?v=4',
    accessToken: 'ghp_fakeTokenForLocalTestingOnly123456789',
  }
  putSession(sessionId, data)
  sessions[user.name] = { userId: user.userId, cookie: signCookie(sessionId) }
  console.log(`seeded ${user.name.padEnd(14)} ${user.userId}`)
}

fs.writeFileSync(OUT, JSON.stringify(sessions, null, 2))
console.log(`\nwrote ${path.relative(root, OUT)} (gitignored)`)
