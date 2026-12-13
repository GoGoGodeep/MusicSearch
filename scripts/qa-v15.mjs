/**
 * 第五轮改版回归（v15 收口）
 * ---------------------------------------------------------------
 * 运行：npm run build && node server/index.js，再 node scripts/qa-v15.mjs
 *
 * 覆盖：
 *   · 侧栏「发现 / 音乐库」两组连同底部入口整列水平居中，且再无「最近播放」
 *   · 歌单页只剩「我的歌单」：为你精选 / 风格探索 / 场景歌单 已删除
 *   · 相似音乐 / 编辑精选 移入首页，首页不再有 新面孔 / 小众 / 跨流派 / 最近常听
 *   · 歌单详情不再有「基于这个歌单，继续发现音乐」
 *   · 旧地址 #/recent 回落首页；个人中心与移动底栏都不再有最近播放
 *   · 控制台无未预期错误
 */
import puppeteer from 'puppeteer-core'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const OUT = path.resolve(__dirname, '..', 'design-screenshots', 'v15')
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
    const ok = typeof r === 'object' ? r.ok : r === true
    record(name, !!ok, typeof r === 'object' ? r.extra || '' : typeof r === 'string' ? r : '')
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
  defaultViewport: { width: 1440, height: 960, deviceScaleFactor: 1 },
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

/* 造一批真实收藏快照（点 6 个收藏），让「相似音乐」有种子；否则按证据规则隐藏 */
for (let i = 0; i < 6; i += 1) {
  const cover = await page.$(`.pickcard:nth-child(${i + 1}) .pickcard__cover`)
  if (!cover) break
  await cover.hover()
  await sleep(180)
  await page.evaluate((idx) => {
    document.querySelectorAll('.pickcard')[idx]?.querySelector('.iconbtn')?.click()
  }, i)
  await sleep(260)
}
/* 换一批才会重算歌单货架（批次冻结的设计） */
await page.evaluate(() => {
  const btn = [...document.querySelectorAll('.hero2__actions .btn')].find((n) => /换一批/.test(n.textContent || ''))
  btn?.click()
})
await sleep(3200)

/* ── 侧栏结构 ─────────────────────────────────── */

await check('侧栏只剩「发现 / 音乐库」两组，且无「最近播放」', async () => {
  const r = await page.evaluate(() => ({
    groups: [...document.querySelectorAll('.sidebar .nav__grouplabel')].map((n) => n.textContent.trim()),
    labels: [...document.querySelectorAll('.sidebar .nav__label')].map((n) => n.textContent.trim()),
  }))
  return {
    ok: r.groups.join('/') === '发现/音乐库' && !r.labels.some((l) => /最近播放/.test(l)),
    extra: `${r.groups.join(' / ')} · ${r.labels.join(' / ')}`,
  }
})

await check('侧栏导航整列水平居中（左右留白差 ≤ 2px）', async () => {
  const r = await page.evaluate(() => {
    const col = document.querySelector('.side__col').getBoundingClientRect()
    const sb = document.querySelector('.sidebar').getBoundingClientRect()
    return { l: col.left - sb.left, r: sb.right - col.right, w: col.width, sw: sb.width }
  })
  return {
    ok: Math.abs(r.l - r.r) <= 2 && r.w <= r.sw - 16,
    extra: `左 ${r.l.toFixed(1)} / 右 ${r.r.toFixed(1)} · 列宽 ${r.w.toFixed(0)} / 侧栏 ${r.sw.toFixed(0)}`,
  }
})

await check('分组标题「发现 / 音乐库」居中', async () => {
  const off = await page.evaluate(() => {
    const col = document.querySelector('.side__col').getBoundingClientRect()
    return [...document.querySelectorAll('.sidebar .nav__grouplabel')].map((n) => {
      const r = n.getBoundingClientRect()
      const textCenter = r.left + r.width / 2
      return Math.abs(textCenter - (col.left + col.width / 2))
    })
  })
  return { ok: off.every((d) => d <= 2), extra: off.map((d) => d.toFixed(1)).join(' / ') }
})

/* ── 首页区块 ─────────────────────────────────── */

const SECTION_BAD = /新面孔|小众|跨流派|最近常听|为你精选|风格探索|场景歌单/

await check('首页无 新面孔 / 小众 / 跨流派 / 最近常听', async () => {
  const titles = await page.$$eval('.section__title', (ns) => ns.map((n) => n.textContent.trim()))
  const bad = titles.filter((t) => SECTION_BAD.test(t))
  return { ok: bad.length === 0, extra: titles.join(' / ') }
})

await check('首页出现「相似音乐」与「编辑精选」歌单货架', async () => {
  const titles = await page.$$eval('.section__title', (ns) => ns.map((n) => n.textContent.trim()))
  const cards = await page.$$eval('.section .plcard', (ns) => ns.length)
  return {
    ok: titles.includes('相似音乐') && titles.includes('编辑精选') && cards >= 2,
    extra: `${titles.join(' / ')} · ${cards} 张歌单卡`,
  }
})

await check('首页首块仍是「为你推荐」6 张', async () => {
  const r = await page.evaluate(() => ({
    first: document.querySelector('.section__title')?.textContent.trim(),
    picks: document.querySelectorAll('.pickcard').length,
  }))
  return { ok: r.first === '为你推荐' && r.picks === 6, extra: `${r.first} · ${r.picks} 张` }
})
await page.screenshot({ path: path.join(OUT, 'home.png'), fullPage: false })

/* ── 批次稳定（v14 回归） ─────────────────────── */

await check('点歌曲卡片后当前批次不重排', async () => {
  const before = await page.$$eval('.pickcard__title', (ns) => ns.map((n) => n.textContent.trim()))
  await page.click('.pickcard__cover')
  await sleep(2500)
  const after = await page.$$eval('.pickcard__title', (ns) => ns.map((n) => n.textContent.trim()))
  return { ok: JSON.stringify(before) === JSON.stringify(after), extra: `${after.length} 张` }
})

/* ── 歌单页 ───────────────────────────────────── */

await page.goto(`${BASE}/#/playlists`, { waitUntil: 'networkidle2' })
await sleep(2000)
await check('歌单页只剩「我的歌单」，推荐集合已移出', async () => {
  const r = await page.evaluate(() => ({
    titles: [...document.querySelectorAll('.section__title')].map((n) => n.textContent.trim()),
    reco: document.querySelectorAll('.plcard').length,
    mine: document.querySelectorAll('.minecard').length,
  }))
  const hasMine = r.titles.includes('我的歌单')
  const bad = r.titles.filter((t) => /为你精选|风格探索|场景歌单|相似音乐|编辑精选/.test(t))
  return { ok: hasMine && r.reco === 0 && bad.length === 0, extra: `${r.titles.join(' / ')} · ${r.mine} 个我的歌单` }
})
await page.screenshot({ path: path.join(OUT, 'playlists.png'), fullPage: false })

/* ── 歌单详情：无「继续发现音乐」 ─────────────── */

await page.goto(`${BASE}/#/home`, { waitUntil: 'networkidle2' })
await sleep(6000)
await check('歌单详情不再有「基于这个歌单，继续发现音乐」', async () => {
  await page.evaluate(() => document.querySelector('.plcard')?.click())
  await sleep(2000)
  const r = await page.evaluate(() => ({
    hash: location.hash,
    hasBlock: /基于这个歌单/.test(document.body.innerText),
    rows: document.querySelectorAll('.row').length,
  }))
  return { ok: /#\/playlist\//.test(r.hash) && !r.hasBlock && r.rows > 0, extra: `${r.hash} · ${r.rows} 行` }
})
await page.screenshot({ path: path.join(OUT, 'playlist-detail.png'), fullPage: false })

/* ── 旧地址与个人中心 ─────────────────────────── */

await page.goto(`${BASE}/#/recent`, { waitUntil: 'networkidle2' })
await sleep(1500)
await check('旧「最近播放」地址回落到首页', async () => {
  const hero = await page.$('.hero2__title')
  const rows = await page.evaluate(() => document.querySelectorAll('.row').length)
  return { ok: !!hero && rows === 0, extra: '首页主视觉' }
})

await page.goto(`${BASE}/#/profile`, { waitUntil: 'networkidle2' })
await sleep(1500)
await check('个人中心无「最近播放」入口', async () => {
  const entries = await page.$$eval('.entrycard__name', (ns) => ns.map((n) => n.textContent.trim()))
  return { ok: !entries.some((e) => /最近播放/.test(e)), extra: entries.join(' / ') }
})

/* ── 移动端 ───────────────────────────────────── */

const mobile = await browser.newPage()
watch(mobile, 'mobile')
await mobile.setViewport({ width: 390, height: 844, deviceScaleFactor: 1, isMobile: true, hasTouch: true })
await mobile.evaluateOnNewDocument((seed) => {
  localStorage.setItem('echo.profile.v2', JSON.stringify(seed))
}, SEED_PROFILE)
await mobile.goto(`${BASE}/#/home`, { waitUntil: 'networkidle2' })
await sleep(6000)

await check('移动底栏四栏：首页 / 智能电台 / 歌单 / 我的', async () => {
  const labels = await mobile.$$eval('.mobilebar__item', (ns) => ns.map((n) => n.textContent.trim()))
  return {
    ok: labels.length === 4 && labels.join('/') === '首页/智能电台/歌单/我的',
    extra: labels.join(' / '),
  }
})

await check('移动端无横向溢出', async () => {
  const r = await mobile.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  return { ok: r <= 1, extra: `${r}px` }
})
await mobile.screenshot({ path: path.join(OUT, 'mobile-home.png'), fullPage: false })

/* ── 汇总 ─────────────────────────────────────── */

if (errors.length) {
  console.log('\n控制台错误：')
  errors.slice(0, 8).forEach((e) => console.log('  ' + e))
}
const failed = results.filter((r) => !r.ok)
record('控制台无未预期错误', errors.length === 0, errors.length ? `${errors.length} 条` : '')
console.log(`\n${results.length - failed.length}/${results.length} 项通过`)
fs.writeFileSync(path.join(OUT, 'qa-v15.json'), JSON.stringify(results, null, 2))
await browser.close()
process.exit(failed.length ? 1 : 0)
