/**
 * Injects test sessions directly into miniflare's local KV SQLite + blob store.
 *
 * Usage: node test/inject-sessions.mjs
 */
import { readFileSync, writeFileSync, readdirSync, existsSync, mkdirSync } from 'fs'
import { createHash, randomBytes } from 'crypto'
import path from 'path'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.join(__dirname, '..')

// Find the KV SQLite files
const KV_DIR = path.join(ROOT, '.wrangler/state/v3/kv/miniflare-KVNamespaceObject')
const sqliteFiles = readdirSync(KV_DIR).filter(f => f.endsWith('.sqlite'))
console.log('KV SQLite files:', sqliteFiles)

// The SESSIONS namespace ID from wrangler.jsonc
const SESSIONS_NS_ID = '9671654905fb481da864c511cdfd820b'

// Find which SQLite file contains session data
// We'll check both and pick the one with _mf_entries having session: keys
// Or we can look at the blob directory for the session namespace

const SESSION_BLOB_DIR = path.join(ROOT, `.wrangler/state/v3/kv/${SESSIONS_NS_ID}/blobs`)
console.log('Session blob dir:', SESSION_BLOB_DIR)
if (existsSync(SESSION_BLOB_DIR)) {
  console.log('Existing blobs:', readdirSync(SESSION_BLOB_DIR))
} else {
  mkdirSync(SESSION_BLOB_DIR, { recursive: true })
  console.log('Created blob dir')
}

// Generate a blob ID (40 bytes hex = 80 chars: 32 random + 8 timestamp)
function generateBlobId() {
  const random = randomBytes(32)
  const ts = Buffer.alloc(8)
  const now = BigInt(Math.floor(Date.now()))
  ts.writeBigInt64BE(now)
  return Buffer.concat([random, ts]).toString('hex')
}

// Session data for user A
const SESSION_A_ID = '13cef3f4a27481cd40f5fe869b98fc85bb041665d51f648e2d7a4013f7bbdc21'
const SESSION_A_DATA = JSON.stringify({
  userId: 'user_111111',
  login: 'testuser',
  avatarUrl: 'https://avatars.githubusercontent.com/u/111111',
  accessToken: 'ghs_fake_token_for_testing',
})

// Session data for user B
const SESSION_B_ID = '117fd5a13938eaf5d9c82b866c8b9512a36cab3c2cb9e24b7224f759b60c8b85'
const SESSION_B_DATA = JSON.stringify({
  userId: 'user_222222',
  login: 'otheruser',
  avatarUrl: 'https://avatars.githubusercontent.com/u/222222',
  accessToken: 'ghs_fake_token_for_testing',
})

// Write blobs
const blobIdA = generateBlobId()
const blobIdB = generateBlobId()

writeFileSync(path.join(SESSION_BLOB_DIR, blobIdA), SESSION_A_DATA)
writeFileSync(path.join(SESSION_BLOB_DIR, blobIdB), SESSION_B_DATA)
console.log('Wrote blob A:', blobIdA)
console.log('Wrote blob B:', blobIdB)

// Now we need to insert into the SQLite _mf_entries table
// The SQLite is in miniflare-KVNamespaceObject/<hash>.sqlite
// We need to figure out which hash corresponds to SESSIONS namespace

// Output instructions for manual step
console.log('\n--- INSERT THESE INTO THE CORRECT SQLITE ---')
const expiration = Math.floor(Date.now() / 1000) + 604800 // 7 days
console.log(`Key A: session:${SESSION_A_ID}`)
console.log(`Key B: session:${SESSION_B_ID}`)
console.log(`Expiration: ${expiration}`)
console.log(`Blob A: ${blobIdA}`)
console.log(`Blob B: ${blobIdB}`)

// Try to use Database module from wrangler's workerd
// Since sqlite3 CLI isn't available, try the node-sqlite builtin (Node 23+)
let Database
try {
  const mod = await import('node:sqlite')
  Database = mod.DatabaseSync
  console.log('\nUsing built-in node:sqlite')
} catch {
  console.log('\nnode:sqlite not available, trying better-sqlite3')
  try {
    const mod = await import('better-sqlite3')
    Database = mod.default
    console.log('Using better-sqlite3')
  } catch {
    console.log('No sqlite module available. Manual insertion needed.')
    process.exit(1)
  }
}

// Try each SQLite file to find the SESSIONS namespace
for (const sqliteFile of sqliteFiles) {
  const sqlitePath = path.join(KV_DIR, sqliteFile)
  try {
    const db = new Database(sqlitePath)
    // Check if it has _mf_entries
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all()
    console.log(`\n${sqliteFile} tables:`, tables.map(t => t.name))
    
    // List existing entries
    const entries = db.prepare('SELECT key, expiration FROM _mf_entries LIMIT 10').all()
    console.log('Existing entries:', entries)
    
    db.close()
  } catch (err) {
    console.log(`Error with ${sqliteFile}:`, err.message)
  }
}
