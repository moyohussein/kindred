/**
 * Creates a test session:
 * 1. Generates a session ID
 * 2. Signs it with HMAC-SHA256 to produce the __Host-session cookie value
 * 3. Outputs the KV key, KV value (session JSON), and signed cookie
 *
 * Run: node test/create-test-session.mjs [userId] [login]
 */

import fs from 'fs';

// Read SESSION_SECRET from .dev.vars or the environment — never hardcode it.
function loadSecret() {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET
  try {
    const vars = fs.readFileSync(new URL('../.dev.vars', import.meta.url), 'utf8')
    const match = vars.match(/^SESSION_SECRET=(.+)$/m)
    if (match) return match[1].trim()
  } catch {}
  console.error('SESSION_SECRET not found. Set it in .dev.vars or the environment.')
  process.exit(1)
}

const SECRET = loadSecret()
const userId = process.argv[2] || 'user_111111'
const login = process.argv[3] || 'testuser'
const avatarUrl = 'https://avatars.githubusercontent.com/u/111111'
const accessToken = 'ghs_fake_token_for_testing'

// generateId
function generateId(bytes = 32) {
  const arr = new Uint8Array(bytes)
  crypto.getRandomValues(arr)
  return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('')
}

async function importKey(secret) {
  const enc = new TextEncoder()
  return crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  )
}

function base64urlEncode(buf) {
  const bytes = new Uint8Array(buf)
  let str = ''
  for (const b of bytes) str += String.fromCharCode(b)
  return btoa(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '')
}

async function signCookie(sessionId, secret) {
  const key = await importKey(secret)
  const enc = new TextEncoder()
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(sessionId))
  return `${sessionId}.${base64urlEncode(sig)}`
}

const sessionId = generateId(32)
const sessionData = { userId, login, avatarUrl, accessToken }
const signedCookie = await signCookie(sessionId, SECRET)

console.log('SESSION_ID=' + sessionId)
console.log('KV_KEY=session:' + sessionId)
console.log('KV_VALUE=' + JSON.stringify(JSON.stringify(sessionData)))
console.log('SIGNED_COOKIE=' + signedCookie)
console.log('USER_ID=' + userId)
