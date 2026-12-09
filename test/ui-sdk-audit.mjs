/**
 * ui-sdk conformance audit.
 *
 * Loads every route with a mocked API and enumerates the interactive elements
 * in the rendered DOM. Anything that is not a ui-sdk part (it carries a
 * `data-slot` attribute) and is not an anchor with a real href is reported.
 *
 * Run: node test/ui-sdk-audit.mjs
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

const issue = (id, lang = 'TypeScript') => ({
  id, githubId: Number(id), title: `Issue ${id} about caching`, url: `https://github.com/acme/repo/issues/${id}`,
  repoFullName: 'acme/repo', repoStars: 1200, language: lang, labels: ['good first issue'],
  bodyExcerpt: 'Improve the caching guide.', commentCount: 4, assigned: false,
  createdAt: new Date(Date.now() - 5 * 86400000).toISOString(),
  updatedAt: new Date(Date.now() - 2 * 86400000).toISOString(),
  badges: ['fresh'], score: 88,
})

const PROFILE = {
  login: 'moyohussein',
  avatarUrl: 'https://avatars.githubusercontent.com/u/111111',
  languages: [{ name: 'TypeScript', weight: 10 }, { name: 'Python', weight: 5 }, { name: 'Go', weight: 2 }],
  account: { publicRepos: 12, followers: 3, following: 4, memberSince: '2016-04-02T00:00:00Z' },
  stats: { saved: 2, tracked: 1, inProgress: 0, merged: 0, skipped: 1 },
}

const MATCHES = [issue('9001'), issue('9002', 'Python')].map((i) => ({
  issue: i, blurb: 'A plan for this issue.', steps: ['Read', 'Draft'], savedAt: Date.now(),
}))

const CONTRIBUTION = {
  issue: issue('9201'), status: 'in_progress', notes: 'Notes', pullRequestUrl: null,
  startedAt: Date.now() - 86400000, updatedAt: Date.now(), completedAt: null,
  stepsDone: 1, stepsTotal: 2,
}

const DETAIL = {
  contribution: { ...CONTRIBUTION, notes: 'Notes' },
  steps: [
    { id: 's1', title: 'Read the issue thread', completed: true, position: 0, updatedAt: Date.now(), source: 'plan', edited: false },
    { id: 's2', title: 'Draft the example', completed: false, position: 1, updatedAt: Date.now(), source: 'plan', edited: false },
  ],
  events: [{ id: 'e1', eventType: 'status_change', fromValue: null, toValue: 'exploring', actor: 'user', createdAt: Date.now() }],
  plan: { summary: 'Plan summary.', generatedAt: Date.now(), source: 'ai' },
}

const PROJECT = {
  id: 'p1', slug: 'kindred', ownerLogin: 'moyohussein', name: 'Kindred',
  tagline: 'Find open-source work that fits you.',
  description: 'Kindred matches developers with open-source projects and issues they can actually help with.',
  category: 'developer-tools', websiteUrl: 'https://kindred.dev',
  repoFullName: 'acme/kindred', repoUrl: 'https://github.com/acme/kindred', defaultBranch: 'main',
  primaryLanguage: 'TypeScript', licenseSpdx: 'MIT', stars: 1200, forks: 84, openIssues: 12,
  topics: ['open-source', 'community'], skills: ['TypeScript', 'React', 'Cloudflare Workers'],
  contributionTypes: ['features', 'documentation'], createdAt: Date.now() - 86400000, publishedAt: Date.now() - 86400000,
  maintainerRole: 'owner', githubProject: null,
}

const BOARD = {
  id: 'b1', title: 'Kindred roadmap', url: 'https://github.com/orgs/acme/projects/1',
  statusField: { id: 'f1', name: 'Status', options: [{ id: 'o1', name: 'Todo' }, { id: 'o2', name: 'In progress' }, { id: 'o3', name: 'Done' }] },
  items: [
    { id: 'i1', title: 'Add a docs page', url: 'https://github.com/acme/kindred/issues/12', repository: 'acme/kindred', number: 12, state: 'OPEN', status: 'Todo', contentType: 'Issue' },
    { id: 'i2', title: 'Tidy the scoring rules', url: null, repository: null, number: null, state: 'OPEN', status: null, contentType: 'DraftIssue' },
  ],
}

function routeMock(route) {
  const url = new URL(route.request().url())
  const p = url.pathname
  const json = (body, status = 200) =>
    route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })

  if (p === '/api/profile') return json(PROFILE)
  if (p === '/api/issues') return json({ issues: [issue('1'), issue('2'), issue('3')], nextPage: null, page: { limit: 20, offset: 0, total: 3, nextOffset: null } })
  if (p === '/api/matches') return json({ matches: MATCHES, page: { limit: 20, offset: 0, total: MATCHES.length, nextOffset: null }, facets: { languages: [{ name: 'TypeScript', count: 1 }, { name: 'Python', count: 1 }] } })
  if (p === '/api/contributions') return json({ contributions: [CONTRIBUTION], page: { limit: 20, offset: 0, total: 1, nextOffset: null } })
  if (/^\/api\/contributions\/[^/]+\/plan\/regenerate$/.test(p)) {
    // Exercise the confirmation dialog (a ui-sdk AlertDialog) too.
    return json({ error: 'confirmation_required', editedSteps: 1 }, 409)
  }
  if (/^\/api\/contributions\/[^/]+\/steps\/reorder$/.test(p)) return json({ steps: DETAIL.steps })
  if (/^\/api\/contributions\/[^/]+\/steps$/.test(p)) return json({ step: DETAIL.steps[1] }, 201)
  if (/^\/api\/contributions\/[^/]+\/steps\/[^/]+$/.test(p)) return json({ step: DETAIL.steps[1], ok: true })
  if (/^\/api\/contributions\/[^/]+$/.test(p)) {
    if (url.searchParams.has('status')) return json({ contributions: [] })
    if (route.request().method() === 'PATCH') return json({ contribution: DETAIL.contribution })
    return json(DETAIL)
  }
  if (p === '/api/projects') return json({ projects: [PROJECT], total: 1 })
  if (p === '/api/projects/mine') return json({ projects: [PROJECT], total: 1 })
  if (p === '/api/projects/github/boards') return json({ boards: [{ ...BOARD, number: 1, shortDescription: null, ownerLogin: 'acme', isPublic: true, isClosed: false, canUpdate: true }] })
  if (/^\/api\/projects\/[^/]+\/github-board\/items$/.test(p)) return json({ board: BOARD })
  if (/^\/api\/projects\/[^/]+\/github-board\/items\/[^/]+\/status$/.test(p)) return json({ ok: true })
  if (/^\/api\/projects\/[^/]+\/github-board$/.test(p)) return json({ ok: true })
  if (/^\/api\/projects\/[^/]+\/issues$/.test(p)) return json({ issues: [{ id: 'n1', number: 12, title: 'Add a docs page', url: 'https://github.com/acme/kindred/issues/12', updatedAt: Date.now(), labels: ['good first issue'] }] })
  if (/^\/api\/projects\/[^/]+$/.test(p)) {
    if (route.request().method() === 'PATCH') return json({ project: PROJECT })
    return json({ project: { ...PROJECT, githubProject: { id: 'b1', title: 'Kindred roadmap', url: 'https://github.com/orgs/acme/projects/1', number: 1 } } })
  }
  if (p === '/api/swipes/skipped') return json({ skipped: [{ issue: issue('9301'), skippedAt: Date.now() }], page: { limit: 20, offset: 0, total: 1, nextOffset: null } })
  return json({ ok: true, matchCreated: false, blurb: 'x', steps: [] })
}

/**
 * Walk the DOM and describe every focusable / clickable element. A ui-sdk part
 * is any element that carries a `data-slot` attribute (or lives inside one).
 */
function collectInteractive() {
  const selector = [
    'button', 'a[href]', 'input', 'select', 'textarea', 'summary',
    '[role="button"]', '[role="menuitem"]', '[role="checkbox"]', '[role="switch"]',
    '[role="combobox"]', '[role="tab"]', '[role="slider"]', '[role="textbox"]',
    '[tabindex]:not([tabindex="-1"])', '[contenteditable="true"]',
  ].join(',')

  return [...document.querySelectorAll(selector)].map((el) => {
    const slotEl = el.closest('[data-slot]')
    return {
      tag: el.tagName.toLowerCase(),
      slot: slotEl ? slotEl.getAttribute('data-slot') : null,
      ownSlot: el.getAttribute('data-slot'),
      href: el.getAttribute('href'),
      label: (el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 42),
    }
  }).filter((item) => {
    // Skip elements hidden from users (drawer copies, closed popups).
    return true
  })
}

// Static guard: the rule in AGENTS.md is "no raw button/select/input/textarea
// in src/web", so catch a new one at the source even if no test renders it.
function scanSources() {
  const raw = execSync(
    `grep -rnE "<(button|select|option|input|textarea)[ >/]" src/web --include=*.tsx || true`,
  ).toString().trim()
  check('Sources: no raw form controls in src/web', raw.length === 0, raw.split('\n').slice(0, 3).join(' | '))

  const roles = execSync(
    `grep -rnE 'role="(button|menu|menuitem|checkbox|combobox|switch|dialog)"' src/web --include=*.tsx | grep -vE 'closest|querySelector|getByRole' || true`,
  ).toString().trim()
  check('Sources: no hand-rolled ARIA control roles', roles.length === 0, roles.split('\n').slice(0, 3).join(' | '))
}

scanSources()

const browser = await chromium.launch()
const seenSlots = new Set()

async function auditRoute(name, path, { width = 1440, height = 1000, after } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, reducedMotion: 'reduce' })
  await ctx.route('**/api/**', routeMock)
  await ctx.route('**/auth/logout', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }))
  const page = await ctx.newPage()
  const pageErrors = []
  page.on('pageerror', (e) => pageErrors.push(String(e)))
  await page.goto(`${BASE}${path}`, { waitUntil: 'networkidle' })
  await page.waitForTimeout(600)
  if (after) await after(page)

  const items = await page.evaluate(collectInteractive)
  const offenders = []
  for (const item of items) {
    if (item.slot) seenSlots.add(item.slot)
    // A ui-sdk part, or a real link that navigates somewhere.
    const isUiSdk = item.slot !== null
    const isLink = item.tag === 'a' && item.href !== null && !item.href.startsWith('#')
    if (!isUiSdk && !isLink) offenders.push(item)
  }

  check(`${name}: no non-ui-sdk controls`, offenders.length === 0,
    offenders.map((o) => `${o.tag}[${o.slot ?? 'no data-slot'}] "${o.label}"`).join(' | '))
  check(`${name}: no runtime errors`, pageErrors.length === 0, pageErrors.slice(0, 2).join(' | '))
  console.log(`      ${name}: ${items.length} interactive elements, slots: ${[...new Set(items.map((i) => i.slot).filter(Boolean))].join(', ')}`)
  await ctx.close()
}

await auditRoute('Landing', '/')
await auditRoute('Discover', '/swipe')
await auditRoute('Saved issues', '/matches')
await auditRoute('Contributions', '/contributions')
await auditRoute('Workspace', '/contributions/9201', {
  after: async (page) => {
    // Open the confirmation dialog so its controls are audited too.
    const regenerate = page.getByRole('button', { name: /regenerate plan/i })
    if ((await regenerate.count()) > 0) {
      await regenerate.click()
      await page.waitForTimeout(600)
    }
    const dialog = page.locator('[data-slot="alert-dialog-content"]')
    check('Workspace: the confirmation dialog is a ui-sdk AlertDialog',
      (await dialog.count()) === 1)
  },
})
await auditRoute('Skipped', '/skipped')
await auditRoute('Projects', '/projects')
await auditRoute('My projects', '/projects/mine')
await auditRoute('Register project', '/projects/new')
await auditRoute('Project detail', '/projects/kindred', {
  after: async (page) => {
    const edit = page.getByRole('button', { name: /edit listing/i })
    if ((await edit.count()) > 0) {
      await edit.click()
      await page.waitForTimeout(500)
    }
  },
})
await auditRoute('Profile', '/profile')
await auditRoute('Discover (mobile menu)', '/swipe', {
  width: 390,
  height: 844,
  after: async (page) => {
    await page.locator('.mobile-menu-button').click()
    await page.waitForTimeout(400)
  },
})

console.log('')
console.log('ui-sdk parts rendered:', [...seenSlots].sort().join(', '))
await browser.close()

console.log('')
console.log(failures === 0 ? 'all checks passed' : `${failures} check(s) failed`)
process.exit(failures === 0 ? 0 : 1)
