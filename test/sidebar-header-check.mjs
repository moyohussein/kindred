/**
 * Geometry + a11y checks for the dashboard sidebar and header.
 * Measurements replace visual guessing: alignment lines, vertical centring,
 * active-state styling and mobile behaviour are all asserted numerically.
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
const PROFILE = {
  login: 'moyohussein',
  avatarUrl: 'https://avatars.githubusercontent.com/u/111111',
  languages: [{ name: 'TypeScript', weight: 10 }, { name: 'Python', weight: 6 }, { name: 'Go', weight: 3 }],
  account: { publicRepos: 42, followers: 7, following: 3, memberSince: '2016-03-01T00:00:00Z' },
  stats: { saved: 5, tracked: 3, inProgress: 1, merged: 2, skipped: 11 },
}

const browser = await chromium.launch()

async function open(path, width, height = 900) {
  const ctx = await browser.newContext({ viewport: { width, height }, reducedMotion: 'reduce' })
  await ctx.route('**/api/profile', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(PROFILE) }))
  await ctx.route('**/api/issues*', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ issues: [issue('1'), issue('2'), issue('3')], nextPage: null }) }))
  await ctx.route('**/api/matches', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"matches":[]}' }))
  await ctx.route('**/api/contributions', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"contributions":[]}' }))
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  await page.goto(`${BASE}${path}`, { waitUntil: 'networkidle' })
  await page.waitForSelector('.sidebar')
  return { ctx, page, errors }
}

// ---------- desktop ----------
{
  const { ctx, page, errors } = await open('/swipe', 1440)
  const m = await page.evaluate(() => {
    const box = (sel) => {
      const el = document.querySelector(sel)
      if (!el) return null
      const r = el.getBoundingClientRect()
      return { left: Math.round(r.left * 10) / 10, right: Math.round(r.right), top: Math.round(r.top), h: Math.round(r.height), w: Math.round(r.width), cy: Math.round(r.top + r.height / 2) }
    }
    const activeNav = document.querySelector('.nav-item[aria-current="page"]')
    const sel = activeNav ? getComputedStyle(activeNav) : null
    const kbds = [...document.querySelectorAll('.keyboard-help kbd')].map((k) => Math.round(k.getBoundingClientRect().height))
    const hintTexts = [...document.querySelectorAll('.keyboard-help .shortcut span')].map((s) => {
      const r = s.getBoundingClientRect()
      return Math.round(r.top + r.height / 2)
    })
    return {
      brandMark: box('.sidebar .brand-mark'),
      navItem: box('.nav-item'),
      signOutBlock: box('.sidebar-signout'),
      signOutButton: box('.sidebar-signout-button'),
      profileNav: box('.sidebar-account .nav-item'),
      sidebar: box('.sidebar'),
      topbar: box('.topbar'),
      topbarTitle: box('.topbar-title'),
      keyboardHelp: box('.keyboard-help'),
      kbdHeights: kbds,
      hintTextCentres: hintTexts,
      activeShadow: sel ? sel.boxShadow : null,
      activeBg: sel ? sel.backgroundColor : null,
      activeColor: sel ? sel.color : null,
      topProfileCount: document.querySelectorAll('.top-profile').length + document.querySelectorAll('.breadcrumbs').length,
      footerGone: document.querySelectorAll('.sidebar-footer').length === 0,
      panelGone: document.querySelectorAll('.profile-panel').length === 0,
      horizontalOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    }
  })

  const left = [m.brandMark.left, m.navItem.left]
  check('sidebar uses one left alignment line',
    Math.max(...left) - Math.min(...left) <= 1,
    `brand=${m.brandMark.left} nav=${m.navItem.left}`)
  check('retired sidebar footer micro-copy is gone', m.footerGone === true)
  check('sidebar profile panel is gone', m.panelGone === true)

  check('active nav has the selection accent (inset bar)', /inset/.test(m.activeShadow ?? ''), m.activeShadow)
  check('active nav has a filled background', m.activeBg !== 'rgba(0, 0, 0, 0)', m.activeBg)
  check('duplicate identity removed from header', m.topProfileCount === 0, `found ${m.topProfileCount}`)

  check('header shows a page title', m.topbarTitle !== null && m.topbarTitle.h > 0)
  check('page title is the section name', (await page.locator('.topbar-title').innerText()) === 'Discover',
    await page.locator('.topbar-title').innerText())
  check('no "Workspace" breadcrumb duplication left',
    (await page.locator('.breadcrumbs').count()) === 0)

  check('shortcut keycaps share one height', new Set(m.kbdHeights).size === 1, m.kbdHeights.join(','))
  check('shortcut labels are vertically centred with each other',
    Math.max(...m.hintTextCentres) - Math.min(...m.hintTextCentres) <= 1, m.hintTextCentres.join(','))
  check('shortcut group is vertically centred in the header',
    Math.abs(m.keyboardHelp.cy - m.topbar.cy) <= 2, `hint=${m.keyboardHelp.cy} bar=${m.topbar.cy}`)
  check('header title is vertically centred in the header',
    Math.abs(m.topbarTitle.cy - m.topbar.cy) <= 2, `title=${m.topbarTitle.cy} bar=${m.topbar.cy}`)

  check('sign out is a standout, full-width action',
    m.signOutButton !== null && m.signOutButton.w >= 180 && m.signOutButton.h >= 36,
    `w=${m.signOutButton?.w} h=${m.signOutButton?.h}`)
  check('Profile nav item sits in the sidebar',
    m.profileNav !== null && m.profileNav.h > 0)
  check('no horizontal overflow at 1440', m.horizontalOverflow === false)
  check('no page errors', errors.length === 0, errors.slice(0, 2).join(' | '))
  await ctx.close()
}

// ---------- 1024 ----------
{
  const { ctx, page, errors } = await open('/matches', 1024, 800)
  const m = await page.evaluate(() => ({
    title: document.querySelector('.topbar-title')?.textContent,
    helperCount: document.querySelectorAll('.keyboard-help').length,
    overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
  }))
  check('1024: title updates per page', m.title === 'Saved issues', String(m.title))
  check('1024: shortcut hint not rendered outside Discover', m.helperCount === 0, `${m.helperCount}`)
  check('1024: no horizontal overflow', m.overflow === false)
  check('1024: no page errors', errors.length === 0, errors.slice(0, 2).join(' | '))
  await ctx.close()
}

// ---------- profile page ----------
{
  const { ctx, page, errors } = await open('/profile', 1440)
  await page.waitForSelector('.profile-layout')
  const m = await page.evaluate(() => ({
    title: document.querySelector('.topbar-title')?.textContent,
    heading: document.querySelector('.profile-account-name')?.textContent,
    login: document.querySelector('.profile-account-name')?.textContent,
    headerMeta: document.querySelector('.profile-header-meta')?.textContent ?? '',
    githubLink: document.querySelector('.profile-header-link')?.getAttribute('href'),
    percentages: [...document.querySelectorAll('.profile-language-value')].map((n) => n.textContent),
    hasSavedIntro: document.querySelectorAll('.saved-intro').length,
    cardOrder: [...document.querySelectorAll('.profile-layout .workspace-card h2')].map((n) => n.textContent),
    contributionsLink: document.querySelector('.profile-column .profile-card-link')?.getAttribute('href'),
    languages: [...document.querySelectorAll('.profile-language-name')].map((n) => n.textContent),
    activeNav: document.querySelector('.nav-item[aria-current="page"] span')?.textContent,
    hasSignOut: document.querySelectorAll('.sidebar-signout-button').length,
    facts: [...document.querySelectorAll('.profile-facts dt')].map((n) => n.textContent),
    factValues: [...document.querySelectorAll('.profile-facts dd')].map((n) => n.textContent),
    statLabels: [...document.querySelectorAll('.profile-stats-grid dt')].map((n) => n.textContent),
    statValues: [...document.querySelectorAll('.profile-stats-grid dd')].map((n) => n.textContent),
    rules: document.querySelectorAll('.profile-rules li').length,
    overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
  }))
  check('Profile: header title is Profile', m.title === 'Profile', String(m.title || m.heading))
  check('Profile: identity header replaces a duplicate page title',
    m.heading === 'moyohussein' && m.hasSavedIntro === 0, `${m.heading} / saved-intro=${m.hasSavedIntro}`)
  check('Profile: header meta summarises the account',
    /On GitHub since/.test(m.headerMeta) && /42 public repositories/.test(m.headerMeta) && /7 followers/.test(m.headerMeta),
    m.headerMeta)
  check('Profile: links out to the GitHub profile',
    m.githubLink === 'https://github.com/moyohussein', String(m.githubLink))
  check('Profile: language bars show percentages',
    m.percentages.join(',') === '100%,60%,30%', m.percentages.join(','))
  check('Profile: match inputs and activity lead, access and ranking follow',
    m.cardOrder.join('|') === 'What Kindred matches on|Your activity|Account & access|How issues are ranked',
    m.cardOrder.join('|'))
  check('Profile: activity card links into My contributions',
    m.contributionsLink === '/contributions', String(m.contributionsLink))
  check('Profile: shows the GitHub login', m.login === 'moyohussein', String(m.login))
  check('Profile: lists top languages from the profile API',
    m.languages.join(',') === 'TypeScript,Python,Go', m.languages.join(','))
  check('Profile: sidebar marks Profile as the current page',
    (m.activeNav ?? '').trim() === 'Profile', String(m.activeNav))
  check('Profile: shows GitHub account facts',
    m.facts.includes('Public repositories') && m.factValues.includes('42') && m.factValues.includes('7'),
    m.facts.join(','))
  check('Profile: shows "on GitHub since" from created_at',
    m.facts.includes('On GitHub since') && m.factValues.some((v) => /2016/.test(v)),
    m.factValues.join('|'))
  check('Profile: activity card lists the five counters',
    m.statLabels.join(',') === 'Saved,Tracked,In progress,Merged,Skipped', m.statLabels.join(','))
  check('Profile: activity counters show the real numbers',
    m.statValues.join(',') === '5,3,1,2,11', m.statValues.join(','))
  check('Profile: explains how issues are ranked', m.rules === 4, String(m.rules))
  check('Profile: sign out stays available', m.hasSignOut === 1)
  check('Profile: no horizontal overflow', m.overflow === false)
  check('Profile: no page errors', errors.length === 0, errors.slice(0, 2).join(' | '))
  await page.screenshot({ path: '/tmp/ui-profile.png', fullPage: false })
  await ctx.close()
}

// ---------- mobile ----------
{
  const { ctx, page, errors } = await open('/swipe', 390, 844)
  const before = await page.evaluate(() => ({
    avatar: document.querySelectorAll('.mobile-topbar [data-slot="avatar"]').length,
    overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
  }))
  check('mobile topbar carries the avatar', before.avatar === 1, `${before.avatar}`)
  check('mobile: no horizontal overflow', before.overflow === false)

  await page.getByRole('button', { name: /open navigation menu/i }).click()
  await page.waitForTimeout(350)
  const drawer = await page.evaluate(() => {
    const s = document.querySelector('.sidebar')
    const r = s.getBoundingClientRect()
    return {
      open: s.classList.contains('sidebar-open'),
      left: Math.round(r.left),
      panelVisible: document.querySelectorAll('.sidebar-account .nav-item').length === 1,
      signOutHeight: Math.round(document.querySelector('.sidebar-signout-button').getBoundingClientRect().height),
    }
  })
  check('mobile drawer opens flush to the left edge', drawer.open && drawer.left === 0, `left=${drawer.left}`)
  check('mobile drawer shows the Profile nav item', drawer.panelVisible === true)
  check('mobile drawer sign-out stays tappable', drawer.signOutHeight >= 32, `${drawer.signOutHeight}px`)
  check('mobile: no page errors', errors.length === 0, errors.slice(0, 2).join(' | '))
  await page.screenshot({ path: '/tmp/ui-sidebar-mobile.png', fullPage: false })
  await ctx.close()
}

await browser.close()
console.log(`\n${failures === 0 ? 'all checks passed' : failures + ' failed'}`)
process.exit(failures ? 1 : 0)
