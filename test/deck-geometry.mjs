/** Geometry probe: measures the swipe deck at several viewport widths. */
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

const browser = await chromium.launch()
const ctx = await browser.newContext({ reducedMotion: 'reduce' })
await ctx.route('**/api/**', (route) => {
  const p = new URL(route.request().url()).pathname
  const json = (b, s = 200) => route.fulfill({ status: s, contentType: 'application/json', body: JSON.stringify(b) })
  if (p === '/api/profile') return json({ login: 'u', avatarUrl: 'https://x/y.png', languages: [{ name: 'TypeScript', weight: 10 }] })
  if (p === '/api/issues') return json({ issues: [issue('1'), issue('2'), issue('3')], nextPage: null })
  if (p === '/api/matches') return json({ matches: [] })
  return json({ ok: true, matchCreated: false })
})
const page = await ctx.newPage()

for (const width of [1440, 1200, 1000, 900, 760, 600, 390]) {
  await page.setViewportSize({ width, height: 900 })
  await page.goto(`${BASE}/swipe`, { waitUntil: 'networkidle' })
  await page.waitForTimeout(400)
  const m = await page.evaluate(() => {
    const stack = document.querySelector('.card-stack')
    const card = document.querySelector('.issue-card')
    const actions = document.querySelector('.swipe-actions')
    const r = (el) => (el ? el.getBoundingClientRect() : null)
    const s = r(stack), c = r(card), a = r(actions)
    return {
      stackH: s ? Math.round(s.height) : null,
      cardTop: c ? Math.round(c.top) : null,
      cardH: c ? Math.round(c.height) : null,
      cardVisible: c ? c.width > 0 && c.height > 0 : false,
      actionsTop: a ? Math.round(a.top) : null,
      overlap: c && a ? Math.round(c.bottom - a.top) : null,
    }
  })
  console.log(`${String(width).padStart(4)}px  stack=${String(m.stackH).padStart(3)}  card=${String(m.cardH).padStart(3)}  visible=${m.cardVisible}  overlap_with_buttons=${m.overlap}`)
  if (width === 390 || width === 900) {
    await page.screenshot({ path: `/tmp/deck-${width}.png`, fullPage: false })
  }
}

await browser.close()
