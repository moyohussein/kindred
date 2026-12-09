/**
 * End-to-end test for the contribution workspace (spec 6.6).
 * Real worker + real D1. Only GitHub-backed endpoints are stubbed, so the
 * checklist, notes, status and PR validation all hit the real API.
 *
 * Usage: BASE_URL=http://localhost:8787 COOKIE=<sid>.<sig> node test/workspace-e2e.mjs
 */
import { execSync } from 'node:child_process'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const globalRoot = execSync('npm root -g').toString().trim()
const { chromium } = await import(pathToFileURL(join(globalRoot, 'playwright', 'index.mjs')).href)

const BASE = process.env.BASE_URL ?? 'http://localhost:8787'
const COOKIE = process.env.COOKIE
if (!COOKIE) throw new Error('COOKIE env var (sid.sig) is required')

let failures = 0
const check = (name, ok, detail = '') => {
  if (!ok) failures++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`)
}

const PROFILE = {
  login: 'testuser',
  avatarUrl: 'https://avatars.githubusercontent.com/u/111111',
  languages: [{ name: 'TypeScript', weight: 10 }],
}
const ISSUE_ID = '9101'
const issue = {
  id: ISSUE_ID, githubId: 9101, title: 'Clarify route handler caching examples',
  url: 'https://github.com/acme/repo/issues/9101', repoFullName: 'acme/repo', repoStars: 1200,
  language: 'TypeScript', labels: ['good first issue'], bodyExcerpt: 'Improve the caching guide.',
  commentCount: 4, assigned: false,
  createdAt: new Date(Date.now() - 30 * 86400000).toISOString(),
  updatedAt: new Date(Date.now() - 2 * 86400000).toISOString(),
  badges: ['fresh'], score: 88,
}

const browser = await chromium.launch()
const ctx = await browser.newContext({
  viewport: { width: 1440, height: 1000 },
  reducedMotion: 'reduce',
  permissions: ['clipboard-read', 'clipboard-write'],
})
await ctx.addCookies([{ name: '__Host-session', value: COOKIE, domain: 'localhost', path: '/', secure: true, httpOnly: true, sameSite: 'Lax' }])

// GitHub-dependent endpoints only.
await ctx.route('**/api/profile', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(PROFILE) }))
await ctx.route('**/api/issues*', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ issues: [issue], nextPage: null }) }))
await ctx.route('**/api/matches/*/blurb', (r) => r.fulfill({
  status: 200, contentType: 'application/json',
  body: JSON.stringify({ blurb: 'A plan.', steps: ['Read the caching guide', 'Draft the example', 'Open a PR'] }),
}))

const headers = { Cookie: `__Host-session=${COOKIE}`, 'Content-Type': 'application/json' }

// Idempotent run: clear this account's tracker and saved list.
for (const item of (await (await ctx.request.get(`${BASE}/api/contributions`, { headers })).json()).contributions) {
  await ctx.request.delete(`${BASE}/api/contributions/${item.issue.id}`, { headers })
}
for (const item of (await (await ctx.request.get(`${BASE}/api/matches`, { headers })).json()).matches) {
  await ctx.request.delete(`${BASE}/api/matches/${item.issue.id}`, { headers })
}

const page = await ctx.newPage()
const errors = []
const resourceErrors = []
page.on('pageerror', (e) => errors.push(String(e)))
page.on('console', (m) => {
  if (m.type() !== 'error') return
  // Deliberate 400/404 responses log a resource error; that is not a crash.
  if (/Failed to load resource/.test(m.text())) resourceErrors.push(m.text())
  else errors.push(m.text())
})

// Save the issue (creates match + blurb with three steps)
await page.goto(`${BASE}/swipe`, { waitUntil: 'networkidle' })
await page.waitForSelector('.card-stack')
await page.getByRole('button', { name: /save this issue/i }).click()
await page.waitForTimeout(900)

// Stage a stored AI plan on the saved match. The blurb endpoint is stubbed in
// this test, so the plan that the real AI route would persist is written here;
// what is under test is that a stored plan becomes the starting checklist.
execSync(
  `npx wrangler d1 execute kindred --local --command ${JSON.stringify(
    `UPDATE matches SET steps_json='["Read the caching guide","Draft the example","Open a PR"]', blurb='A plan.' WHERE user_id='user_ws_910' AND issue_id='${ISSUE_ID}'`,
  )}`,
  { cwd: process.cwd(), stdio: 'ignore' },
)

// ---------- Start exploring navigates straight into the workspace ----------
await page.goto(`${BASE}/matches`, { waitUntil: 'networkidle' })
await page.waitForSelector('.match-card', { timeout: 10000 })
await page.waitForTimeout(600)
await page.getByRole('button', { name: /start exploring/i }).first().click()
await page.waitForURL(`**/contributions/${ISSUE_ID}`, { timeout: 10000 })
check('Start exploring opens the workspace directly', page.url().endsWith(`/contributions/${ISSUE_ID}`))

await page.waitForSelector('.workspace-card', { timeout: 10000 })
check('Workspace: issue title shown',
  (await page.locator('.workspace-intro h1').innerText()) === issue.title)
check('Workspace: repo shown as the overline',
  (await page.locator('.workspace-intro .overline').evaluate((el) => el.textContent.trim())) === 'acme/repo')
check('Workspace: GitHub issue link present in the header',
  (await page.locator('.workspace-meta-link').getAttribute('href')) === issue.url)
check('Workspace: header shows the status pill',
  (await page.locator('.workspace-status-pill').innerText()).trim().toLowerCase() === 'exploring',
  await page.locator('.workspace-status-pill').innerText())
check('Workspace: header shows checklist progress and last update',
  /0 of 3 steps done/.test(await page.locator('.workspace-meta').innerText()) &&
  /Updated/.test(await page.locator('.workspace-meta').innerText()),
  await page.locator('.workspace-meta').innerText())

// ---------- Checklist is seeded from the AI plan ----------
const stepCount = await page.locator('.workspace-step').count()
check('Workspace: checklist seeded from the saved plan', stepCount === 3, `${stepCount} steps`)
check('Workspace: progress starts at 0 of 3',
  (await page.locator('.workspace-card-head .workspace-progress-text').innerText()).replace(/\s+/g, ' ').trim() === '0 of 3 complete',
  await page.locator('.workspace-card-head .workspace-progress-text').innerText())

await page.locator('[data-slot="checkbox"]').first().click()
await page.waitForTimeout(600)
check('Workspace: ticking a step updates progress',
  (await page.locator('.workspace-card-head .workspace-progress-text').innerText()).replace(/\s+/g, ' ').trim() === '1 of 3 complete')
check('Workspace: progress bar fills to 33%',
  (await page.locator('.workspace-progress').getAttribute('aria-valuenow')) === '33')

await page.reload({ waitUntil: 'networkidle' })
await page.waitForSelector('.workspace-step')
check('Workspace: ticked step persists across refresh',
  (await page.locator('.workspace-step.is-done').count()) === 1)

// ---------- Add and remove a step ----------
await page.locator('#new-step').fill('Ask a maintainer about scope')
await page.getByRole('button', { name: /^add$/i }).click()
await page.waitForTimeout(700)
check('Workspace: adding a step appends it', (await page.locator('.workspace-step').count()) === 4)

await page.getByRole('button', { name: /remove step: ask a maintainer about scope/i }).click()
await page.waitForTimeout(700)
check('Workspace: removing a step deletes it', (await page.locator('.workspace-step').count()) === 3)

// ---------- Notes autosave ----------
await page.getByRole('textbox', { name: /private notes/i }).fill('Looked at the caching guide; examples live in route-handlers.mdx')
await page.waitForTimeout(1400)
check('Workspace: notes autosave reports Saved',
  (await page.locator('.workspace-save-state').innerText()).trim().toLowerCase() === 'saved',
  await page.locator('.workspace-save-state').innerText())
await page.reload({ waitUntil: 'networkidle' })
await page.waitForSelector('[data-slot="textarea"]')
check('Workspace: notes persist across refresh',
  (await page.getByRole('textbox', { name: /private notes/i }).inputValue()).includes('route-handlers.mdx'))

// ---------- Copy plan lives in the workspace ----------
const copyPlan = page.getByRole('button', { name: /copy plan/i })
check('Workspace: Copy plan button present', (await copyPlan.count()) === 1)
await copyPlan.click()
let copyLabel = 'Copy plan'
for (let i = 0; i < 30; i++) {
  copyLabel = await page.locator('.copy-plan').first().innerText()
  if (/copied/i.test(copyLabel)) break
  await page.waitForTimeout(100)
}
check('Workspace: Copy plan shows "Copied"', /copied/i.test(copyLabel), copyLabel)
const clip = await page.evaluate(() => navigator.clipboard.readText())
check('Workspace: clipboard holds the plan and its steps',
  clip.includes('Read the caching guide') && clip.includes('1.'), clip.slice(0, 80))

// ---------- Status change ----------
await page.getByRole('combobox', { name: /contribution status/i }).click()
await page.getByRole('option', { name: 'In progress' }).click()
await page.waitForTimeout(700)
await page.reload({ waitUntil: 'networkidle' })
await page.waitForSelector('[data-slot="select-trigger"]')
check('Workspace: status persists across refresh',
  (await page.getByRole('combobox', { name: /contribution status/i }).innerText()).trim() === 'In progress',
  await page.getByRole('combobox', { name: /contribution status/i }).innerText())

// ---------- PR validation: wrong repository is rejected ----------
await page.getByRole('textbox', { name: /pull request url/i }).fill('https://github.com/other/repo/pull/7')
await page.getByRole('button', { name: /save pr link/i }).click()
await page.waitForTimeout(800)
check('Workspace: PR from a different repository is rejected',
  (await page.locator('.workspace-error').count()) >= 1,
  await page.locator('.workspace-error').first().innerText().catch(() => 'none'))

// ---------- Valid PR URL is stored and linked ----------
await page.getByRole('textbox', { name: /pull request url/i }).fill('https://github.com/acme/repo/pull/42')
await page.getByRole('button', { name: /save pr link/i }).click()
await page.waitForTimeout(900)
check('Workspace: valid PR URL saved',
  (await page.locator('a.contribution-pr-link').first().getAttribute('href')) === 'https://github.com/acme/repo/pull/42')

// ---------- Activity history records the changes ----------
const eventTypes = await page.locator('.workspace-event-type').allInnerTexts()
check('Workspace: activity history lists changes', eventTypes.length >= 3, eventTypes.join(','))
check('Workspace: PR link event recorded',
  eventTypes.some((t) => /pull request/i.test(t)), eventTypes.join(','))

// ---------- API contract ----------
const detailRes = await ctx.request.get(`${BASE}/api/contributions/${ISSUE_ID}`, { headers })
const detail = await detailRes.json()
check('API: workspace payload has contribution, steps and events',
  detail.contribution !== undefined && Array.isArray(detail.steps) && Array.isArray(detail.events))
check('API: steps are ordered by position',
  detail.steps.every((step, i) => i === 0 || step.position >= detail.steps[i - 1].position))

const missing = await ctx.request.get(`${BASE}/api/contributions/does-not-exist`, { headers })
check('API: unknown contribution returns 404', missing.status() === 404, `status ${missing.status()}`)

const noStep = await ctx.request.post(`${BASE}/api/contributions/${ISSUE_ID}/steps`, {
  headers, data: { title: '   ' },
})
check('API: blank step title rejected with 400', noStep.status() === 400, `status ${noStep.status()}`)

// ---------- The list links into the workspace ----------
await page.goto(`${BASE}/contributions`, { waitUntil: 'networkidle' })
await page.waitForSelector('.tracker-row')
await page.getByRole('link', { name: /^open$/i }).first().click()
await page.waitForURL(`**/contributions/${ISSUE_ID}`)
check('Contributions tracker: Open navigates to the workspace', page.url().endsWith(ISSUE_ID))

// ---------- Not found state ----------
await page.goto(`${BASE}/contributions/nope-123`, { waitUntil: 'networkidle' })
check('Workspace: unknown id shows a not-found state',
  (await page.locator('.empty-state').count()) === 1)
check('Workspace: not-found offers a way back',
  (await page.getByRole('link', { name: /back to my contributions/i }).count()) === 1)

check('No uncaught page errors', errors.length === 0, errors.slice(0, 2).join(' | '))
check('Only expected 4xx resource logs (deliberate rejection/not-found)',
  resourceErrors.length <= 2, `${resourceErrors.length} logs`)

await page.goto(`${BASE}/contributions/${ISSUE_ID}`, { waitUntil: 'networkidle' })
await page.waitForSelector('.workspace-card')
await page.screenshot({ path: '/tmp/workspace.png', fullPage: true })
await browser.close()

console.log(`\n${failures === 0 ? 'all checks passed' : failures + ' failed'}`)
process.exit(failures ? 1 : 0)
