/**
 * 第七轮改版回归（v17）：移动端底栏五栏 + 触控按压反馈
 * ---------------------------------------------------------------
 * 运行：npm run build && node server/index.js，再 npm run qa:ui
 *
 * 覆盖本轮改动：
 *   1. 底栏五栏，听感画像固定在正中（第三栏）
 *   2. 点「歌单」后歌单栏变为强调色（不再错误高亮「我的」），
 *      点「听感画像」后画像栏高亮，歌单详情仍归到歌单栏
 *   3. 歌单卡片按压时有明确的强调色反馈
 */
import puppeteer from 'puppeteer-core'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const OUT = path.resolve(__dirname, '..', 'design-screenshots', 'v17')
const EDGE = process.env.CHROME || '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'
const BASE = process.env.BASE || 'http://localhost:3000'
fs.mkdirSync(OUT, { recursive: true })

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const results = []
function record(name, ok, extra = '') {
  results.push({ name, ok, extra })
  console.log(`${ok ? '✓' : '✗'} ${name}${extra ? ' — ' + extra : ''}`)
}
async function check(name, fn) {
  try {
    const r = await fn()
    record(name, !!r.ok, r.extra || '')
  } catch (e) {
    record(name, false, e.message)
  }
}

const SEED_PROFILE = {
  version: 2,
  taste: {
    e: 0.52, v: 0.5, a: 0.48, d: 0.5, spread: 0.3,
    genres: { 华语流行: 0.6, 爵士: 0.3 }, artists: {}, langs: {}, eras: {},
    prefs: { mainstream: 0.5, novelty: 0.5, spread: 0.3 },
  },
  liked: [], disliked: [], playCount: {}, events: [], recent: [], likedTracks: [],
  onboarded: true, createdAt: 1750000000000, updatedAt: 1750000000000,
  seeds: { genres: [], moods: [] },
  seedPrefs: {}, prefs: null,
  softDown: { genres: {}, artists: {}, tags: {}, at: 0 },
}
const SEED_USER = {
  playlists: [
    { id: 'qa-pl-1', name: '测试歌单', desc: '按压反馈验证', tracks: [], createdAt: 1750000000000, updatedAt: 1750000000000 },
  ],
  savedAlbums: [], followed: [], downloads: [], history: [], blockedArtists: [],
  settings: { theme: 'light', accent: 'magenta' },
}

const errors = []
function watch(page, tag) {
  page.on('console', (m) => {
    if (m.type() !== 'error') return
    const text = m.text()
    const url = m.location?.()?.url || ''
    if (/Failed to load resource: net::/.test(text)) return
    if (/status of (502|503|504)/.test(text) && /\/api\/lyrics|mzstatic|apple\.com/.test(url)) return
    errors.push(`[${tag}] console: ${text} @ ${url}`)
  })
  page.on('pageerror', (e) => errors.push(`[${tag}] pageerror: ${e.message}`))
}

const browser = await puppeteer.launch({
  executablePath: EDGE,
  headless: 'new',
  args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required', '--mute-audio'],
  defaultViewport: { width: 390, height: 844, deviceScaleFactor: 1 },
})
const mobile = await browser.newPage()
watch(mobile, 'mobile')
await mobile.setViewport({ width: 390, height: 844, deviceScaleFactor: 1, isMobile: true, hasTouch: true })
await mobile.evaluateOnNewDocument((profile, user) => {
  localStorage.setItem('echo.profile.v2', JSON.stringify(profile))
  localStorage.setItem('echo.user.v1', JSON.stringify(user))
}, SEED_PROFILE, SEED_USER)
await mobile.goto(`${BASE}/#/home`, { waitUntil: 'networkidle2' })
await sleep(6000)

const tabInfo = () => mobile.evaluate(() => {
  const probe = document.createElement('span')
  probe.style.color = 'var(--accent)'
  document.body.appendChild(probe)
  const accent = getComputedStyle(probe).color
  probe.remove()
  return {
    labels: [...document.querySelectorAll('.mobilebar__item')].map((n) => (n.textContent || '').trim()),
    on: [...document.querySelectorAll('.mobilebar__item')]
      .filter((n) => n.classList.contains('mobilebar__item--on'))
      .map((n) => (n.textContent || '').trim()),
    onColor: getComputedStyle(document.querySelector('.mobilebar__item--on') || document.body).color,
    accent,
    columns: getComputedStyle(document.querySelector('.mobilebar__items')).gridTemplateColumns.split(' ').length,
    centerLabel: (document.querySelectorAll('.mobilebar__item')[2]?.textContent || '').trim(),
    centerX: (() => {
      const n = document.querySelectorAll('.mobilebar__item')[2]
      if (!n) return -1
      const b = n.getBoundingClientRect()
      return Math.round((b.left + b.right) / 2)
    })(),
    viewportCenter: Math.round(window.innerWidth / 2),
    overflow: document.documentElement.scrollWidth - window.innerWidth,
  }
})

/* ── 1. 底栏结构与正中位置 ─────────────────────────── */

await check('移动底栏五栏：首页 / 智能电台 / 听感画像 / 歌单 / 我的', async () => {
  const r = await tabInfo()
  return { ok: r.labels.length === 5 && r.labels.join('/') === '首页/智能电台/听感画像/歌单/我的', extra: r.labels.join(' / ') }
})
await check('听感画像为第三栏且水平位于底栏正中', async () => {
  const r = await tabInfo()
  return { ok: r.centerLabel === '听感画像' && Math.abs(r.centerX - r.viewportCenter) <= 1 && r.columns === 5,
    extra: `中心 x=${r.centerX} / 视窗 x=${r.viewportCenter}，${r.columns} 列` }
})
await check('首页：首页栏为强调色高亮', async () => {
  const r = await tabInfo()
  return { ok: r.on.length === 1 && r.on[0] === '首页' && r.onColor === r.accent, extra: `${r.on.join(',')} ${r.onColor}` }
})
await check('移动端无横向溢出', async () => {
  const r = await tabInfo()
  return { ok: r.overflow <= 1, extra: `${r.overflow}px` }
})
await mobile.screenshot({ path: path.join(OUT, 'mobile-home.png'), fullPage: false })

/* ── 2. 点击歌单后的高亮 ─────────────────────────────── */

await mobile.evaluate(() => {
  [...document.querySelectorAll('.mobilebar__item')].find((n) => n.textContent.trim() === '歌单')?.click()
})
await sleep(1200)
await check('点「歌单」后进入歌单页，且只有歌单栏变强调色', async () => {
  const r = await tabInfo()
  const hash = await mobile.evaluate(() => location.hash)
  return { ok: hash === '#/playlists' && r.on.length === 1 && r.on[0] === '歌单' && r.onColor === r.accent,
    extra: `${hash} → 高亮 ${r.on.join(',') || '无'} ${r.onColor} / 期望 ${r.accent}` }
})
await mobile.screenshot({ path: path.join(OUT, 'mobile-playlists.png'), fullPage: false })

await check('歌单详情页仍高亮「歌单」栏', async () => {
  await mobile.evaluate(() => document.querySelector('.minecard')?.click())
  await sleep(1200)
  const r = await tabInfo()
  const hash = await mobile.evaluate(() => location.hash)
  return { ok: hash.startsWith('#/playlist/') && r.on.length === 1 && r.on[0] === '歌单', extra: `${hash} → ${r.on.join(',') || '无'}` }
})

/* ── 3. 点画像后的高亮与页面 ─────────────────────────── */

await mobile.evaluate(() => {
  [...document.querySelectorAll('.mobilebar__item')].find((n) => n.textContent.trim() === '听感画像')?.click()
})
await sleep(2200)
await check('点「听感画像」进入画像页，且画像栏高亮', async () => {
  const r = await tabInfo()
  const hash = await mobile.evaluate(() => location.hash)
  const title = await mobile.evaluate(() => document.querySelector('.pagehead__title')?.textContent.trim() || '')
  return { ok: hash === '#/persona' && r.on.length === 1 && r.on[0] === '听感画像' && title.includes('听感画像'),
    extra: `${hash} / ${title} → ${r.on.join(',') || '无'}` }
})
await mobile.screenshot({ path: path.join(OUT, 'mobile-persona.png'), fullPage: false })

/* ── 4. 歌单卡片按压变色 ─────────────────────────────── */

await mobile.goto(`${BASE}/#/playlists`, { waitUntil: 'networkidle2' })
await sleep(2500)
await check('歌单卡片按压时背景与边框切到强调色', async () => {
  const before = await mobile.evaluate(() => {
    const n = document.querySelector('.minecard')
    if (!n) return null
    const s = getComputedStyle(n)
    return { bg: s.backgroundColor, border: s.borderTopColor }
  })
  if (!before) return { ok: false, extra: '未找到歌单卡片' }
  const cdp = await mobile.createCDPSession()
  await cdp.send('DOM.enable')
  await cdp.send('CSS.enable')
  const { root } = await cdp.send('DOM.getDocument')
  const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: '.minecard' })
  await cdp.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: ['active'] })
  await sleep(250)
  const after = await mobile.evaluate(() => {
    const s = getComputedStyle(document.querySelector('.minecard'))
    const probe = document.createElement('span')
    probe.style.color = 'var(--accent)'
    document.body.appendChild(probe)
    const accent = getComputedStyle(probe).color
    probe.remove()
    return { bg: s.backgroundColor, border: s.borderTopColor, text: getComputedStyle(document.querySelector('.minecard__name')).color, accent }
  })
  await cdp.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: [] })
  await cdp.detach()
  return {
    ok: after.bg !== before.bg && after.border === after.accent && after.text === after.accent,
    extra: `底 ${before.bg} → ${after.bg}，边框 ${after.border}，文字 ${after.text}`,
  }
})
await check('底部栏按压同样给出强调色反馈', async () => {
  const cdp = await mobile.createCDPSession()
  await cdp.send('DOM.enable')
  await cdp.send('CSS.enable')
  const { root } = await cdp.send('DOM.getDocument')
  const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: '.mobilebar__item:nth-child(3)' })
  await cdp.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: ['active'] })
  await sleep(200)
  const r = await mobile.evaluate(() => {
    const n = document.querySelectorAll('.mobilebar__item')[2]
    const s = getComputedStyle(n)
    const probe = document.createElement('span')
    probe.style.color = 'var(--accent)'
    document.body.appendChild(probe)
    const accent = getComputedStyle(probe).color
    probe.remove()
    return { color: s.color, bg: s.backgroundColor, accent }
  })
  await cdp.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: [] })
  await cdp.detach()
  return { ok: r.color === r.accent && r.bg !== 'rgba(0, 0, 0, 0)', extra: `文字 ${r.color} / 底 ${r.bg}` }
})

/* ── 汇总 ────────────────────────────────────────────── */

if (errors.length) {
  console.log('\n控制台错误：')
  errors.slice(0, 8).forEach((e) => console.log('  ' + e))
}
record('控制台无未预期错误', errors.length === 0, errors.length ? `${errors.length} 条` : '')
const failed = results.filter((r) => !r.ok)
console.log(`\n${results.length - failed.length}/${results.length} 项通过`)
fs.writeFileSync(path.join(OUT, 'qa-v17.json'), JSON.stringify(results, null, 2))
await browser.close()
process.exit(failed.length ? 1 : 0)
