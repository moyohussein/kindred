/**
 * Footer audit: the shared SiteFooter must render on the landing page and on
 * every dashboard route that goes through AppLayout, in one place.
 */
import { execSync } from 'node:child_process'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const globalRoot = execSync('npm root -g').toString().trim()
const { chromium } = await import(pathToFileURL(join(globalRoot, 'playwright', 'index.mjs')).href)
const BASE = process.env.BASE_URL ?? 'http://localhost:8787'

let failures = 0
const check = (name, ok, detail = '') => {
  if (!ok) failures++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`)
}

const issue = (id) => ({
  id, githubId: 1, title: `Issue ${id}`, url: 'https://github.com/a/b/issues/1',
  repoFullName: 'acme/repo', repoStars: 10, language: 'TypeScript',
  labels: ['good first issue'], bodyExcerpt: 'body', commentCount: 1, assigned: false,
  createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
  badges: ['fresh'], score: 88,
})

const browser = await chromium.launch()

async function open({ authenticated, path, width }) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: 'reduce' })
  await ctx.route('**/api/profile', (r) =>
    authenticated
      ? r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ login: 'u', avatarUrl: 'https://x/y.png', languages: [{ name: 'TypeScript', weight: 10 }] }) })
      : r.fulfill({ status: 401, contentType: 'application/json', body: '{"error":"unauthorized"}' }))
  await ctx.route('**/api/issues*', (r) =>
    r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ issues: [issue('1'), issue('2')], nextPage: null }) }))
  await ctx.route('**/api/matches', (r) =>
    r.fulfill({ status: 200, contentType: 'application/json', body: '{"matches":[]}' }))
  await ctx.route('**/api/contributions', (r) =>
    r.fulfill({ status: 200, contentType: 'application/json', body: '{"contributions":[]}' }))
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))
  await page.goto(`${BASE}${path}`, { waitUntil: 'networkidle' })
  await page.waitForSelector('.site-footer', { timeout: 15000 })
  return { ctx, page, errors }
}

const geometry = (page) => page.evaluate(() => {
  const f = document.querySelector('.site-footer')
  const fr = f.getBoundingClientRect()
  const main = document.querySelector('main')
  const mr = main ? main.getBoundingClientRect() : null
  const inner = document.querySelector('.site-footer-inner')
  const ir = inner.getBoundingClientRect()
  return {
    footerCount: document.querySelectorAll('.site-footer').length,
    footerVariantApp: f.classList.contains('site-footer-app'),
    height: Math.round(fr.height),
    bottom: Math.round(fr.bottom),
    docH: document.documentElement.scrollHeight,
    viewportH: window.innerHeight,
    mainBottom: mr ? Math.round(mr.bottom) : null,
    footerTop: Math.round(fr.top),
    innerLeft: Math.round(ir.left),
    innerRight: Math.round(window.innerWidth - ir.right),
    overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    text: f.innerText.replace(/\s+/g, ' ').trim(),
  }
})

// 1) Landing page
{
  const { ctx, page, errors } = await open({ authenticated: false, path: '/', width: 1440 })
  const g = await geometry(page)
  check('Landing: exactly one footer', g.footerCount === 1, `${g.footerCount}`)
  check('Landing: uses the landing variant', g.footerVariantApp === false)
  check('Landing: footer pinned to viewport bottom', g.bottom === g.viewportH, `bottom=${g.bottom} vh=${g.viewportH}`)
  check('Landing: no horizontal overflow', g.overflowX === false)
  check('Landing: no page errors', errors.length === 0, errors.join(' | '))
  await ctx.close()
}

// 2) Dashboard routes — the footer must come from AppLayout, not the page
for (const path of ['/swipe', '/matches']) {
  const { ctx, page, errors } = await open({ authenticated: true, path, width: 1440 })
  const g = await geometry(page)
  const label = path === '/swipe' ? 'Discover' : 'Saved issues'
  check(`${label}: exactly one footer (shared via AppLayout)`, g.footerCount === 1, `${g.footerCount}`)
  check(`${label}: uses the dashboard variant`, g.footerVariantApp === true)
  check(`${label}: footer sits below <main>`, g.footerTop >= g.mainBottom, `footerTop=${g.footerTop} mainBottom=${g.mainBottom}`)
  check(`${label}: no horizontal overflow`, g.overflowX === false)
  check(`${label}: no page errors`, errors.length === 0, errors.join(' | '))

  // The dashboard footer must line up with the page content column.
  const pageLeft = await page.evaluate(() => Math.round(document.querySelector('.page-wrap').getBoundingClientRect().left))
  check(`${label}: footer aligns with page content`, Math.abs(g.innerLeft - pageLeft) <= 1, `footer=${g.innerLeft} content=${pageLeft}`)

  // Pinned to the bottom when content is short (matches page has an empty state).
  if (path === '/matches') {
    check('Saved issues: footer reaches the viewport bottom on short pages',
      Math.abs(g.bottom - g.viewportH) <= 1 || g.bottom === g.docH,
      `bottom=${g.bottom} vh=${g.viewportH} doc=${g.docH}`)
  }
  await page.screenshot({ path: `/tmp/layout${path.replace('/', '-')}.png`, fullPage: false })
  await ctx.close()
}

// 3) Mobile: dashboard footer stacks and does not overlap
{
  const { ctx, page, errors } = await open({ authenticated: true, path: '/swipe', width: 390 })
  const g = await geometry(page)
  check('Mobile dashboard: footer present', g.footerCount === 1)
  check('Mobile dashboard: no horizontal overflow', g.overflowX === false)
  check('Mobile dashboard: no page errors', errors.length === 0, errors.join(' | '))
  await page.screenshot({ path: '/tmp/layout-mobile.png', fullPage: true })
  await ctx.close()
}

// 4) The shared copy is identical on every page; only the landing variant adds
// the GitHub "Built for open source" chip, since the dashboard sidebar already
// carries that line.
{
  const shared = []
  for (const [path, authed] of [['/', false], ['/swipe', true], ['/matches', true]]) {
    const { ctx, page } = await open({ authenticated: authed, path, width: 1280 })
    shared.push(await page.evaluate(() => ({
      name: document.querySelector('.site-footer-name').textContent,
      tagline: document.querySelector('.site-footer-tagline').textContent,
      note: document.querySelector('.site-footer-note').textContent.replace(/\s+/g, ' ').trim(),
      built: document.querySelector('.site-footer-built') !== null,
    })))
    await ctx.close()
  }
  const key = (o) => `${o.name}|${o.tagline}|${o.note}`
  check('footer copy identical on landing + both dashboard pages',
    new Set(shared.map(key)).size === 1, `${new Set(shared.map(key)).size} distinct`)
  check('"Built for open source" chip only on the landing footer',
    shared[0].built === true && shared[1].built === false && shared[2].built === false,
    shared.map((s) => s.built).join(','))
}

await browser.close()
console.log(`\n${failures === 0 ? 'all checks passed' : failures + ' failed'}`)
process.exit(failures ? 1 : 0)
