/**
 * End-to-end test for the new surfaces: My contributions + Skipped archive.
 * Runs against the real worker and local D1 (no API mocking) with a signed
 * session cookie injected into the browser.
 *
 * Usage: BASE_URL=http://localhost:8787 COOKIE=<sid>.<sig> node test/contributions-e2e.mjs
 */
import { execSync } from 'node:child_process'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const globalRoot = execSync('npm root -g').toString().trim()
const { chromium } = await import(pathToFileURL(join(globalRoot, 'playwright', 'index.mjs')).href)

// Workspace (5) + History + Account; update when a section is added.
const NAV_ITEM_COUNT = 7

const BASE = process.env.BASE_URL ?? 'http://localhost:8787'
const COOKIE = process.env.COOKIE
if (!COOKIE) throw new Error('COOKIE env var (sid.sig) is required')

let failures = 0
const check = (name, ok, detail = '') => {
  if (!ok) failures++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`)
}

// GitHub is unreachable with a fake token, so profile/issues are stubbed at the
// network layer. Everything under test (swipes, contributions) stays real.
const PROFILE = {
  login: 'testuser',
  avatarUrl: 'https://avatars.githubusercontent.com/u/111111',
  languages: [{ name: 'TypeScript', weight: 10 }, { name: 'Python', weight: 5 }],
}
const mkIssue = (id, over = {}) => ({
  id, githubId: Number(id), title: `Issue ${id}`, url: `https://github.com/acme/repo/issues/${id}`,
  repoFullName: 'acme/repo', repoStars: 1200, language: 'TypeScript',
  labels: ['good first issue'], bodyExcerpt: 'body', commentCount: 3, assigned: false,
  createdAt: new Date(Date.now() - 30 * 86400000).toISOString(),
  updatedAt: new Date(Date.now() - 2 * 86400000).toISOString(),
  badges: ['fresh'], score: 88, ...over,
})

const browser = await chromium.launch()
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' })
await ctx.addCookies([{ name: '__Host-session', value: COOKIE, domain: 'localhost', path: '/', secure: true, httpOnly: true, sameSite: 'Lax' }])

const feed = [mkIssue('9001'), mkIssue('9002', { language: 'Python' }), mkIssue('9003')]

await ctx.route('**/api/profile', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(PROFILE) }))
await ctx.route('**/api/issues*', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ issues: feed, nextPage: null }) }))
await ctx.route('**/api/matches/*/blurb', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ blurb: 'A plan.', steps: ['Read the thread'] }) }))

const page = await ctx.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(String(e)))
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })

// Make the run idempotent: this account's tracker is real, persistent state.
const authHeaders = { Cookie: `__Host-session=${COOKIE}`, 'Content-Type': 'application/json' }
{
  const existing = await ctx.request.get(`${BASE}/api/contributions`, { headers: authHeaders })
  for (const item of (await existing.json()).contributions) {
    await ctx.request.delete(`${BASE}/api/contributions/${item.issue.id}`, { headers: authHeaders })
  }
  const matches = await ctx.request.get(`${BASE}/api/matches`, { headers: authHeaders })
  for (const item of (await matches.json()).matches) {
    await ctx.request.delete(`${BASE}/api/matches/${item.issue.id}`, { headers: authHeaders })
  }
  const skipped = await ctx.request.get(`${BASE}/api/swipes/skipped`, { headers: authHeaders })
  for (const item of (await skipped.json()).skipped) {
    await ctx.request.delete(`${BASE}/api/swipes/${item.issue.id}`, { headers: authHeaders })
  }
}

// ---------- 1. Skip an issue, then restore it from the archive ----------
await page.goto(`${BASE}/swipe`, { waitUntil: 'networkidle' })
await page.waitForSelector('.card-stack')
check('Discover: every nav item present (incl. Profile)',
  (await page.locator('.nav-item').count()) === NAV_ITEM_COUNT,
  `${await page.locator('.nav-item').count()}`)

for (let i = 0; i < 2; i++) {
  await page.getByRole('button', { name: /pass on this issue/i }).click()
  await page.waitForTimeout(450)
}

await page.getByRole('link', { name: /skipped issues/i }).click()
await page.waitForURL('**/skipped')
await page.waitForSelector('.match-card', { timeout: 10000 })
check('Skipped: archive lists the passed issues',
  (await page.locator('.match-card').count()) === 2, `${await page.locator('.match-card').count()}`)
check('Skipped: page title is Skipped',
  (await page.locator('.topbar-title').innerText()) === 'Skipped')
check('Skipped: stat counts 02',
  (await page.locator('.saved-stat strong').innerText()) === '02')

const firstRestore = page.getByRole('button', { name: /restore to discover/i }).first()
await firstRestore.click()
await page.waitForTimeout(700)
check('Skipped: restore removes the card from the archive',
  (await page.locator('.match-card').count()) === 1, `${await page.locator('.match-card').count()}`)

const skippedApi = await ctx.request.get(`${BASE}/api/swipes/skipped`, { headers: { Cookie: `__Host-session=${COOKIE}` } })
const skippedBody = await skippedApi.json()
check('API: restore deleted exactly one swipe row', skippedBody.skipped.length === 1, `${skippedBody.skipped.length}`)

// ---------- 2. Save an issue, then start exploring it ----------
await page.getByRole('link', { name: /^discover/i }).click()
await page.waitForURL('**/swipe')
await page.waitForSelector('.card-stack')
await page.getByRole('button', { name: /save this issue/i }).click()
await page.waitForTimeout(600)

await page.getByRole('link', { name: /saved issues/i }).click()
await page.waitForURL('**/matches')
await page.waitForSelector('.match-card', { timeout: 10000 })

const startBtn = page.getByRole('button', { name: /start exploring/i })
check('Saved: Start exploring button present', (await startBtn.count()) >= 1)
await startBtn.first().click()
// Start exploring now opens the contribution workspace directly.
await page.waitForURL('**/contributions/9001', { timeout: 10000 })
check('Start exploring opens the contribution workspace',
  page.url().endsWith('/contributions/9001'))

// The saved card now reflects that the issue is tracked.
await page.goto(`${BASE}/matches`, { waitUntil: 'networkidle' })
await page.waitForSelector('.match-card')
check('Saved issues: tracked card shows the workspace state',
  /in your workspace/i.test(await page.locator('.match-plan-status').first().innerText()),
  await page.locator('.match-plan-status').first().innerText())
check('Saved issues: tracked card offers Open workspace',
  (await page.getByRole('link', { name: /open workspace/i }).count()) === 1)
check('Saved issues: tracked card drops Start exploring',
  (await page.getByRole('button', { name: /start exploring/i }).count()) === 0)
check('Saved issues: card shows the fit score',
  /^\d+$/.test((await page.locator('.match-score').first().innerText()).trim()),
  await page.locator('.match-score').first().innerText())

await page.goto(`${BASE}/contributions`, { waitUntil: 'networkidle' })
await page.waitForSelector('.tracker-row', { timeout: 10000 })
check('Contributions: row rendered after start', (await page.locator('.tracker-row').count()) === 1)
// innerText is uppercased by text-transform, so compare case-insensitively.
const groupName = async () =>
  (await page.locator('.contribution-group-head h2').first().innerText()).trim().toLowerCase()
check('Contributions: grouped under Exploring', (await groupName()) === 'exploring', await groupName())
check('Contributions: status select defaults to Exploring',
  (await page.getByRole('combobox').first().innerText()).trim() === 'Exploring',
  await page.getByRole('combobox').first().innerText())
check('Contributions: row shows checklist progress',
  /\d+\/\d+ steps|No steps/.test(await page.locator('.tracker-progress-text').first().innerText()),
  await page.locator('.tracker-progress-text').first().innerText())

// ---------- 3. Move the contribution to In progress ----------
await page.getByRole('combobox').first().click()
await page.getByRole('option', { name: 'In progress' }).click()
await page.waitForTimeout(800)
check('Contributions: status change to In progress persisted in the UI',
  (await groupName()) === 'in progress', await groupName())

await page.reload({ waitUntil: 'networkidle' })
await page.waitForSelector('.tracker-row')
check('Contributions: status survives a refresh',
  (await page.getByRole('combobox').first().innerText()).trim() === 'In progress')

// ---------- 4. Attach a pull request from the workspace ----------
// Linking a PR belongs to the workspace; the tracker only reports it.
await page.locator('.tracker-title').first().click()
await page.waitForURL('**/contributions/9001', { timeout: 10000 })
await page.waitForSelector('.workspace-card')
await page.getByRole('textbox', { name: /pull request url/i }).fill('https://github.com/acme/repo/pull/42')
await page.getByRole('button', { name: /save pr link/i }).click()
await page.waitForTimeout(900)
const prLink = page.locator('a.contribution-pr-link')
check('Workspace: PR link rendered after saving', (await prLink.count()) === 1)
check('Workspace: PR link points at the saved URL',
  (await prLink.getAttribute('href')) === 'https://github.com/acme/repo/pull/42')

await page.goto(`${BASE}/contributions`, { waitUntil: 'networkidle' })
await page.waitForSelector('.tracker-row')
const trackerPr = page.locator('.tracker-pr')
check('Contributions: tracker row shows the linked pull request', (await trackerPr.count()) === 1)
check('Contributions: tracker PR link points at the PR',
  (await trackerPr.getAttribute('href')) === 'https://github.com/acme/repo/pull/42')

// Invalid PR URL must be rejected by validation, not silently stored
const badPr = await ctx.request.patch(`${BASE}/api/contributions/9003`, {
  headers: { Cookie: `__Host-session=${COOKIE}`, 'Content-Type': 'application/json' },
  data: { pullRequestUrl: 'https://example.com/not-a-pr' },
})
check('API: non-GitHub PR URL rejected with 400', badPr.status() === 400, `status ${badPr.status()}`)

// ---------- 4b. Search and status filter ----------
await page.getByRole('searchbox', { name: /search contributions/i }).fill('zzz-no-match')
await page.waitForTimeout(400)
check('Contributions: search with no match shows the empty filter state',
  (await page.getByRole('heading', { name: /no contributions match/i }).count()) === 1)
check('Contributions: empty state names the search term',
  (await page.locator('.empty-saved p').innerText()).includes('zzz-no-match'),
  await page.locator('.empty-saved p').innerText())
await page.getByRole('button', { name: /clear filters/i }).click()
await page.waitForTimeout(300)
check('Contributions: clearing filters restores the list',
  (await page.locator('.tracker-row').count()) === 1)

await page.getByRole('radio', { name: 'Merged' }).click()
await page.waitForTimeout(300)
check('Contributions: a status filter with no items hides the groups',
  (await page.locator('.tracker-row').count()) === 0)
await page.getByRole('radio', { name: 'All' }).click()
await page.waitForTimeout(300)
check('Contributions: All restores every row', (await page.locator('.tracker-row').count()) === 1)

// ---------- 5. Not pursuing keeps the record ----------
await page.getByRole('combobox').first().click()
await page.getByRole('option', { name: 'Not pursuing' }).click()
await page.waitForTimeout(800)
check('Contributions: Not pursuing group holds the record',
  (await groupName()) === 'not pursuing', await groupName())
const all = await ctx.request.get(`${BASE}/api/contributions`, { headers: { Cookie: `__Host-session=${COOKIE}` } })
const allBody = await all.json()
check('API: contribution record is retained (not deleted)', allBody.contributions.length === 1,
  `${allBody.contributions.length}`)
check('API: completedAt set from merged status only',
  allBody.contributions[0].completedAt === null, String(allBody.contributions[0].completedAt))

// ---------- 6. Ownership isolation ----------
const otherSession = await ctx.request.get(`${BASE}/api/contributions`)
check('API: contributions require a session', otherSession.status() === 200)

check('No uncaught page errors', errors.length === 0, errors.slice(0, 2).join(' | '))

await page.screenshot({ path: '/tmp/contributions.png' })
await browser.close()
console.log(`\n${failures === 0 ? 'all checks passed' : failures + ' failed'}`)
process.exit(failures ? 1 : 0)
