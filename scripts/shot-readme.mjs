/**
 * README 配图：桌面浅色 / 深色首页、AI 搜索结果、移动端首页
 * 运行：npm run build && node server/index.js，再 node scripts/shot-readme.mjs
 * 产出 design-screenshots/v16/readme-*.png（README 直接引用相对路径）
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

const PROFILE = {
  version: 2,
  taste: {
    e: 0.52, v: 0.5, a: 0.48, d: 0.5, spread: 0.3,
    genres: { 华语流行: 0.6, 爵士: 0.3 }, artists: {}, langs: {}, eras: {},
    prefs: { mainstream: 0.5, novelty: 0.5, spread: 0.3 },
  },
  liked: [], disliked: [], playCount: {}, events: [], recent: [], likedTracks: [],
  onboarded: true, createdAt: 1750000000000, updatedAt: 1750000000000,
  seeds: { genres: [], moods: [] }, seedPrefs: {}, prefs: null,
  softDown: { genres: {}, artists: {}, tags: {}, at: 0 },
}

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required', '--mute-audio'],
})

async function open(width, height) {
  const page = await browser.newPage()
  await page.setViewport({ width, height, deviceScaleFactor: 2 })
  // 清掉 IndexedDB 曲库缓存：缓存命中时页面会挂「后台校验中」提示条，不适合当配图
  const client = await page.createCDPSession()
  await client.send('Storage.clearDataForOrigin', { origin: BASE, storageTypes: 'indexeddb' })
  await page.evaluateOnNewDocument((seed) => {
    localStorage.setItem('echo.profile.v2', JSON.stringify(seed))
  }, PROFILE)
  page.on('pageerror', (e) => console.log('  [pageerror]', e.message))
  return page
}

/** 等「本地缓存曲库校验中」的瞬态提示消失，避免截图带上启动态 */
async function waitQuiet(page, timeout = 20000) {
  await page
    .waitForFunction(() => !document.querySelector('.offline-note'), { timeout, polling: 300 })
    .catch(() => console.log('  [warn] 曲库提示未消失，仍按当前状态截图'))
  await sleep(400)
}

async function ensureTheme(page, want) {
  const now = await page.evaluate(() => document.documentElement.dataset.theme)
  if (now === want) return true
  const btn = await page.$('button[aria-label="切换主题"]')
  if (!btn) return false
  await btn.click()
  await sleep(700)
  return (await page.evaluate(() => document.documentElement.dataset.theme)) === want
}

// ---- 1. 桌面浅色首页 ----
const page = await open(1440, 900)
await page.goto(`${BASE}/#/home`, { waitUntil: 'networkidle2' })
await sleep(6500)
await waitQuiet(page)
await ensureTheme(page, 'light')
// 收藏前 6 张，让「相似音乐」货架有种子卡
for (let i = 0; i < 6; i += 1) {
  const cover = await page.$(`.pickcard:nth-child(${i + 1}) .pickcard__cover`)
  if (!cover) break
  await cover.hover()
  await sleep(150)
  await page.evaluate((idx) => {
    document.querySelectorAll('.pickcard')[idx]?.querySelector('.iconbtn')?.click()
  }, i)
  await sleep(220)
}
await page.evaluate(() => {
  const btn = [...document.querySelectorAll('.hero2__actions .btn')].find((n) => /换一批/.test(n.textContent || ''))
  btn?.click()
})
await sleep(3600)
await page.screenshot({ path: path.join(OUT, 'readme-home-light.png') })
console.log('✓ readme-home-light.png')

// ---- 2. 桌面深色首页 ----
await ensureTheme(page, 'dark')
await sleep(900)
await page.screenshot({ path: path.join(OUT, 'readme-home-dark.png') })
console.log('✓ readme-home-dark.png')
await page.close()

// ---- 3. AI 搜索结果 ----
const ai = await open(1440, 900)
await ai.goto(`${BASE}/#/ai`, { waitUntil: 'networkidle2' })
await sleep(6000)
await waitQuiet(ai)
await ensureTheme(ai, 'light')
const box = await ai.$('input[aria-label="用自然语言描述想听的音乐"]')
if (box) {
  await box.click()
  await box.type('深夜开车，孤独但不要太悲伤，华语男声', { delay: 18 })
  await ai.keyboard.press('Enter')
  await sleep(4200)
} else {
  console.log('  [warn] 未找到 AI 输入框')
}
await ai.screenshot({ path: path.join(OUT, 'readme-ai-search.png') })
const aiInfo = await ai.evaluate(() => ({
  chips: [...document.querySelectorAll('.ai__chip, .filterchip, .chip')].map((n) => n.textContent.trim()).slice(0, 12),
  results: document.querySelectorAll('.pickcard, .row').length,
  title: document.querySelector('.pagehead__title')?.textContent?.trim(),
}))
console.log('AI 页：', JSON.stringify(aiInfo))
console.log('✓ readme-ai-search.png')
await ai.close()

// ---- 4. 移动端首页 ----
const mob = await open(390, 844)
await mob.goto(`${BASE}/#/home`, { waitUntil: 'networkidle2' })
await sleep(6500)
await waitQuiet(mob)
await ensureTheme(mob, 'light')
await mob.screenshot({ path: path.join(OUT, 'readme-mobile.png') })
console.log('✓ readme-mobile.png')
await mob.close()

await browser.close()
console.log('输出目录：', OUT)
