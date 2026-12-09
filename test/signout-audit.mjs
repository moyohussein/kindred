/**
 * Sign-out audit: exercises the REAL POST /auth/logout route in a browser and
 * verifies the __Host-session cookie is actually removed from the cookie jar.
 *
 * Runs against a server that has no live GitHub token, so /api/profile and
 * /api/issues are mocked; /auth/logout is left untouched and hits the worker.
 *
 * Usage: BASE_URL=http://localhost:8901 COOKIE=<sid>.<sig> node test/signout-audit.mjs
 */
import { execSync } from 'node:child_process'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const globalRoot = execSync('npm root -g').toString().trim()
const { chromium } = await import(pathToFileURL(join(globalRoot, 'playwright', 'index.mjs')).href)

const BASE = process.env.BASE_URL ?? 'http://localhost:8787'
const COOKIE = process.env.COOKIE
if (!COOKIE) throw new Error('COOKIE env var (sid.sig) is required')

const [sid, sig] = COOKIE.split('.')
const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`)
}

const PROFILE = {
  login: 'testuser',
  avatarUrl: 'https://avatars.githubusercontent.com/u/111111',
  languages: [{ name: 'TypeScript', weight: 10 }],
}
const issue = (id) => ({
  id, githubId: 1, title: `Issue ${id}`, url: 'https://github.com/a/b/issues/1',
  repoFullName: 'acme/repo', repoStars: 10, language: 'TypeScript',
  labels: ['good first issue'], bodyExcerpt: 'body', commentCount: 1, assigned: false,
  createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
  badges: ['fresh'], score: 88,
})

const browser = await chromium.launch()
const ctx = await browser.newContext({ reducedMotion: 'reduce' })

await ctx.addCookies([{
  name: '__Host-session',
  value: COOKIE,
  domain: 'localhost',
  path: '/',
  secure: true,
  httpOnly: true,
  sameSite: 'Lax',
}])

const cookiesBefore = await ctx.cookies()
check('session cookie present before sign out',
  cookiesBefore.some((c) => c.name === '__Host-session'))

// Only the GitHub-backed endpoints are mocked; /auth/logout is real.
// /api/profile answers 401 once the session cookie is gone, exactly as the
// worker does, so the reload after sign out resolves to the signed-out view.
await ctx.route('**/api/profile', async (r) => {
  const jar = await ctx.cookies()
  const authed = jar.some((c) => c.name === '__Host-session' && c.value !== '')
  if (!authed) {
    return r.fulfill({ status: 401, contentType: 'application/json', body: '{"error":"unauthorized"}' })
  }
  return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(PROFILE) })
})
await ctx.route('**/api/issues*', (r) =>
  r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ issues: [issue('1'), issue('2')], nextPage: null }) }))
await ctx.route('**/api/matches', (r) =>
  r.fulfill({ status: 200, contentType: 'application/json', body: '{"matches":[]}' }))

const page = await ctx.newPage()
const logoutResponses = []
page.on('response', (res) => {
  if (new URL(res.url()).pathname === '/auth/logout') logoutResponses.push(res.status())
})

await page.goto(`${BASE}/swipe`, { waitUntil: 'networkidle' })
await page.waitForSelector('.card-stack', { timeout: 15000 })

const signOut = page.getByRole('button', { name: /sign out/i })
check('Sign out button rendered', (await signOut.count()) === 1)
check('no sign-out error shown before clicking',
  (await page.locator('.sign-out-error').count()) === 0)

await signOut.click()
await page.waitForTimeout(2500)

check('POST /auth/logout returned 2xx', logoutResponses.includes(200), `statuses: ${logoutResponses.join(',')}`)
check('no "Could not sign out" error appeared',
  (await page.locator('.sign-out-error').count()) === 0)

const cookiesAfter = await ctx.cookies()
const stillThere = cookiesAfter.filter((c) => c.name === '__Host-session')
check('__Host-session cookie removed from the jar', stillThere.length === 0,
  stillThere.length ? `still present (expires=${stillThere[0].expires})` : '')

// Landing page is the signed-out view: no sidebar, GitHub CTA visible.
check('landed on the marketing landing page',
  (await page.locator('.landing-shell').count()) === 1)
check('GitHub CTA visible after sign out',
  (await page.getByRole('link', { name: /continue with github/i }).count()) === 1)
check('workspace chrome gone',
  (await page.locator('.sidebar').count()) === 0)

// The session must also be gone server-side: replaying the original cookie
// must no longer authenticate.
const replay = await ctx.request.get(`${BASE}/api/matches`, {
  headers: { Cookie: `__Host-session=${COOKIE}` },
})
check('replayed old cookie is rejected by the worker (401)', replay.status() === 401, `status ${replay.status()}`)

await browser.close()

const failed = results.filter((r) => !r.ok).length
console.log(`\n${results.length - failed}/${results.length} checks passed`)
process.exit(failed ? 1 : 0)
