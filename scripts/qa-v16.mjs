/**
 * 第六轮改版回归（v16 收口）
 * ---------------------------------------------------------------
 * 运行：npm run build && node server/index.js，再 node scripts/qa-v16.mjs
 *
 * 覆盖本轮六项改动：
 *   1. 编辑精选删除「2005 年以前」，旧 id 打开回落「未找到」
 *   2. 曲目菜单按实测高度夹取落点，最底部条目在视窗内可达
 *   3. 菜单新增「不喜欢这首歌」（靠近收藏，不再埋在末尾）
 *   4. 歌单卡放大到 ≥300px，正文无「收藏 / 查看详情」文字按钮，收藏收进封面圆钮
 *   5. 首页区块标题下不再有说明小字
 *   6. 侧栏导航为图标在上、文字在下的单列磁贴
 */
import puppeteer from 'puppeteer-core'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const OUT = path.resolve(__dirname, '..', 'design-screenshots', 'v16')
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
  seedPrefs: {},
  prefs: null,
  softDown: { genres: {}, artists: {}, tags: {}, at: 0 },
}

const browser = await puppeteer.launch({
  executablePath: EDGE,
  headless: 'new',
  args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required', '--mute-audio'],
  defaultViewport: { width: 1440, height: 900, deviceScaleFactor: 1 },
})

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

const page = await browser.newPage()
watch(page, 'desktop')
await page.evaluateOnNewDocument((seed) => {
  localStorage.setItem('echo.profile.v2', JSON.stringify(seed))
}, SEED_PROFILE)
await page.goto(`${BASE}/#/home`, { waitUntil: 'networkidle2' })
await sleep(6500)

/* 造一批收藏，让「相似音乐」有种子；再换一批触发货架重算 */
for (let i = 0; i < 6; i += 1) {
  const cover = await page.$(`.pickcard:nth-child(${i + 1}) .pickcard__cover`)
  if (!cover) break
  await cover.hover()
  await sleep(160)
  await page.evaluate((idx) => {
    document.querySelectorAll('.pickcard')[idx]?.querySelector('.iconbtn')?.click()
  }, i)
  await sleep(240)
}
await page.evaluate(() => {
  const btn = [...document.querySelectorAll('.hero2__actions .btn')].find((n) => /换一批/.test(n.textContent || ''))
  btn?.click()
})
await sleep(3200)

/* ── 1. 编辑精选不含「2005 年以前」 ───────────── */

await check('编辑精选只剩热榜 / 新发行 / 低频好曲，无「2005 年以前」', async () => {
  const names = await page.evaluate(() => {
    const sections = [...document.querySelectorAll('.section')]
    const sec = sections.find((s) => s.querySelector('.section__title')?.textContent.trim() === '编辑精选')
    return sec ? [...sec.querySelectorAll('.plcard__name')].map((n) => n.textContent.trim()) : []
  })
  return {
    ok: names.length > 0 && !names.some((n) => /2005/.test(n)),
    extra: names.join(' / ') || '未找到编辑精选',
  }
})

await page.goto(`${BASE}/#/playlist/ed-classic`, { waitUntil: 'networkidle2' })
await sleep(2500)
await check('旧「2005 年以前」详情地址不再出内容（空状态）', async () => {
  const r = await page.evaluate(() => ({
    // 该 id 已不在编辑精选里：要么「未找到该歌单」，要么按「样本不足」空状态处理
    empty: /未找到该歌单|没有足够样本/.test(document.body.innerText),
    rows: document.querySelectorAll('.row').length,
    has2005: document.body.innerText.includes('2005'),
  }))
  return { ok: r.empty && r.rows === 0 && !r.has2005, extra: `${r.rows} 行` }
})

await page.goto(`${BASE}/#/home`, { waitUntil: 'networkidle2' })
await sleep(5000)

/* ── 5. 区块标题下无说明小字 ─────────────────── */

await check('首页区块标题下没有说明小字', async () => {
  const r = await page.evaluate(() => ({
    descs: [...document.querySelectorAll('.section__desc')].map((n) => n.textContent.trim()),
    titles: [...document.querySelectorAll('.section__title')].map((n) => n.textContent.trim()),
  }))
  return { ok: r.descs.length === 0, extra: `${r.titles.length} 个区块 / 说明 ${r.descs.length} 条` }
})

/* ── 4. 歌单卡放大、去掉文字按钮 ─────────────── */

await check('歌单卡宽度 ≥300px，正文无「收藏 / 查看详情」', async () => {
  const r = await page.evaluate(() => {
    const cards = [...document.querySelectorAll('.shelf--wide .plcard')]
    return {
      n: cards.length,
      minW: cards.length ? Math.min(...cards.map((c) => Math.round(c.getBoundingClientRect().width))) : 0,
      acts: document.querySelectorAll('.plcard__act').length,
      text: cards.some((c) => /查看详情|已收藏/.test(c.innerText)),
    }
  })
  return { ok: r.n > 0 && r.minW >= 300 && r.acts === 0 && !r.text, extra: `${r.n} 张 · 最窄 ${r.minW}px` }
})

await check('封面左下角仍有收藏圆钮（悬停可见）', async () => {
  const card = await page.$('.shelf--wide .plcard')
  if (!card) return { ok: false, extra: '无歌单卡' }
  await page.evaluate((el) => el.scrollIntoView({ block: 'center' }), card)
  await sleep(500)
  await page.hover('.shelf--wide .plcard')
  await sleep(450)
  const r = await page.evaluate(() => {
    const b = document.querySelector('.shelf--wide .plcard .plcard__save')
    if (!b) return { ok: false }
    const s = getComputedStyle(b)
    const rect = b.getBoundingClientRect()
    const card = document.querySelector('.shelf--wide .plcard').getBoundingClientRect()
    return {
      ok: Number(s.opacity) === 1 && Math.round(rect.left - card.left) < 30,
      opacity: s.opacity,
      size: Math.round(rect.width),
    }
  })
  return { ok: r.ok, extra: `opacity ${r.opacity} · ${r.size}px` }
})
await page.screenshot({ path: path.join(OUT, 'qa-shelves.png'), fullPage: false })

/* ── 2 + 3. 曲目菜单：位置与「不喜欢这首歌」 ─── */

await page.evaluate(() => window.scrollTo(0, 0))
await sleep(300)
await page.evaluate(() => document.querySelector('.pickcard__cover')?.click())
await sleep(2200)

await check('菜单含「不喜欢这首歌」，且不再有旧文案', async () => {
  await page.evaluate(() => document.querySelector('.pickcard__actions .iconbtn[aria-label="更多操作"]')?.click())
  await sleep(400)
  const items = await page.$$eval('.menu__item', (ns) => ns.map((n) => n.textContent.trim()))
  return {
    ok: items.some((t) => t.includes('不喜欢这首歌')) && !items.some((t) => t.includes('不喜欢此曲目')),
    extra: `${items.length} 项`,
  }
})

await check('菜单底部不越出视窗，最后一项可点', async () => {
  const r = await page.evaluate(() => {
    const m = document.querySelector('.menu')
    if (!m) return { ok: false }
    const b = m.getBoundingClientRect()
    const last = [...m.querySelectorAll('.menu__item')].pop()
    const lb = last.getBoundingClientRect()
    return {
      ok: b.bottom <= window.innerHeight - 4 && lb.bottom <= window.innerHeight - 4 && b.top >= 0,
      bottom: Math.round(b.bottom),
      vh: window.innerHeight,
      last: last.textContent.trim(),
    }
  })
  return { ok: r.ok, extra: `底 ${r.bottom}/${r.vh} · 末项「${r.last}」` }
})
await page.screenshot({ path: path.join(OUT, 'qa-menu.png'), fullPage: false })
await page.keyboard.press('Escape')
await sleep(300)

/* ── 6. 侧栏磁贴 ─────────────────────────────── */

await check('侧栏导航为图标在上、文字在下的单列磁贴', async () => {
  const r = await page.evaluate(() => {
    const items = [...document.querySelectorAll('.sidebar .nav .nav__item')]
    const tiles = items.map((it) => {
      const icon = it.querySelector('svg')?.getBoundingClientRect()
      const label = it.querySelector('.nav__label')?.getBoundingClientRect()
      const box = it.getBoundingClientRect()
      return {
        stacked: !!icon && !!label && icon.bottom <= label.top + 1,
        centered: !!icon && Math.abs(icon.left + icon.width / 2 - (box.left + box.width / 2)) <= 2,
        left: Math.round(box.left),
        top: Math.round(box.top),
      }
    })
    const rows = new Map()
    tiles.forEach((t) => rows.set(t.top, (rows.get(t.top) || 0) + 1))
    return { tiles, perRow: Math.max(...rows.values()), firstLeft: tiles[0]?.left }
  })
  return {
    ok: r.tiles.length >= 5 && r.perRow === 1 && r.tiles.every((t) => t.stacked && t.centered),
    extra: `${r.tiles.length} 项 · 每行 ${r.perRow} 个`,
  }
})
await page.screenshot({ path: path.join(OUT, 'qa-sidebar.png'), fullPage: false })

/* ── 小视窗下的菜单 ──────────────────────── */

const small = await browser.newPage()
watch(small, 'small')
await small.setViewport({ width: 1280, height: 700, deviceScaleFactor: 1 })
await small.evaluateOnNewDocument((seed) => {
  localStorage.setItem('echo.profile.v2', JSON.stringify(seed))
}, SEED_PROFILE)
await small.goto(`${BASE}/#/home`, { waitUntil: 'networkidle2' })
await sleep(5500)
await small.evaluate(() => document.querySelector('.pickcard__cover')?.click())
await sleep(2000)
await small.evaluate(() => document.querySelector('.playerbar [aria-label="更多"]')?.click())
await sleep(450)
await check('700px 高视窗：菜单收口在视窗内并可滚动到底', async () => {
  const r = await small.evaluate(() => {
    const m = document.querySelector('.menu')
    if (!m) return { ok: false }
    const b = m.getBoundingClientRect()
    m.scrollTop = m.scrollHeight
    const last = [...m.querySelectorAll('.menu__item')].pop().getBoundingClientRect()
    return {
      ok: b.top >= 0 && b.bottom <= window.innerHeight - 4 && last.bottom <= window.innerHeight - 4,
      top: Math.round(b.top),
      bottom: Math.round(b.bottom),
      vh: window.innerHeight,
    }
  })
  return { ok: r.ok, extra: `${r.top}–${r.bottom} / ${r.vh}` }
})
await small.screenshot({ path: path.join(OUT, 'qa-menu-small.png'), fullPage: false })

/* ── 汇总 ─────────────────────────────────────── */

if (errors.length) {
  console.log('\n控制台错误：')
  errors.slice(0, 8).forEach((e) => console.log('  ' + e))
}
record('控制台无未预期错误', errors.length === 0, errors.length ? `${errors.length} 条` : '')
const failed = results.filter((r) => !r.ok)
console.log(`\n${results.length - failed.length}/${results.length} 项通过`)
fs.writeFileSync(path.join(OUT, 'qa-v16.json'), JSON.stringify(results, null, 2))
await browser.close()
process.exit(failed.length ? 1 : 0)
