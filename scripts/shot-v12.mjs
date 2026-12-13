import puppeteer from 'puppeteer-core'
import fs from 'node:fs'
import path from 'node:path'

const OUT = '/Users/zhoukefan/Desktop/music-search/design-screenshots/v12'
fs.mkdirSync(OUT, { recursive: true })
const EDGE = '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const browser = await puppeteer.launch({
  executablePath: EDGE,
  headless: 'new',
  args: ['--no-sandbox', '--mute-audio', '--autoplay-policy=no-user-gesture-required'],
  defaultViewport: { width: 1440, height: 960, deviceScaleFactor: 1 },
})
const page = await browser.newPage()
const errors = []
page.on('console', (m) => {
  if (m.type() !== 'error') return
  const t = m.text()
  if (/Failed to load resource: net::/.test(t)) return
  if (/status of (502|503|504)/.test(t)) return
  errors.push(t)
  console.log('CONSOLE-ERR', t)
})
page.on('pageerror', (e) => {
  errors.push('pageerror: ' + e.message)
  console.log('PAGEERROR', e.message)
})

await page.goto('http://localhost:3000/', { waitUntil: 'domcontentloaded' })
await page.evaluate(() => {
  localStorage.clear()
  sessionStorage.clear()
})
await page.reload({ waitUntil: 'domcontentloaded' })
await page.waitForSelector('.welcomepage__title', { timeout: 30000 })
await page.evaluate(() => document.querySelectorAll('.welcomeopt')[0].click())
await page.waitForSelector('.hero2', { timeout: 20000 })

// 注入一份带真实行为的档案：42 天前至今的事件，覆盖收藏/播放/跳过/搜索
await page.evaluate(async () => {
  const lib = await fetch('/api/library').then((r) => r.json())
  const rock = lib.tracks.filter((t) => t.cg === '摇滚').slice(0, 30)
  const jazz = lib.tracks.filter((t) => t.cg === '爵士').slice(0, 20)
  const mando = lib.tracks.filter((t) => t.cg === '华语流行').slice(0, 26)
  const pool = [...rock, ...jazz, ...mando]
  const now = Date.now()
  const events = []
  let seq = 0
  for (let d = 41; d >= 0; d--) {
    const perDay = d < 8 ? 4 : 2
    for (let k = 0; k < perDay; k++) {
      const t = pool[(seq * 7 + d) % pool.length]
      const at = now - d * 86400000 - k * 1800000
      events.push({ id: `e${seq++}`, kind: 'open', trackId: t.id, ratio: 0, at, src: 'home', sid: 'seed', auto: false })
      if (seq % 3 === 0) events.push({ id: `e${seq++}`, kind: 'complete', trackId: t.id, ratio: 1, at: at + 28000, ms: 30000, src: 'player', sid: 'seed' })
      if (seq % 11 === 0) events.push({ id: `e${seq++}`, kind: 'skip', trackId: t.id, ratio: 0.1, at: at + 3000, ms: 3000, src: 'player', sid: 'seed' })
      if (seq % 17 === 0) events.push({ id: `e${seq++}`, kind: 'search', trackId: t.id, ratio: 0, at, src: 'search', sid: 'seed' })
      if (seq % 23 === 0) events.push({ id: `e${seq++}`, kind: 'playlist', trackId: t.id, ratio: 1, at, src: 'playlist', sid: 'seed' })
    }
  }
  const likedTracks = rock.slice(0, 6)
  for (const t of likedTracks.slice(0, 4)) events.push({ id: `like${t.id}`, kind: 'like', trackId: t.id, ratio: 1, at: now - 5 * 86400000, src: 'like', sid: 'seed' })
  events.sort((a, b) => a.at - b.at)
  const playCount = {}
  for (const e of events) if (['open', 'complete', 'replay'].includes(e.kind)) playCount[e.trackId] = (playCount[e.trackId] || 0) + 1
  const profile = {
    version: 2,
    taste: {
      e: 0.66, v: 0.52, a: 0.48, d: 0.62, spread: 0.3,
      genres: { 摇滚: 1, 爵士: 0.62, 华语流行: 0.5, 另类独立: 0.3 },
      tags: { rock: 0.8, jazz: 0.4 },
      regions: { us: 0.6, gb: 0.4, tw: 0.3 },
      languages: { english: 0.7, mandarin: 0.35 },
      eras: { '1990': 0.4, '2000': 0.6, '2010': 0.5 },
      artists: Object.fromEntries(rock.slice(0, 8).map((t) => [t.ar.toLowerCase().replace(/[^a-z0-9]/g, ''), 0.7])),
      mainstream: 0.5, novelty: 0.55,
    },
    liked: likedTracks.map((t) => t.id),
    disliked: [pool[pool.length - 1].id],
    playCount,
    events,
    recent: [pool[0].id, pool[3].id, pool[7].id, pool[9].id, pool[12].id],
    likedTracks,
    onboarded: true,
    createdAt: now - 42 * 86400000,
    updatedAt: now,
    seeds: { genres: ['摇滚', '爵士'], moods: [] },
    seedPrefs: { genres: ['摇滚', '爵士'], artists: [rock[0].ar], tracks: [], languages: [], scenes: ['commute'] },
    prefs: null,
    softDown: { genres: {}, artists: {}, tags: {}, at: 0 },
  }
  localStorage.setItem('echo.profile.v2', JSON.stringify(profile))
  const user = JSON.parse(localStorage.getItem('echo.user.v1') || 'null') || {}
  user.settings = { ...(user.settings || {}), theme: 'light', accent: 'magenta', uiVersion: 2 }
  localStorage.setItem('echo.user.v1', JSON.stringify(user))
})
await page.reload({ waitUntil: 'networkidle2' })
await sleep(2000)
await page.waitForFunction(() => !!document.querySelector('.hero2__title'), { timeout: 30000 })
await sleep(900)
await page.screenshot({ path: path.join(OUT, 'home-light.png') })

// 打开「为什么推荐」
await page.evaluate(() => document.querySelector('.pickcard__whybtn')?.click())
await sleep(300)
await page.screenshot({ path: path.join(OUT, 'home-why.png'), clip: { x: 0, y: 520, width: 1440, height: 440 } })

// 画像页
await page.evaluate(() => (window.location.hash = '#/persona'))
await sleep(1800)
await page.screenshot({ path: path.join(OUT, 'persona-light.png') })
for (let i = 0; i < 5; i++) {
  await page.evaluate((k) => document.querySelector('.main-scroll')?.scrollTo({ top: k * 780 }), i)
  await sleep(450)
  await page.screenshot({ path: path.join(OUT, `persona-part-${i}.png`) })
}
await page.evaluate(() => document.querySelector('.main-scroll')?.scrollTo({ top: 0 }))

// 切到 7 天
await page.click('[data-qa="window-7d"]')
await sleep(600)
await page.screenshot({ path: path.join(OUT, 'persona-7d.png') })

// 海报预览
await page.evaluate(() => document.querySelector('[data-qa="poster-preview"]')?.click())
await sleep(800)
await page.evaluate(() => {
  const el = document.querySelector('.posterbox__canvas')
  el?.scrollIntoView({ block: 'center' })
})
await sleep(400)
await page.screenshot({ path: path.join(OUT, 'persona-poster.png') })

// 深色
await page.evaluate(() => {
  const raw = JSON.parse(localStorage.getItem('echo.user.v1'))
  raw.settings.theme = 'dark'
  localStorage.setItem('echo.user.v1', JSON.stringify(raw))
})
await page.reload({ waitUntil: 'networkidle2' })
await page.evaluate(() => (window.location.hash = '#/home'))
await page.waitForSelector('.hero2__title', { timeout: 30000 })
await sleep(700)
await page.screenshot({ path: path.join(OUT, 'home-dark.png') })

// 窄屏
await page.setViewport({ width: 430, height: 900, deviceScaleFactor: 1 })
await page.evaluate(() => (window.location.hash = '#/home'))
await sleep(900)
await page.screenshot({ path: path.join(OUT, 'home-narrow.png') })
await page.evaluate(() => (window.location.hash = '#/persona'))
await sleep(1400)
await page.screenshot({ path: path.join(OUT, 'persona-narrow.png') })

console.log('console errors:', errors.length ? errors.slice(0, 10) : 'none')
await browser.close()
