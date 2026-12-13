// 移除登录/注册后的回归检查：页面无账号入口、接口已下线、关键页面截图
import puppeteer from 'puppeteer-core'
import fs from 'node:fs'

const BASE = 'http://localhost:3000'
const OUT = '/Users/zhoukefan/Desktop/music-search/design-screenshots/auth-removed'
fs.mkdirSync(OUT, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const lib = await fetch(BASE + '/api/library').then((r) => r.json())
const tracks = lib.tracks
const profile = {
  version: 2,
  taste: { e: 0.44, v: 0.52, a: 0.54, d: 0.56, spread: 0.29, genres: { 华语流行: 1, 爵士: 0.72 }, tags: { mandopop: 0.9 }, regions: { tw: 1 }, eras: { 2010: 1 }, mainstream: 0.6, novelty: 0.5 },
  liked: tracks.slice(0, 8).map((t) => t.id),
  likedTracks: tracks.slice(0, 8),
  recent: tracks.slice(8, 14).map((t) => t.id),
  playCount: Object.fromEntries(tracks.slice(0, 12).map((t, i) => [t.id, 3 + (i % 5)])),
  events: tracks.slice(0, 12).map((t, i) => ({ id: t.id, kind: 'complete', ratio: 0.9, at: Date.now() - i * 1e6 })),
  disliked: [],
  onboarded: true,
  createdAt: Date.now() - 86400000 * 10,
  updatedAt: Date.now(),
  seeds: { genres: ['华语流行'], moods: ['calm'] },
}
const user = {
  playlists: [{ id: 'pl-check', name: '深夜电台', desc: '适合夜晚独处的声音', tracks: tracks.slice(0, 12), createdAt: Date.now(), updatedAt: Date.now() }],
  savedAlbums: [], followed: [], downloads: [], history: [],
  settings: { theme: 'dark', accent: 'green', quality: 'auto', autoplay: true, normalize: true, privateSession: false, dynamicBg: true, displayName: 'Echo 乐迷', avatar: '' },
}

const browser = await puppeteer.launch({
  executablePath: '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  headless: 'new',
  args: ['--no-sandbox', '--mute-audio'],
  defaultViewport: { width: 1440, height: 900, deviceScaleFactor: 1.5 },
})
const page = await browser.newPage()
await page.evaluateOnNewDocument((p, u) => {
  localStorage.setItem('echo.profile.v2', JSON.stringify(p))
  localStorage.setItem('echo.user.v1', JSON.stringify(u))
  localStorage.removeItem('echo.auth.v1')
}, profile, user)

const BANNED = ['登录 / 注册', '退出登录', '云端同步', '云端已同步', '账号管理', '游客模式', '游客 · 未登录', '在当前设备登录']
async function scan(label) {
  const text = await page.evaluate(() => document.body.innerText)
  const hits = BANNED.filter((w) => text.includes(w))
  console.log(hits.length ? `FAIL ${label}: ${hits.join(', ')}` : `PASS ${label}`)
  return hits.length
}
async function shot(name) {
  await sleep(700)
  await page.evaluate(() => Promise.all([...document.images].map((img) => img.complete ? null : new Promise((r) => { img.onload = img.onerror = r; setTimeout(r, 3000) })))).catch(() => {})
  await sleep(200)
  await page.screenshot({ path: `${OUT}/${name}.png` })
}

await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' })
await page.waitForSelector('.hero__title', { timeout: 30000 })
let bad = await scan('首页')

// 顶栏用户菜单：不应出现登录/注册或退出登录
await page.click('.avatar-btn')
await sleep(400)
bad += await scan('用户菜单')
await page.screenshot({ path: `${OUT}/menu.png` })
await page.keyboard.press('Escape')
await page.mouse.click(700, 400)

let settingsText = ''
for (const [name, hash] of [['settings', '#/settings'], ['profile', '#/profile'], ['persona', '#/persona'], ['playlists', '#/playlists']]) {
  await page.evaluate((h) => { window.location.hash = h }, hash)
  await sleep(600)
  bad += await scan(`页面 ${name}`)
  if (name === 'settings' || name === 'profile') await shot(name)
  if (name === 'settings') settingsText = await page.evaluate(() => document.body.innerText)
}

console.log(settingsText.includes('清空本机数据') ? 'PASS 设置页保留清空本机数据' : 'FAIL 清空本机数据丢失')

// 接口检查
for (const [path, method] of [['/api/auth/register', 'POST'], ['/api/auth/login', 'POST'], ['/api/auth/me', 'GET'], ['/api/userdata', 'GET']]) {
  const res = await fetch(BASE + path, { method })
  console.log(`${res.status === 404 ? 'PASS' : 'FAIL'} ${method} ${path} -> ${res.status}`)
}

await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
await page.goto(BASE + '/#/profile', { waitUntil: 'domcontentloaded' })
await page.waitForSelector('.profilehead__name', { timeout: 30000 })
await sleep(500)
bad += await scan('移动端 我的')
await shot('mobile-profile')

await browser.close()
console.log(bad ? `\n发现 ${bad} 处残留` : '\n未发现登录/注册残留')
