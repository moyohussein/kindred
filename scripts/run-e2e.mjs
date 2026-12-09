#!/usr/bin/env node
/**
 * Runs the browser end-to-end suite against a running dev server:
 * seeds a session per script, runs each script with the right cookie, then
 * reports which ones failed.
 *
 * Requires: `npm run dev` in another terminal (http://localhost:8787) and a
 * SESSION_SECRET in .dev.vars.
 *
 * Run: node scripts/run-e2e.mjs
 */
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const BASE = process.env.BASE_URL ?? 'http://localhost:8787'
const SESSIONS = path.join(root, '.e2e-sessions.json')

// Scripts that need a signed-in session, and which seeded user they belong to.
const SUITES = [
  { script: 'test/plan-e2e.mjs', session: 'plan' },
  { script: 'test/workspace-e2e.mjs', session: 'workspace' },
  { script: 'test/contributions-e2e.mjs', session: 'contributions' },
]

// Scripts that mock the API, so they only need the app to be served.
const ANONYMOUS = ['test/button-audit.mjs', 'test/ui-sdk-audit.mjs', 'test/deck-geometry.mjs']

try {
  execFileSync('node', ['scripts/seed-sessions.mjs'], { cwd: root, stdio: 'inherit' })
} catch {
  console.error('\nCould not seed sessions — is SESSION_SECRET set in .dev.vars?')
  process.exit(1)
}

const sessions = JSON.parse(fs.readFileSync(SESSIONS, 'utf8'))
const failures = []

function run(script, env) {
  process.stdout.write(`\n── ${script}\n`)
  try {
    execFileSync('node', [script], {
      cwd: root,
      stdio: 'inherit',
      env: { ...process.env, BASE_URL: BASE, ...env },
    })
  } catch {
    failures.push(script)
  }
}

for (const script of ANONYMOUS) run(script, {})
for (const suite of SUITES) run(suite.script, { COOKIE: sessions[suite.session]?.cookie ?? '' })

console.log('')
if (failures.length === 0) {
  console.log(`all suites passed (${ANONYMOUS.length + SUITES.length})`)
} else {
  console.log(`${failures.length} suite(s) failed:`)
  for (const script of failures) console.log(` - ${script}`)
  process.exitCode = 1
}
