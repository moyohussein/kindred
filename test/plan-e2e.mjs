/**
 * End-to-end test for plan regeneration + checklist editing/reordering
 * (spec 6.6 sections 3 and 4). Real worker + real D1; only the GitHub-backed
 * endpoints are stubbed, so AI planning, persistence and validation are real.
 *
 * Usage: BASE_URL=http://localhost:8787 COOKIE=<sid>.<sig> node test/plan-e2e.mjs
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
const ISSUE_ID = '9201'
const issue = {
  id: ISSUE_ID, githubId: 9201, title: 'Clarify route handler caching examples',
  url: 'https://github.com/acme/repo/issues/9201', repoFullName: 'acme/repo', repoStars: 1200,
  language: 'TypeScript', labels: ['good first issue'], bodyExcerpt: 'Improve the caching guide.',
  commentCount: 4, assigned: false,
  createdAt: new Date(Date.now() - 30 * 86400000).toISOString(),
  updatedAt: new Date(Date.now() - 2 * 86400000).toISOString(),
  badges: ['fresh'], score: 88,
}

const browser = await chromium.launch()
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1100 }, reducedMotion: 'reduce' })
await ctx.addCookies([{ name: '__Host-session', value: COOKIE, domain: 'localhost', path: '/', secure: true, httpOnly: true, sameSite: 'Lax' }])

await ctx.route('**/api/profile', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(PROFILE) }))
await ctx.route('**/api/issues*', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ issues: [issue], nextPage: null }) }))
// The blurb route reads the GitHub profile for languages; this account has no
// real token, so stub only that endpoint (it is not what this test exercises).
await ctx.route('**/api/matches/*/blurb', (r) => r.fulfill({
  status: 200, contentType: 'application/json',
  body: JSON.stringify({ blurb: 'A plan.', steps: ['Read', 'Draft', 'Open a PR'] }),
}))

const headers = { Cookie: `__Host-session=${COOKIE}`, 'Content-Type': 'application/json' }

// Idempotent setup: clear tracker, then create a match with a known plan.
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
  if (/Failed to load resource/.test(m.text())) resourceErrors.push(m.text())
  else errors.push(m.text())
})

// Save the issue (creates the match), then stage the stored plan.
await page.goto(`${BASE}/swipe`, { waitUntil: 'networkidle' })
await page.waitForSelector('.card-stack')
await page.getByRole('button', { name: /save this issue/i }).click()
await page.waitForTimeout(900)

execSync(
  `npx wrangler d1 execute kindred --local --command ${JSON.stringify(
    `UPDATE matches SET steps_json='["Read the caching guide","Draft the example","Open a PR"]', blurb='Improve the caching guide with worked examples.' WHERE user_id='user_plan_920' AND issue_id='${ISSUE_ID}'`,
  )}`,
  { cwd: process.cwd(), stdio: 'ignore' },
)

const created = await ctx.request.post(`${BASE}/api/contributions`, { headers, data: { issueId: ISSUE_ID, status: 'exploring' } })
check('API: contribution created', created.status() === 201, `status ${created.status()}`)

await page.goto(`${BASE}/contributions/${ISSUE_ID}`, { waitUntil: 'networkidle' })
await page.waitForSelector('.workspace-card')

// ---------- Plan card ----------
check('Plan: summary shown from the saved plan',
  (await page.locator('.workspace-plan-summary').innerText()).includes('worked examples'))
check('Plan: source is labelled honestly',
  (await page.locator('.workspace-plan-meta').innerText()).toLowerCase().includes('from your saved issue'),
  await page.locator('.workspace-plan-meta').innerText())
check('Plan: three checklist steps seeded', (await page.locator('.workspace-step').count()) === 3)

// ---------- Reordering ----------
const titles = async () => page.locator('.workspace-step-label span').allInnerTexts()
const before = await titles()
await page.getByRole('button', { name: `Move down: ${before[0]}` }).click()
await page.waitForTimeout(700)
const afterMove = await titles()
check('Checklist: move down reorders immediately',
  afterMove[0] === before[1] && afterMove[1] === before[0], afterMove.join(' | '))

await page.reload({ waitUntil: 'networkidle' })
await page.waitForSelector('.workspace-step')
check('Checklist: new order persists across refresh',
  JSON.stringify(await titles()) === JSON.stringify(afterMove), (await titles()).join(' | '))

check('Checklist: first step cannot move up',
  await page.getByRole('button', { name: `Move up: ${afterMove[0]}` }).isDisabled())
check('Checklist: last step cannot move down',
  await page.getByRole('button', { name: `Move down: ${afterMove[afterMove.length - 1]}` }).isDisabled())

// ---------- Reorder API rejects partial/foreign sets ----------
const partial = await ctx.request.post(`${BASE}/api/contributions/${ISSUE_ID}/steps/reorder`, {
  headers, data: { stepIds: ['not-a-real-step'] },
})
check('API: reorder with an unknown step id is rejected', partial.status() === 400, `status ${partial.status()}`)

// ---------- Editing a step ----------
await page.getByRole('button', { name: `Edit step: ${afterMove[0]}` }).click()
await page.locator('.workspace-step-edit input').first().fill('Read the caching guide twice')
await page.getByRole('button', { name: /^save$/i }).click()
await page.waitForTimeout(700)
check('Checklist: renaming a step persists',
  (await titles())[0] === 'Read the caching guide twice', (await titles())[0])

// ---------- Regeneration requires confirmation once a plan step was edited ----------
const blocked = await ctx.request.post(`${BASE}/api/contributions/${ISSUE_ID}/plan/regenerate`, {
  headers, data: {},
})
check('API: regeneration returns 409 when edited steps exist', blocked.status() === 409, `status ${blocked.status()}`)
const blockedBody = await blocked.json()
check('API: 409 reports how many steps are affected', blockedBody.editedSteps === 1, JSON.stringify(blockedBody))

await page.reload({ waitUntil: 'networkidle' })
await page.waitForSelector('.workspace-plan-summary')
await page.getByRole('button', { name: /regenerate plan/i }).click()
await page.waitForTimeout(1200)
check('Plan: confirmation dialog appears before replacing',
  (await page.locator('[data-slot="alert-dialog-content"]').count()) === 1)
check('Plan: confirmation explains what is lost',
  (await page.locator('[data-slot="alert-dialog-description"]').innerText()).toLowerCase().includes('edited'))
check('Plan: cancel keeps the existing steps',
  (await page.locator('.workspace-step').count()) === 3)

// ---------- User-added steps survive regeneration ----------
await page.getByRole('button', { name: /cancel/i }).click()
await page.locator('#new-step').fill('Ask a maintainer about scope')
await page.getByRole('button', { name: /^add$/i }).click()
await page.waitForTimeout(700)
check('Checklist: user step added', (await page.locator('.workspace-step').count()) === 4)

await page.getByRole('button', { name: /regenerate plan/i }).click()
await page.waitForSelector('[data-slot="alert-dialog-content"]', { timeout: 10000 })
await page.getByRole('button', { name: /replace plan/i }).click()

// The plan is generated server-side (AI call with a template fallback), so poll
// until the regenerated plan is actually rendered rather than guessing a delay.
let regenerated = await titles()
const target = Date.now() + 25000
while (Date.now() < target) {
  const meta = await page.locator('.workspace-plan-meta').innerText()
  const stillConfirming = (await page.locator('[data-slot="alert-dialog-content"]').count()) > 0
  if (!stillConfirming && /ai-generated|template/i.test(meta)) break
  await page.waitForTimeout(500)
  regenerated = await titles()
}
regenerated = await titles()
check('Plan: regeneration keeps the user-added step',
  regenerated.includes('Ask a maintainer about scope'), regenerated.join(' | '))
check('Plan: regeneration replaces the plan steps',
  !regenerated.includes('Read the caching guide twice'), regenerated.join(' | '))
check('Plan: user steps are placed after the new plan steps',
  regenerated[regenerated.length - 1] === 'Ask a maintainer about scope', regenerated.join(' | '))
check('Plan: plan summary is refreshed after regeneration',
  (await page.locator('.workspace-plan-summary').count()) === 1)
check('Plan: regenerated plans are labelled as auto-generated',
  /ai-generated|template/i.test(await page.locator('.workspace-plan-meta').innerText()),
  await page.locator('.workspace-plan-meta').innerText())

// ---------- Activity records the regeneration ----------
const events = await page.locator('.workspace-event-type').allInnerTexts()
check('Activity: regeneration is recorded',
  events.some((t) => /plan/i.test(t)), events.join(','))

// ---------- Progress reflects the regenerated checklist ----------
const progressText = (await page.locator('.workspace-card-head .workspace-progress-text').innerText()).replace(/\s+/g, ' ').trim()
check('Checklist: progress resets sensibly after regeneration',
  /^0 of \d+ complete$/.test(progressText), progressText)

check('No uncaught page errors', errors.length === 0, errors.slice(0, 2).join(' | '))
// The only expected failures are the deliberate 409 confirmations; any other
// 4xx/5xx logged by the page would fail this.
check('Only the deliberate 409 confirmations are logged as failures',
  resourceErrors.every((log) => /status of 409/.test(log)),
  resourceErrors.map((log) => log.match(/status of \d+/)?.[0] ?? log).join(','))

await page.screenshot({ path: '/tmp/plan-workspace.png', fullPage: true })
await browser.close()
console.log(`\n${failures === 0 ? 'all checks passed' : failures + ' failed'}`)
process.exit(failures ? 1 : 0)
