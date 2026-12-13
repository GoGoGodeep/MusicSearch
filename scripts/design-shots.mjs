/**
 * 设计交付截图：覆盖需求清单全部页面（Web 8 + Mobile 7 + 浅色主题）
 * 运行：先 npm run build && node server/index.js，再 node scripts/design-shots.mjs
 * 输出：design-screenshots/*.png（2x 高清）
 */
import puppeteer from 'puppeteer-core'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const OUT = path.resolve(__dirname, '..', 'design-screenshots')
const EDGE = '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'
const BASE = process.env.BASE || 'http://localhost:3000'
fs.mkdirSync(OUT, { recursive: true })

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const profile = {
  version: 2,
  taste: {
    e: 0.44, v: 0.52, a: 0.54, d: 0.56, spread: 0.29,
    genres: { 华语流行: 1, 爵士: 0.72, 另类独立: 0.58, 电子: 0.4 },
    tags: { mandopop: 0.9, jazz: 0.7, indie: 0.6, lofi: 0.4 },
    regions: { tw: 1, us: 0.75, jp: 0.5 },
    eras: { '2010': 1, '2000': 0.85, '1990': 0.5 },
    mainstream: 0.62, novelty: 0.58,
  },
  liked: [], disliked: [], playCount: {}, events: [], recent: [], likedTracks: [],
  onboarded: true,
  createdAt: Date.now() - 86400000 * 30,
  updatedAt: Date.now(),
  seeds: { genres: ['华语流行', '爵士', '另类独立'], moods: ['calm', 'dreamy'] },
}

const browser = await puppeteer.launch({
  executablePath: EDGE,
  headless: 'new',
  args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required', '--mute-audio'],
  defaultViewport: { width: 1440, height: 900, deviceScaleFactor: 2 },
})
const page = await browser.newPage()
const errors = []
page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`) })
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))

async function settle(ms = 800) {
  await sleep(ms)
  await page.evaluate(() => Promise.all(
    [...document.images].map((img) => img.complete ? null : new Promise((r) => {
      img.onload = img.onerror = r
      setTimeout(r, 5000)
    }))
  )).catch(() => {})
  await sleep(300)
}

async function shot(name) {
  await settle()
  await page.screenshot({ path: path.join(OUT, name) })
  console.log('✓', name)
}

const go = async (hash) => {
  await page.evaluate((h) => { window.location.hash = h }, hash)
  await sleep(650)
}

await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' })

// 用真实曲库数据填充演示账号：喜欢 / 最近 / 歌单 / 收藏专辑 / 关注 / 下载 / 历史
const seedInfo = await page.evaluate(async (p) => {
  const res = await fetch('/api/library')
  const lib = await res.json()
  const tracks = [...lib.tracks].sort((a, b) => b.pop - a.pop)
  const liked = tracks.slice(0, 10)
  const recent = tracks.slice(10, 18)
  const albumCount = new Map()
  for (const t of lib.tracks) {
    const k = `${t.ar}::${t.al || t.t}`
    albumCount.set(k, (albumCount.get(k) || 0) + 1)
  }
  const bigAlbum = [...albumCount.entries()].filter(([k]) => k.startsWith('周杰倫')).sort((a, b) => b[1] - a[1])[0]
    || [...albumCount.entries()].sort((a, b) => b[1] - a[1])[0]
  const artist = bigAlbum[0].split('::')[0]
  const pl1 = tracks.filter((t) => t.ar === artist).slice(0, 8)
  const pl2 = tracks.filter((t) => t.cg === '爵士').slice(0, 7)
  const user = {
    playlists: [
      { id: 'pl-demo1', name: '深夜电台', desc: '适合夜晚独处的声音', tracks: pl1.length ? pl1 : tracks.slice(20, 27), createdAt: Date.now() - 86400000 * 6, updatedAt: Date.now() - 86400000 },
      { id: 'pl-demo2', name: '晨间通勤', desc: '轻快节奏开启一天', tracks: pl2.length ? pl2 : tracks.slice(30, 36), createdAt: Date.now() - 86400000 * 3, updatedAt: Date.now() },
    ],
    savedAlbums: [bigAlbum[0]],
    followed: [artist],
    downloads: tracks.slice(40, 43).map((t) => t.id),
    history: ['周杰倫', '爵士', 'Daft Punk'],
    settings: { theme: 'dark', accent: 'green', quality: 'auto', autoplay: true, normalize: true, privateSession: false, dynamicBg: true, displayName: 'Echo 乐迷', avatar: '' },
  }
  p.liked = liked.map((t) => t.id)
  p.likedTracks = liked
  p.recent = recent.map((t) => t.id)
  p.playCount = Object.fromEntries(tracks.slice(0, 24).map((t, i) => [t.id, 3 + (i % 5)]))
  p.events = tracks.slice(0, 24).map((t, i) => ({ id: t.id, kind: i % 4 === 0 ? 'skip' : 'complete', ratio: i % 4 === 0 ? 0.1 : 0.95, at: Date.now() - i * 3600000 }))
  localStorage.setItem('echo.profile.v2', JSON.stringify(p))
  localStorage.setItem('echo.user.v1', JSON.stringify(user))
  return { albumKey: bigAlbum[0], artist }
}, profile)

await page.reload({ waitUntil: 'domcontentloaded' })
await page.waitForSelector('.hero__title', { timeout: 30000 })

// ── Web 桌面端 1440×900 ─────────────────────────────────
await shot('web-01-home.png')

await go(`#/search?q=${encodeURIComponent('周杰倫')}`)
await shot('web-02-search.png')

await go(`#/album/${encodeURIComponent(seedInfo.albumKey)}`)
await shot('web-03-album.png')

await go(`#/artist/${encodeURIComponent(seedInfo.artist)}`)
await shot('web-04-artist.png')

await go('#/library?tab=liked')
await shot('web-05-library.png')

// 开始播放 → 全屏播放器
await go('#/home')
await page.click('.hero__actions .btn--primary')
await sleep(2600)
await page.click('.playerbar__art')
await sleep(1200)
await shot('web-06-nowplaying.png')
await page.keyboard.press('Escape')
await sleep(400)

await go('#/queue')
await shot('web-07-queue.png')

await go('#/settings')
await shot('web-08-settings.png')

// 设置页完整长图（展开内部滚动容器，隐藏固定播放栏）
await page.evaluate(() => {
  document.querySelector('.main-scroll').style.overflow = 'visible'
  document.querySelector('.main').style.height = 'auto'
  document.querySelector('.shell').style.height = 'auto'
  document.querySelector('.playerbar').style.display = 'none'
  document.body.style.overflow = 'visible'
  document.body.style.height = 'auto'
  document.documentElement.style.height = 'auto'
})
await sleep(500)
await page.screenshot({ path: path.join(OUT, 'web-08-settings-full.png'), fullPage: true })
console.log('✓ web-08-settings-full.png')
await page.evaluate(() => {
  document.querySelector('.main-scroll').style.overflow = ''
  document.querySelector('.main').style.height = ''
  document.querySelector('.shell').style.height = ''
  document.querySelector('.playerbar').style.display = ''
  document.body.style.overflow = ''
  document.body.style.height = ''
  document.documentElement.style.height = ''
})

// 浅色主题（附加）
await page.evaluate(() => document.querySelector('.topbar .iconbtn')?.click())
await go('#/home')
await shot('web-09-home-light.png')
await page.evaluate(() => document.querySelector('.topbar .iconbtn')?.click())
await sleep(400)

// ── 移动端 390×844 ──────────────────────────────────────
// 注意：puppeteer 切换 isMobile 视口会重载页面，播放状态需重新触发
await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 })
await go('#/home')
await page.evaluate(() => document.querySelector('.tile')?.click())
await sleep(2500)
await shot('mobile-01-home.png')

await go('#/search')
await shot('mobile-02-search.png')

await go(`#/album/${encodeURIComponent(seedInfo.albumKey)}`)
await shot('mobile-03-album.png')

await page.evaluate(() => document.querySelector('.miniplayer')?.click())
await sleep(1200)
await shot('mobile-04-player.png')

await page.evaluate(() => {
  const btns = [...document.querySelectorAll('.np__extra .iconbtn')]
  btns[1]?.click()
})
await sleep(1000)
await shot('mobile-05-lyrics.png')
await page.keyboard.press('Escape')
await sleep(300)
await page.keyboard.press('Escape')
await sleep(400)

await go('#/library?tab=liked')
await shot('mobile-06-library.png')

await go('#/profile')
await shot('mobile-07-profile.png')

console.log('\n▶ 控制台错误:', errors.length ? errors : '无')
console.log('▶ 输出目录:', OUT)
await browser.close()
