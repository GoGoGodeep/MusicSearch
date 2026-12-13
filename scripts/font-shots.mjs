import puppeteer from 'puppeteer-core'
import fs from 'node:fs'

const BASE = 'http://localhost:3000'
const OUT = process.argv[2]
const TAG = process.argv[3] || ''
fs.mkdirSync(OUT, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const lib = await fetch(BASE + '/api/library').then((r) => r.json())
const tracks = lib.tracks
const liked = tracks.slice(0, 10)
const playlist = tracks.slice(10, 22)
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
  liked: liked.map((t) => t.id),
  likedTracks: liked,
  recent: tracks.slice(10, 18).map((t) => t.id),
  playCount: Object.fromEntries(tracks.slice(0, 20).map((t, i) => [t.id, 3 + (i % 5)])),
  events: tracks.slice(0, 20).map((t, i) => ({ id: t.id, kind: i % 4 === 0 ? 'skip' : 'complete', ratio: i % 4 === 0 ? 0.1 : 0.95, at: Date.now() - i * 3600000 })),
  disliked: [],
  onboarded: true,
  createdAt: Date.now() - 86400000 * 30,
  updatedAt: Date.now(),
  seeds: { genres: ['华语流行', '爵士', '另类独立'], moods: ['calm', 'dreamy'] },
}
const user = {
  playlists: [
    { id: 'pl-font', name: '深夜电台', desc: '适合夜晚独处的声音', tracks: playlist, createdAt: Date.now() - 86400000 * 6, updatedAt: Date.now() - 86400000 },
  ],
  savedAlbums: [`${tracks[0].ar}::${tracks[0].al || tracks[0].t}`],
  followed: [tracks[0].ar],
  downloads: tracks.slice(30, 33).map((t) => t.id),
  history: ['周杰倫', '爵士'],
  settings: { theme: 'dark', accent: 'green', quality: 'auto', autoplay: true, normalize: true, privateSession: false, dynamicBg: true, displayName: 'Echo 乐迷', avatar: '' },
}

const browser = await puppeteer.launch({
  executablePath: '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  headless: 'new',
  args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required', '--mute-audio'],
  defaultViewport: { width: 1440, height: 900, deviceScaleFactor: 1.5 },
})
const page = await browser.newPage()
await page.evaluateOnNewDocument((p, u) => {
  localStorage.setItem('echo.profile.v2', JSON.stringify(p))
  localStorage.setItem('echo.user.v1', JSON.stringify(u))
}, profile, user)

async function settle(ms = 900) {
  await sleep(ms)
  await page.evaluate(() => Promise.all([...document.images].map((img) => img.complete ? null : new Promise((r) => { img.onload = img.onerror = r; setTimeout(r, 4000) })))).catch(() => {})
  await sleep(250)
}
async function shot(name) {
  await settle()
  await page.screenshot({ path: `${OUT}/${TAG}${name}` })
  console.log('✓', name)
}
const go = async (hash) => { await page.evaluate((h) => { window.location.hash = h }, hash); await sleep(700) }

await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' })
await page.waitForSelector('.hero__title', { timeout: 30000 })
await shot('desktop-home.png')

await go('#/playlist/pl-font')
await shot('desktop-playlist.png')

await go('#/settings')
await shot('desktop-settings.png')

await go('#/profile')
await shot('desktop-profile.png')

// 开始播放并打开右侧播放面板（桌面宽屏下）
await go('#/home')
await page.evaluate(() => {
  const tile = document.querySelector('.tiles .tile')
  tile?.click()
})
await sleep(1800)
await page.evaluate(() => document.querySelector('.playerbar__panelbtn')?.click())
await sleep(900)
await shot('desktop-playing.png')

// 移动端
await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
await page.reload({ waitUntil: 'domcontentloaded' })
await page.waitForSelector('.hero__title', { timeout: 30000 })
await shot('mobile-home.png')

await go('#/settings')
await shot('mobile-settings.png')

await browser.close()
console.log('done ->', OUT)
