/**
 * Button/Link audit for the Kindred web UI.
 *
 * Runs a real Chromium against the running dev server (http://localhost:8787)
 * and clicks every interactive control on every page. The /api/* and /auth/*
 * routes are fulfilled from an in-memory mock that mirrors the worker's
 * contract (see src/worker/routes/*), so the UI wiring is tested without
 * needing a live GitHub token.
 *
 * Run with the dev server up:  node test/button-audit.mjs
 */

// Playwright is installed globally in this environment, so resolve it explicitly
// instead of relying on a local node_modules entry.
import { execSync } from 'node:child_process'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

let chromium
if (process.env.PLAYWRIGHT_MODULE) {
  ;({ chromium } = await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE).href))
} else {
  try {
    ;({ chromium } = await import('playwright'))
  } catch {
    const globalRoot = execSync('npm root -g').toString().trim()
    ;({ chromium } = await import(pathToFileURL(join(globalRoot, 'playwright', 'index.mjs')).href))
  }
}

const BASE = process.env.BASE_URL ?? 'http://localhost:8787'
const results = []
let failures = 0

function check(name, ok, detail = '') {
  results.push({ name, ok, detail })
  if (!ok) failures++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`)
}

const issue = (id, over) => ({
  id,
  githubId: Number(id.replace(/\D/g, '')) || 1,
  title: `Issue ${id} title`,
  url: `https://github.com/acme/repo/issues/${id}`,
  repoFullName: 'acme/repo',
  repoStars: 1200,
  language: 'TypeScript',
  labels: ['good first issue'],
  bodyExcerpt: 'A body excerpt for testing.',
  commentCount: 3,
  assigned: false,
  createdAt: new Date(Date.now() - 40 * 86400000).toISOString(),
  updatedAt: new Date(Date.now() - 2 * 86400000).toISOString(),
  badges: ['fresh'],
  score: 88,
  ...over,
})

const PROFILE = {
  login: 'testuser',
  avatarUrl: 'https://avatars.githubusercontent.com/u/111111',
  languages: [
    { name: 'TypeScript', weight: 10 },
    { name: 'Python', weight: 5 },
  ],
}

// ---- pagination + filtering, mirroring src/worker/lib/pagination.ts ----------
function filterRows(rows, url, textOf) {
  const q = (url.searchParams.get('q') ?? '').trim().toLowerCase()
  const language = url.searchParams.get('language') ?? ''
  const status = url.searchParams.get('status') ?? ''
  let out = rows
  if (language && language !== 'all') out = out.filter((row) => row.issue.language === language)
  if (status && status !== 'all') out = out.filter((row) => row.status === status)
  if (q) out = out.filter((row) => textOf(row).toLowerCase().includes(q))
  return out
}

function paginate(rows, url) {
  const limit = Number(url.searchParams.get('limit') ?? 20)
  const offset = Number(url.searchParams.get('offset') ?? 0)
  const page = rows.slice(offset, offset + limit)
  const nextOffset = offset + limit < rows.length ? offset + limit : null
  return { rows: page, page: { limit, offset, total: rows.length, nextOffset } }
}

// ---- mock backend state -----------------------------------------------------
function createMock() {
  const state = {
    issues: [issue('1001'), issue('1002', { language: 'Python' }), issue('1003')],
    matches: [],
    contributions: [],
    swipes: [],
    blurbCalls: [],
    deleteCalls: [],
    undoCalls: 0,
  }

  async function handle(route) {
    const req = route.request()
    const url = new URL(req.url())
    const p = url.pathname
    const method = req.method()
    const json = (body, status = 200) =>
      route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })

    // auth
    if (p === '/auth/logout') return route.fulfill({ status: 302, headers: { location: '/' } })
    if (p === '/auth/login') return route.fulfill({ status: 302, headers: { location: '/swipe' } })

    if (p === '/api/profile' && method === 'GET') return json(PROFILE)

    if (p === '/api/issues' && method === 'GET') {
      // The worker does the language filtering; the mock follows suit so the
      // audit exercises the real contract.
      const langs = (url.searchParams.get('lang') ?? '').split(',').map((l) => l.trim()).filter(Boolean)
      const issues = langs.length === 0
        ? state.issues
        : state.issues.filter((issue) => langs.includes(issue.language))
      return json({ issues, nextPage: null })
    }

    if (p === '/api/swipes' && method === 'POST') {
      const body = req.postDataJSON()
      state.swipes.push(body)
      let matchCreated = false
      if (body.direction === 'right' && !state.matches.some((m) => m.issue.id === body.issue.id)) {
        state.matches.unshift({ issue: body.issue, blurb: null, steps: null, savedAt: Date.now() })
        matchCreated = true
      }
      return json({ ok: true, matchCreated })
    }

    if (p === '/api/swipes/last' && method === 'DELETE') {
      state.undoCalls++
      const last = state.swipes.pop()
      if (last) {
        state.matches = state.matches.filter((m) => m.issue.id !== last.issue.id)
      }
      return json({ ok: true, issueId: last ? last.issue.id : null })
    }

    if (p === '/api/matches' && method === 'GET') {
      const rows = filterRows(state.matches, url, (m) => `${m.issue.title} ${m.issue.repoFullName} ${m.issue.language}`)
      const { rows: pageRows, page } = paginate(rows, url)
      const counts = new Map()
      for (const match of state.matches) {
        counts.set(match.issue.language, (counts.get(match.issue.language) ?? 0) + 1)
      }
      return json({
        matches: pageRows,
        page,
        facets: { languages: [...counts].map(([name, count]) => ({ name, count })) },
      })
    }

    if (p === '/api/contributions' && method === 'GET') {
      const rows = filterRows(state.contributions ?? [], url, (c) => `${c.issue.title} ${c.issue.repoFullName} ${c.issue.language}`)
      const { rows: pageRows, page } = paginate(rows, url)
      return json({ contributions: pageRows, page })
    }

    const blurbMatch = p.match(/^\/api\/matches\/([^/]+)\/blurb$/)
    if (blurbMatch && method === 'POST') {
      const id = decodeURIComponent(blurbMatch[1])
      state.blurbCalls.push(id)
      const m = state.matches.find((x) => x.issue.id === id)
      const payload = { blurb: `Plan for ${id}.`, steps: ['Read the thread', 'Reproduce locally'] }
      if (m) {
        if (state.failBlurbNext) {
          state.failBlurbNext = false
          return json({ error: 'boom' }, 500)
        }
        m.blurb = payload.blurb
        m.steps = payload.steps
      }
      return json(payload)
    }

    const delMatch = p.match(/^\/api\/matches\/([^/]+)$/)
    if (delMatch && method === 'DELETE') {
      const id = decodeURIComponent(delMatch[1])
      state.deleteCalls.push(id)
      state.matches = state.matches.filter((m) => m.issue.id !== id)
      return json({ ok: true })
    }

    return json({ error: 'not_mocked', path: p }, 404)
  }

  return { state, handle }
}

async function newPage(browser, mock, { reducedMotion = 'reduce' } = {}) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    reducedMotion,
    permissions: ['clipboard-read', 'clipboard-write'],
  })
  await context.route('**/api/**', mock.handle)
  await context.route('**/auth/**', mock.handle)
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console: ${m.text()}`)
  })
  return { context, page, errors }
}

const run = async () => {
  const browser = await chromium.launch()

  // ---------- Layer 1: unauthenticated landing page ----------
  {
    const mock = createMock()
    const ctx = await browser.newContext()
    const page = await ctx.newPage()
    await page.route('**/api/profile', (r) =>
      r.fulfill({ status: 401, contentType: 'application/json', body: '{"error":"unauthorized"}' }),
    )
    await page.goto(`${BASE}/`, { waitUntil: 'networkidle' })

    const cta = page.getByRole('link', { name: /continue with github/i })
    check('Landing: "Continue with GitHub" present', await cta.count() === 1)
    check('Landing: CTA points at /auth/login', (await cta.getAttribute('href')) === '/auth/login')

    const brand = page.getByRole('link', { name: /kindred home/i })
    check('Landing: brand link present', (await brand.count()) === 1)
    check('Landing: brand href is /', (await brand.getAttribute('href')) === '/')

    // The CTA is a plain <a>, so a real click leaves the SPA. Verify navigation
    // target is reachable instead of following the GitHub redirect.
    const resp = await page.request.get(`${BASE}/auth/login`, { maxRedirects: 0 })
    check(
      'Landing: /auth/login responds with a redirect',
      resp.status() >= 300 && resp.status() < 400,
      `status ${resp.status()} -> ${resp.headers()['location'] ?? 'no location'}`,
    )
    await ctx.close()
  }

  {
    // Error banner + its dismiss button (Landing renders it on ?error=auth_failed)
    const ctx = await browser.newContext()
    const page = await ctx.newPage()
    await page.route('**/api/profile', (r) =>
      r.fulfill({ status: 401, contentType: 'application/json', body: '{"error":"unauthorized"}' }),
    )
    await page.goto(`${BASE}/?error=auth_failed`, { waitUntil: 'networkidle' })
    const alert = page.getByRole('alert')
    check('Landing: auth-failure banner shows', (await alert.count()) === 1, await alert.first().innerText().catch(() => ''))
    const dismiss = page.getByRole('button', { name: /dismiss error/i })
    check('Landing: banner dismiss button present', (await dismiss.count()) === 1)
    if (await dismiss.count()) {
      await dismiss.click()
      check('Landing: dismiss removes the banner', (await page.getByRole('alert').count()) === 0)
    }
    await ctx.close()
  }

  // ---------- Layer 2: authenticated Swipe page ----------
  const mock = createMock()
  const { context, page, errors } = await newPage(browser, mock)
  await page.goto(`${BASE}/swipe`, { waitUntil: 'networkidle' })
  await page.waitForSelector('.card-stack', { timeout: 10000 })

  check('Swipe: feed rendered', (await page.locator('.card-stack').count()) === 1)
  check('Swipe: 3 issues in feed', (await page.locator('.feed-total strong').innerText()) === '03',
    await page.locator('.feed-total strong').innerText())

  // language filter chips
  const chips = await page.locator('.filter-chip').all()
  check('Swipe: language filter chips rendered', chips.length === 3, `${chips.length} chips`)
  const pythonChip = page.locator('.filter-chip', { hasText: 'Python' })
  await pythonChip.click()
  const checked = await pythonChip.getAttribute('aria-checked')
  check('Swipe: Python chip becomes selected', checked === 'true', `aria-checked=${checked}`)
  await page.waitForTimeout(600)
  check('Swipe: feed filters to 1 Python issue',
    (await page.locator('.feed-total strong').innerText()) === '01',
    await page.locator('.feed-total strong').innerText())
  await page.locator('.filter-chip', { hasText: 'All' }).click()
  await page.waitForTimeout(600)
  check('Swipe: All chip restores full feed',
    (await page.locator('.feed-total strong').innerText()) === '03')

  // Pass button
  const before = mock.state.swipes.length
  await page.getByRole('button', { name: /pass on this issue/i }).click()
  await page.waitForTimeout(500)
  check('Swipe: Pass sends a left swipe',
    mock.state.swipes.length === before + 1 && mock.state.swipes.at(-1).direction === 'left',
    JSON.stringify(mock.state.swipes.at(-1)?.direction))
  check('Swipe: queue shrank after Pass',
    (await page.locator('.feed-total strong').innerText()) === '02')

  // Undo button (now enabled)
  const undo = page.getByRole('button', { name: /undo last decision/i })
  check('Swipe: Undo enabled after a swipe', (await undo.isDisabled()) === false)
  await undo.click()
  await page.waitForTimeout(500)
  check('Swipe: Undo calls DELETE /api/swipes/last', mock.state.undoCalls === 1)
  check('Swipe: Undo restores the card',
    (await page.locator('.feed-total strong').innerText()) === '03')
  check('Swipe: Undo disabled again', (await undo.isDisabled()) === true)

  // Save button
  await page.getByRole('button', { name: /save this issue/i }).click()
  await page.waitForTimeout(600)
  const rightSwipe = mock.state.swipes.at(-1)
  check('Swipe: Save sends a right swipe', rightSwipe?.direction === 'right', JSON.stringify(rightSwipe?.direction))
  check('Swipe: Save created a match', mock.state.matches.length === 1)
  check('Swipe: blurb requested for the new match',
    mock.state.blurbCalls.includes(rightSwipe.issue.id),
    mock.state.blurbCalls.join(','))
  check('Swipe: saved-count badge in sidebar updated',
    (await page.locator('.nav-count').innerText()) === '1',
    await page.locator('.nav-count').innerText().catch(() => 'none'))

  // keyboard shortcuts
  await page.keyboard.press('ArrowRight')
  await page.waitForTimeout(500)
  check('Swipe: ArrowRight saves the top card',
    mock.state.swipes.at(-1)?.direction === 'right')
  await page.keyboard.press('z')
  await page.waitForTimeout(500)
  check('Swipe: Z undoes the last swipe', mock.state.undoCalls === 2)

  // sidebar nav links
  const savedNav = page.getByRole('link', { name: /saved issues/i })
  check('Header: Saved issues nav link present', (await savedNav.count()) === 1)
  await savedNav.click()
  await page.waitForURL('**/matches')
  check('Header: nav to /matches works', page.url().endsWith('/matches'))

  // ---------- Layer 3: Matches page ----------
  await page.waitForSelector('.match-card', { timeout: 10000 })
  check('Matches: one saved card rendered', (await page.locator('.match-card').count()) === 1)
  const widthMatch = await page.evaluate(() => {
    const list = document.querySelector('.saved-list').getBoundingClientRect()
    const card = document.querySelector('.match-card').getBoundingClientRect()
    return Math.round(list.width) === Math.round(card.width)
  })
  check('Matches: the card spans the full content width', widthMatch === true)
  await page.waitForTimeout(800)
  // A ready plan is the normal case, so it does not repeat on every card.
  check('Matches: a ready plan no longer adds a line to each card',
    (await page.locator('.match-plan-status').count()) === 0,
    await page.locator('.match-plan-status').count() + ' plan lines')
  check('Matches: the first three moves are stated once for the page',
    (await page.locator('.first-steps-list li').count()) === 3)
  check('Matches: card does not repeat the plan steps',
    (await page.locator('.match-steps').count()) === 0)
  check('Matches: card no longer offers Copy plan',
    (await page.getByRole('button', { name: /copy plan/i }).count()) === 0)

  // Saved-list search and filtering
  const search = page.getByRole('searchbox', { name: /search saved issues/i })
  check('Matches: search field present', (await search.count()) === 1)
  await search.fill('zzz-no-match')
  await page.waitForTimeout(700)
  check('Matches: no-match search shows the filtered empty state',
    (await page.getByRole('heading', { name: /no saved issues match/i }).count()) === 1)
  await page.getByRole('button', { name: /clear filters/i }).click()
  await page.waitForTimeout(700)
  check('Matches: clearing filters restores the card',
    (await page.locator('.match-card').count()) === 1)

  // View on GitHub
  const ghLink = page.getByRole('link', { name: /view on github/i })
  check('Matches: View on GitHub link present', (await ghLink.count()) === 1)
  check('Matches: GitHub link opens in a new tab',
    (await ghLink.getAttribute('target')) === '_blank' &&
    /github\.com/.test(await ghLink.getAttribute('href')))

  // Remove
  const removeBtn = page.getByRole('button', { name: /remove .* from saved issues/i })
  check('Matches: Remove button present', (await removeBtn.count()) === 1)
  await removeBtn.click()
  await page.waitForTimeout(600)
  check('Matches: Remove calls DELETE /api/matches/:id', mock.state.deleteCalls.length === 1,
    mock.state.deleteCalls.join(','))
  check('Matches: card removed from the list', (await page.locator('.match-card').count()) === 0)
  check('Matches: empty state appears', (await page.locator('.empty-saved').count()) === 1)

  // Empty-state CTA back to Discover
  const explore = page.getByRole('link', { name: /explore recommendations/i })
  check('Matches: empty-state CTA present', (await explore.count()) === 1)
  await explore.click()
  await page.waitForURL('**/swipe')
  check('Matches: empty-state CTA navigates to /swipe', page.url().endsWith('/swipe'))

  // ---------- Layer 4: blurb retry button ----------
  {
    const m2 = createMock()
    m2.state.matches = [{ issue: issue('2001'), blurb: null, steps: null, savedAt: Date.now() }]
    m2.state.failBlurbNext = true
    const p2 = await newPage(browser, m2)
    await p2.page.goto(`${BASE}/matches`, { waitUntil: 'networkidle' })
    await p2.page.waitForTimeout(800)
    const retry = p2.page.getByRole('button', { name: /try generating again/i })
    check('Matches: retry button appears after a failed blurb',
      (await retry.count()) === 1)
    if (await retry.count()) {
      await retry.click()
      await p2.page.waitForTimeout(800)
      check('Matches: retry re-requests the blurb',
        m2.state.blurbCalls.length >= 2, `blurbCalls=${m2.state.blurbCalls.length}`)
      check('Matches: the card recovers after a successful retry',
        (await p2.page.getByRole('button', { name: /try generating again/i }).count()) === 0 &&
        (await p2.page.locator('.match-plan-status').count()) === 0)
    }
    await p2.context.close()
  }

  // ---------- Layer 5: sign out + mobile menu ----------
  {
    const m3 = createMock()
    m3.state.matches = [{ issue: issue('3001'), blurb: 'Plan', steps: ['s'], savedAt: Date.now() }]
    const p3 = await newPage(browser, m3)
    await p3.page.goto(`${BASE}/swipe`, { waitUntil: 'networkidle' })
    await p3.page.waitForSelector('.card-stack')

    let logoutCalls = 0
    await p3.page.route('**/auth/logout', (r) => {
      logoutCalls++
      return r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' })
    })
    const signOut = p3.page.getByRole('button', { name: /sign out/i })
    check('Header: Sign out button present', (await signOut.count()) === 1)
    await signOut.click()
    await p3.page.waitForTimeout(800)
    check('Header: Sign out POSTs /auth/logout', logoutCalls === 1, `${logoutCalls} calls`)
    await p3.context.close()
  }

  {
    const m4 = createMock()
    const p4 = await newPage(browser, m4)
    await p4.page.setViewportSize({ width: 420, height: 900 })
    await p4.page.goto(`${BASE}/swipe`, { waitUntil: 'networkidle' })
    await p4.page.waitForSelector('.card-stack')
    const menuBtn = p4.page.locator('.mobile-menu-button')
    check('Mobile: hamburger menu button present', (await menuBtn.count()) === 1)
    check('Mobile: trigger is a menu button',
      (await menuBtn.getAttribute('aria-haspopup')) === 'menu' &&
      (await menuBtn.getAttribute('aria-expanded')) === 'false')
    await menuBtn.click()
    await p4.page.waitForTimeout(400)
    const panel = p4.page.locator('[data-slot="menu-content"]')
    check('Mobile: menu opens (aria-expanded)',
      (await menuBtn.getAttribute('aria-expanded')) === 'true' && (await panel.isVisible()))
    check('Mobile: menu lists the navigation items',
      (await p4.page.getByRole('menuitem').count()) === 7,
      `${await p4.page.getByRole('menuitem').count()} items`)
    check('Mobile: sidebar drawer is gone',
      (await p4.page.locator('.sidebar.sidebar-open, .mobile-backdrop').count()) === 0)
    // Arrow keys and Escape are the menu component's job.
    await p4.page.keyboard.press('ArrowDown')
    await p4.page.waitForTimeout(150)
    check('Mobile: arrow keys move through the menu',
      await p4.page.evaluate(() => document.activeElement?.getAttribute('role') === 'menuitem'))
    await p4.page.keyboard.press('Escape')
    await p4.page.waitForTimeout(300)
    check('Mobile: Escape closes the menu and returns focus',
      (await menuBtn.getAttribute('aria-expanded')) === 'false' &&
      (await p4.page.evaluate(() => document.activeElement?.classList.contains('mobile-menu-button'))) === true)
    // Choosing an item navigates and closes the menu behind it.
    await menuBtn.click()
    await p4.page.waitForTimeout(300)
    await p4.page.getByRole('menuitem', { name: /saved issues/i }).click()
    await p4.page.waitForTimeout(500)
    check('Mobile: choosing a menu item navigates',
      new URL(p4.page.url()).pathname === '/matches', p4.page.url())
    check('Mobile: menu closes after choosing',
      (await p4.page.locator('[data-slot="menu-content"]').count()) === 0)
    await p4.context.close()
  }

  // ---------- Layer 6: no runtime errors ----------
  check('No uncaught page errors during the audit', errors.length === 0, errors.slice(0, 3).join(' | '))

  await context.close()
  await browser.close()

  console.log('\n' + '='.repeat(60))
  console.log(`${results.length - failures}/${results.length} checks passed`)
  if (failures) {
    console.log('\nFailures:')
    for (const r of results.filter((r) => !r.ok)) console.log(` - ${r.name} ${r.detail}`)
  }
  process.exit(failures ? 1 : 0)
}

run().catch((e) => {
  console.error('Audit crashed:', e)
  process.exit(2)
})
