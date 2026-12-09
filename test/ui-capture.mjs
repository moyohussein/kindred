/** Captures the dashboard sidebar + header in a few states for review. */
import { execSync } from 'node:child_process'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const globalRoot = execSync('npm root -g').toString().trim()
const { chromium } = await import(pathToFileURL(join(globalRoot, 'playwright', 'index.mjs')).href)
const BASE = process.env.BASE_URL ?? 'http://localhost:8787'

const issue = (id) => ({
  id, githubId: 1, title: `Issue ${id}`, url: 'https://github.com/a/b/issues/1',
  repoFullName: 'acme/repo', repoStars: 10, language: 'TypeScript',
  labels: ['good first issue'], bodyExcerpt: 'body', commentCount: 1, assigned: false,
  createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
  badges: ['fresh'], score: 88,
})

const PROFILE = {
  login: 'moyohussein',
  avatarUrl: 'https://avatars.githubusercontent.com/u/111111',
  languages: [{ name: 'TypeScript', weight: 10 }, { name: 'Python', weight: 6 }, { name: 'Go', weight: 3 }],
}

const browser = await chromium.launch()
const shots = []

async function shot(name, { path = "/swipe", width = 1440, height = 900, matches = [], fullPage = false, mobileMenu = false } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, reducedMotion: 'reduce' })
  await ctx.route('**/api/profile', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(PROFILE) }))
  await ctx.route('**/api/issues*', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ issues: [issue('1'), issue('2'), issue('3')], nextPage: null }) }))
  await ctx.route('**/api/matches', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ matches }) }))
  const page = await ctx.newPage()
  await page.goto(`${BASE}${path}`, { waitUntil: 'networkidle' })
  await page.waitForSelector('.sidebar')
  if (mobileMenu) {
    await page.getByRole('button', { name: /open navigation menu/i }).click()
    await page.waitForTimeout(400)
  }
  const file = `/tmp/ui-${name}.png`
  await page.screenshot({ path: file, fullPage })
  shots.push(file)
  console.log('captured', file)
  await ctx.close()
}

const match = { issue: issue('1'), blurb: 'Start with the route handler docs.', steps: ['Read', 'Fix'], savedAt: Date.now() }

await shot('swipe-1440')
await shot('matches-1440', { path: '/matches', matches: [match] })
await shot('swipe-1024', { width: 1024, height: 800 })
await shot('mobile-menu', { width: 390, height: 844, mobileMenu: true })

await browser.close()
