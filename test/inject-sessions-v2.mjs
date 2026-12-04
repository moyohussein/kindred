/**
 * Injects test sessions into miniflare's local KV SQLite + blob store.
 * Requires wrangler dev server to be STOPPED first.
 *
 * Usage: node test/inject-sessions-v2.mjs
 */
import { writeFileSync, readdirSync, existsSync, mkdirSync } from 'fs'
import { randomBytes } from 'crypto'
import { DatabaseSync } from 'node:sqlite'
import path from 'path'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.join(__dirname, '..')

const KV_DIR = path.join(ROOT, '.wrangler/state/v3/kv/miniflare-KVNamespaceObject')
const SESSIONS_SQLITE = path.join(KV_DIR, '25c9a27bebf340a7b90f2db0b8ec4528d586862200b473b5b2cf949e42fa3d82.sqlite')
const SESSION_BLOB_DIR = path.join(ROOT, '.wrangler/state/v3/kv/9671654905fb481da864c511cdfd820b/blobs')

// Generate a blob ID (40 bytes hex = 80 chars: 32 random + 8 timestamp)
function generateBlobId() {
  const random = randomBytes(32)
  const ts = Buffer.alloc(8)
  const now = BigInt(Date.now())
  ts.writeBigInt64BE(now)
  return Buffer.concat([random, ts]).toString('hex')
}

// Ensure blob dir exists
if (!existsSync(SESSION_BLOB_DIR)) {
  mkdirSync(SESSION_BLOB_DIR, { recursive: true })
}

// Session data
const sessions = [
  {
    key: 'session:13cef3f4a27481cd40f5fe869b98fc85bb041665d51f648e2d7a4013f7bbdc21',
    data: JSON.stringify({
      userId: 'user_111111',
      login: 'testuser',
      avatarUrl: 'https://avatars.githubusercontent.com/u/111111',
      accessToken: 'ghs_fake_token_for_testing',
    }),
  },
  {
    key: 'session:117fd5a13938eaf5d9c82b866c8b9512a36cab3c2cb9e24b7224f759b60c8b85',
    data: JSON.stringify({
      userId: 'user_222222',
      login: 'otheruser',
      avatarUrl: 'https://avatars.githubusercontent.com/u/222222',
      accessToken: 'ghs_fake_token_for_testing',
    }),
  },
]

const db = new DatabaseSync(SESSIONS_SQLITE)
const expiration = Math.floor(Date.now() / 1000) + 604800 // 7 days TTL

for (const session of sessions) {
  const blobId = generateBlobId()
  
  // Write blob
  writeFileSync(path.join(SESSION_BLOB_DIR, blobId), session.data)
  
  // Insert into SQLite (replace if key already exists)
  db.prepare(
    'INSERT OR REPLACE INTO _mf_entries (key, blob_id, expiration, metadata) VALUES (?, ?, ?, ?)'
  ).run(session.key, blobId, expiration, null)
  
  console.log(`Injected: ${session.key} → blob: ${blobId}`)
}

// Also show existing sessions
const all = db.prepare('SELECT key, expiration FROM _mf_entries').all()
console.log('\nAll SESSIONS entries:', all)

db.close()
console.log('\nDone! Sessions injected successfully.')
