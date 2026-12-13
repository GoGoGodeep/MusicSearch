/**
 * v16 视觉核对：截取首页（顶部 / 歌单货架）、侧栏 Dock 磁贴、曲目菜单底部长相
 * 运行：npm run build && node server/index.js，再 node scripts/shot-v16.mjs
 */
import puppeteer from 'puppeteer-core'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const OUT = path.resolve(__dirname, '..', 'design-screenshots', 'v16')
const CHROME = process.env.CHROME || '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'
const BASE = process.env.BASE || 'http://localhost:3000'
fs.mkdirSync(OUT, { recursive: true })

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  args: ['--no-sandbox', '--window-size=1440,900'],
})
const page = await browser.newPage()
await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 })
page.on('console', (m) => {
  if (m.type() === 'error' && !/net::|Failed to load resource/.test(m.text())) console.log('  [console]', m.text())
})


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

await page.evaluateOnNewDocument((seed) => {
  localStorage.setItem('echo.profile.v2', JSON.stringify(seed))
}, SEED_PROFILE)

await page.goto(`${BASE}/#/home`, { waitUntil: 'networkidle2' })
await sleep(6500)

// 造 6 个收藏，让「相似音乐」有种子；再换一批触发货架重算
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

await page.screenshot({ path: path.join(OUT, 'home-top.png') })

// 侧栏整列
const side = await page.$('.sidebar')
if (side) await side.screenshot({ path: path.join(OUT, 'sidebar.png') })

// 滚到歌单货架
const shelf = await page.$('.shelf--wide')
if (shelf) {
  await page.evaluate((el) => el.scrollIntoView({ block: 'center' }), shelf)
  await sleep(800)
  await page.screenshot({ path: path.join(OUT, 'shelves.png') })
  const info = await page.evaluate(() => {
    const cards = [...document.querySelectorAll('.shelf--wide .plcard')]
    return {
      count: cards.length,
      widths: cards.slice(0, 4).map((c) => Math.round(c.getBoundingClientRect().width)),
      acts: document.querySelectorAll('.plcard__act').length,
      descs: [...document.querySelectorAll('.section__desc')].map((n) => n.textContent.trim()),
      titles: [...document.querySelectorAll('.section__title')].map((n) => n.textContent.trim()),
    }
  })
  console.log('货架：', JSON.stringify(info))
}

// 曲目菜单：从播放栏右下角的「更多」打开，检查是否完整可见
await page.evaluate(() => window.scrollTo(0, 0))
await sleep(300)
await page.click('.pickcard__cover')
await sleep(2500)
const more = await page.$('.playerbar [aria-label="更多"]')
if (more) {
  await more.click()
  await sleep(500)
  const r = await page.evaluate(() => {
    const m = document.querySelector('.menu')
    if (!m) return null
    const b = m.getBoundingClientRect()
    return {
      top: Math.round(b.top),
      bottom: Math.round(b.bottom),
      vh: window.innerHeight,
      scroll: m.scrollHeight > m.clientHeight,
      items: [...m.querySelectorAll('.menu__item')].map((n) => n.textContent.trim()),
    }
  })
  console.log('菜单：', JSON.stringify(r))
  await page.screenshot({ path: path.join(OUT, 'menu.png') })
}

await browser.close()
console.log('截图输出：', OUT)
