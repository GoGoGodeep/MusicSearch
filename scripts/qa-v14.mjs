/**
 * 第四轮改版回归（v14 减法）
 * ---------------------------------------------------------------
 * 运行：npm run build && node server/index.js，再 node scripts/qa-v14.mjs
 *
 * 覆盖：
 *   · 侧栏与移动底栏不再有「音乐探索 / 关注歌手」
 *   · 首页只有「为你推荐」：无场景栏、无探索档位、无此刻心情、无猜你喜欢
 *   · 点击卡片 / 收藏 / 切主题后，推荐批次与播放进度都不重排、不重置
 *   · 智能电台只有「以此曲为起点」与「我的口味电台」
 *   · 顶栏搜索框水平居中且字号加大；侧栏导航字号加大
 *   · 控制台无未预期错误
 */
import puppeteer from 'puppeteer-core'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const OUT = path.resolve(__dirname, '..', 'design-screenshots', 'v14')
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

/* ── 导航结构 ─────────────────────────────────── */

await check('侧栏不再出现音乐探索 / 关注歌手', async () => {
  const labels = await page.$$eval('.sidebar .nav__label', (ns) => ns.map((n) => n.textContent))
  const bad = labels.filter((l) => /音乐探索|关注歌手/.test(l))
  return { ok: labels.length > 0 && bad.length === 0, extra: labels.join(' / ') }
})

await check('侧栏导航字号 ≥ 16px', async () => {
  const size = await page.$eval('.sidebar .nav__item', (n) => parseFloat(getComputedStyle(n).fontSize))
  return { ok: size >= 16, extra: `${size.toFixed(1)}px` }
})

await check('侧栏导航项高度 ≥ 44px', async () => {
  const h = await page.$eval('.sidebar .nav__item', (n) => n.getBoundingClientRect().height)
  return { ok: h >= 44, extra: `${h.toFixed(1)}px` }
})

/* ── 顶栏搜索：居中 ───────────────────────────── */

await check('顶栏搜索框水平居中', async () => {
  const r = await page.evaluate(() => {
    const bar = document.querySelector('.topbar').getBoundingClientRect()
    const box = document.querySelector('.topbar__search').getBoundingClientRect()
    return { center: box.left + box.width / 2, barCenter: bar.left + bar.width / 2, w: box.width, h: box.height }
  })
  return { ok: Math.abs(r.center - r.barCenter) < 3 && r.h >= 42, extra: `偏移 ${Math.abs(r.center - r.barCenter).toFixed(1)}px · ${r.w.toFixed(0)}×${r.h.toFixed(0)}` }
})

await check('顶栏搜索字号 ≥ 15px', async () => {
  const size = await page.$eval('.topbar__searchtext', (n) => parseFloat(getComputedStyle(n).fontSize))
  return { ok: size >= 15, extra: `${size.toFixed(1)}px` }
})

/* ── 首页只剩「为你推荐」 ─────────────────────── */

await check('首页无场景栏 / 探索档位 / 此刻心情', async () => {
  const counts = await page.evaluate(() => ({
    scenebar: document.querySelectorAll('.scenebar').length,
    explorectrl: document.querySelectorAll('.explorectrl').length,
    mood: document.querySelectorAll('.moodmenu').length,
  }))
  return { ok: !counts.scenebar && !counts.explorectrl && !counts.mood, extra: JSON.stringify(counts) }
})

await check('首页无「猜你喜欢」区块', async () => {
  const has = await page.evaluate(() =>
    [...document.querySelectorAll('.section__title')].some((n) => /猜你喜欢/.test(n.textContent || ''))
  )
  return { ok: !has }
})

await check('首页推荐区块标题为「为你推荐」', async () => {
  const titles = await page.$$eval('.section__title', (ns) => ns.map((n) => n.textContent.trim()))
  return { ok: titles[0] === '为你推荐', extra: titles.slice(0, 3).join(' / ') }
})

/* ── 批次稳定：点击不重排 ─────────────────────── */

const cards = () =>
  page.$$eval('.pickcard__title', (ns) => ns.map((n) => n.textContent.trim()))

const before = await cards()
await page.click('.pickcard__cover')
await sleep(3000)
await check('点歌曲卡片后列表不重排', async () => {
  const after = await cards()
  return { ok: JSON.stringify(after) === JSON.stringify(before), extra: `${after.length} 张` }
})

const t1 = await page.evaluate(() => window.__echo?.player?.getTime?.() ?? 0)
await page.click('button[aria-label="切换主题"]')
await sleep(900)
const t2 = await page.evaluate(() => window.__echo?.player?.getTime?.() ?? 0)
await check('切主题不重置播放进度', async () => ({ ok: t2 >= t1, extra: `${t1.toFixed(1)}s → ${t2.toFixed(1)}s` }))

await check('收藏按钮不改动当前批次', async () => {
  const b1 = await cards()
  await page.hover('.pickcard__cover')
  await sleep(300)
  const btn = await page.$('.pickcard .iconbtn')
  await btn.click()
  await sleep(1200)
  const b2 = await cards()
  return { ok: JSON.stringify(b1) === JSON.stringify(b2), extra: `${b2.length} 张` }
})

await check('当前播放曲目仍在原位且未被重载', async () => {
  const s = await page.evaluate(() => {
    const st = window.__echo?.player?.getSnapshot?.()
    return { playing: st?.playing, t: st?.current?.t, time: window.__echo?.player?.getTime?.() }
  })
  return { ok: s.playing && s.time > 1, extra: `${s.t} · ${s.time.toFixed(1)}s` }
})

await check('换一批会生成新批次', async () => {
  const b1 = await cards()
  await page.evaluate(() => {
    const btn = [...document.querySelectorAll('.hero2__actions .btn')].find((n) => /换一批/.test(n.textContent || ''))
    btn?.click()
  })
  await sleep(1500)
  const b2 = await cards()
  return { ok: JSON.stringify(b1) !== JSON.stringify(b2), extra: `${b1[0]} → ${b2[0]}` }
})

await page.screenshot({ path: path.join(OUT, 'home.png'), fullPage: false })

/* ── 智能电台：只剩两条队列 ───────────────────── */

await page.goto(`${BASE}/#/radio`, { waitUntil: 'networkidle2' })
await sleep(2500)
await check('智能电台只剩两条队列', async () => {
  const titles = await page.$$eval('.radiocard__title', (ns) => ns.map((n) => n.textContent.trim()))
  const ok = titles.length <= 2 && titles.every((t) => /以此曲为起点|我的口味电台/.test(t))
  return { ok, extra: titles.join(' / ') || '（未播放时只有我的口味电台）' }
})
await page.screenshot({ path: path.join(OUT, 'radio.png'), fullPage: false })

/* ── 个人中心无关注歌手 ───────────────────────── */

await page.goto(`${BASE}/#/profile`, { waitUntil: 'networkidle2' })
await sleep(1500)
await check('个人中心无关注歌手入口', async () => {
  const text = await page.$eval('.view__inner', (n) => n.innerText)
  return { ok: !/关注歌手/.test(text) }
})

/* ── 偏好向导只有四步 ─────────────────────────── */

await page.goto(`${BASE}/#/prefs?edit=1`, { waitUntil: 'networkidle2' })
await sleep(1500)
await check('偏好向导整合为四步', async () => {
  const n = await page.$$eval('.prefwizard__step', (ns) => ns.length)
  const kicker = await page.$eval('.prefwizard__kicker', (x) => x.textContent || '')
  return { ok: n === 4 && /共 4 步/.test(kicker), extra: kicker.trim() }
})
await page.screenshot({ path: path.join(OUT, 'prefs.png'), fullPage: false })

/* ── 移动端 ───────────────────────────────────── */

const mobile = await browser.newPage()
watch(mobile, 'mobile')
await mobile.setViewport({ width: 390, height: 844, deviceScaleFactor: 1, isMobile: true, hasTouch: true })
await mobile.evaluateOnNewDocument((seed) => {
  localStorage.setItem('echo.profile.v2', JSON.stringify(seed))
}, SEED_PROFILE)
await mobile.goto(`${BASE}/#/home`, { waitUntil: 'networkidle2' })
await sleep(6000)

await check('移动底栏四栏且无探索', async () => {
  const labels = await mobile.$$eval('.mobilebar__item', (ns) => ns.map((n) => n.textContent.trim()))
  return { ok: labels.length === 4 && !labels.includes('探索'), extra: labels.join(' / ') }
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
fs.writeFileSync(path.join(OUT, 'qa-v14.json'), JSON.stringify(results, null, 2))
await browser.close()
process.exit(failed.length ? 1 : 0)
