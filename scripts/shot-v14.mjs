/**
 * v14 截图基线
 * ---------------------------------------------------------------
 * 运行：npm run build && node server/index.js，再 npm run shots:v14
 * 产出 design-screenshots/v14：浅色 / 深色首页与电台、移动端首页与我的。
 * 截图前注入一份已完成引导的档案，避免每次都停在欢迎页。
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
  executablePath: EDGE,
  headless: 'new',
  args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required', '--mute-audio'],
})

async function open(width, height, theme) {
  const page = await browser.newPage()
  await page.setViewport({ width, height, deviceScaleFactor: 1 })
  await page.evaluateOnNewDocument(
    (seed, t) => {
      localStorage.setItem('echo.profile.v2', JSON.stringify(seed))
      localStorage.setItem('echo.user.v1', JSON.stringify({ playlists: [], settings: { theme: t, dynamicBg: true } }))
    },
    PROFILE,
    theme
  )
  return page
}

const shots = [
  { file: '1440-home-light.png', url: '#/home', width: 1440, height: 960, theme: 'light' },
  { file: '1440-home-dark.png', url: '#/home', width: 1440, height: 960, theme: 'dark' },
  { file: '1440-radio-light.png', url: '#/radio', width: 1440, height: 960, theme: 'light' },
  { file: '390-home-light.png', url: '#/home', width: 390, height: 844, theme: 'light' },
  { file: '390-profile-light.png', url: '#/profile', width: 390, height: 844, theme: 'light' },
]

for (const s of shots) {
  const page = await open(s.width, s.height, s.theme)
  await page.goto(`${BASE}/${s.url}`, { waitUntil: 'networkidle2' })
  await new Promise((r) => setTimeout(r, 6500))
  // 用界面上的切换键落主题：手写 settings 会被 sanitize 补全，不宜直接注入
  const now = await page.evaluate(() => document.documentElement.dataset.theme)
  if (now !== s.theme) {
    await page.click('button[aria-label="切换主题"]')
    await new Promise((r) => setTimeout(r, 600))
  }
  await page.screenshot({ path: path.join(OUT, s.file) })
  console.log(`✓ ${s.file}`)
  await page.close()
}

await browser.close()
