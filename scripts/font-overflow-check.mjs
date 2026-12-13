// 字号放大后的布局体检：检查关键页面是否出现文字裁切 / 横向溢出
import puppeteer from 'puppeteer-core'

const BASE = 'http://localhost:3000'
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
  playlists: [{ id: 'pl-check', name: '深夜电台', desc: '适合夜晚独处的声音', tracks: tracks.slice(0, 20), createdAt: Date.now(), updatedAt: Date.now() }],
  savedAlbums: [],
  followed: [],
  downloads: [],
  history: [],
  settings: { theme: 'dark', accent: 'green', quality: 'auto', autoplay: true, normalize: true, privateSession: false, dynamicBg: true, displayName: 'Echo 乐迷', avatar: '' },
}

const browser = await puppeteer.launch({
  executablePath: '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  headless: 'new',
  args: ['--no-sandbox', '--mute-audio'],
})
const page = await browser.newPage()
await page.evaluateOnNewDocument((p, u) => {
  localStorage.setItem('echo.profile.v2', JSON.stringify(p))
  localStorage.setItem('echo.user.v1', JSON.stringify(u))
}, profile, user)

const routes = [
  ['home', '#/home'],
  ['playlists', '#/playlists'],
  ['playlist', '#/playlist/pl-check'],
  ['settings', '#/settings'],
  ['profile', '#/profile'],
  ['persona', '#/persona'],
]
const viewports = [
  ['desktop', { width: 1440, height: 900, deviceScaleFactor: 1 }],
  ['laptop', { width: 1280, height: 800, deviceScaleFactor: 1 }],
  ['tablet', { width: 820, height: 1180, deviceScaleFactor: 1 }],
  ['mobile', { width: 390, height: 844, deviceScaleFactor: 1, isMobile: true, hasTouch: true }],
]

let issues = 0
for (const [vpName, vp] of viewports) {
  await page.setViewport(vp)
  await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' })
  await page.waitForSelector('.hero__title', { timeout: 30000 })
  for (const [name, hash] of routes) {
    await page.evaluate((h) => { window.location.hash = h }, hash)
    await sleep(500)
    const res = await page.evaluate(() => {
      const out = { hOverflow: document.documentElement.scrollWidth - window.innerWidth, clipped: [] }
      const skip = ['svg', 'path', 'img', 'input']
      for (const el of document.querySelectorAll('body *')) {
        if (skip.includes(el.tagName.toLowerCase())) continue
        const cs = getComputedStyle(el)
        if (cs.display === 'none' || cs.visibility === 'hidden') continue
        const text = el.textContent.trim()
        if (!text) continue
        const clipY = cs.overflowY === 'hidden' || cs.overflowY === 'clip'
        const clipX = cs.overflowX === 'hidden' || cs.overflowX === 'clip'
        if (clipY && el.clientHeight > 0 && el.scrollHeight > el.clientHeight + 2) {
          // 忽略明确的单行省略元素（它们靠 text-overflow: ellipsis 工作）
          const oneLine = cs.whiteSpace === 'nowrap' && cs.textOverflow === 'ellipsis'
          if (!oneLine) out.clipped.push({ cls: String(el.className).slice(0, 60), sh: el.scrollHeight, ch: el.clientHeight })
        }
        if (clipX && el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 2 && el.children.length === 0) {
          out.clipped.push({ cls: String(el.className).slice(0, 60), sw: el.scrollWidth, cw: el.clientWidth, text: text.slice(0, 20) })
        }
      }
      return out
    })
    if (res.hOverflow > 0 || res.clipped.length) {
      issues++
      console.log(`\n[${vpName}] ${name}: hOverflow=${res.hOverflow}`)
      for (const c of res.clipped.slice(0, 8)) console.log('  clipped:', JSON.stringify(c))
    }
  }
}
console.log(issues ? `\n共 ${issues} 处待确认` : '\n未发现横向溢出或文字裁切')
await browser.close()
