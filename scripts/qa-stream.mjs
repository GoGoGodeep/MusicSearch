/**
 * 流媒体升级版交互验收
 * 桌面：首页 → 播放 → 全屏播放器/歌词 → 收藏 → 队列 → 搜索 → 专辑 → 歌手 → 歌单 → 主题
 * 移动：底部导航 / 迷你播放器 / 全屏播放器 / 歌词浮层
 */
import puppeteer from 'puppeteer-core'

const EDGE = '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'
const BASE = process.env.BASE || 'http://localhost:8787'
const SHOT = '/var/folders/1d/j59nd0l12qz2sn8q9hwlcxsh0000gn/T/qwenwork'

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
  createdAt: Date.now() - 86400000,
  updatedAt: Date.now(),
  seeds: { genres: ['华语流行', '爵士', '另类独立'], moods: ['calm', 'dreamy'] },
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const out = {}
process.on('uncaughtException', (e) => {
  console.log(JSON.stringify(out, null, 1))
  console.error('FATAL:', e.message)
  process.exit(1)
})

const browser = await puppeteer.launch({
  executablePath: EDGE,
  headless: 'new',
  args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required', '--mute-audio'],
  defaultViewport: { width: 1440, height: 940 },
})
const page = await browser.newPage()
const errors = []
page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`) })
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))

await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' })
await page.evaluate((p) => {
  localStorage.setItem('echo.profile.v2', JSON.stringify(p))
  localStorage.removeItem('echo.user.v1')
}, profile)
await page.reload({ waitUntil: 'domcontentloaded' })
await page.waitForSelector('.hero__title', { timeout: 30000 })
await sleep(1200)

// 1. 首页结构
out.home = await page.evaluate(() => ({
  tiles: document.querySelectorAll('.tile').length,
  hero: document.querySelector('.hero__title')?.textContent,
  sections: [...document.querySelectorAll('.section__title')].map((n) => n.textContent),
  sidebarPlaylists: !!document.querySelector('.side__label'),
  playerbar: !!document.querySelector('.playerbar'),
  rightPanel: !!document.querySelector('.panel'),
}))
await page.screenshot({ path: `${SHOT}/s1-home.png` })

// 2. 播放
await page.click('.hero__actions .btn--primary')
await sleep(3000)
out.play = await page.evaluate(() => ({
  title: document.querySelector('.playerbar__title')?.textContent,
  pauseIcon: !!document.querySelector('.playbtn svg rect'),
}))

// 3. 全屏播放器 + 歌词
await page.click('.playerbar__art')
await sleep(1500)
out.np = await page.evaluate(() => ({
  open: !!document.querySelector('.np'),
  title: document.querySelector('.np__title')?.textContent,
  lyricLines: document.querySelectorAll('.np .lyric').length,
  activeLyric: document.querySelector('.np .lyric--on')?.textContent,
  blobs: document.querySelectorAll('.np__blob').length,
}))
await page.screenshot({ path: `${SHOT}/s2-nowplaying.png` })

// 歌词点击跳转
const seeked = await page.evaluate(() => {
  const lines = [...document.querySelectorAll('.np .lyric')]
  const target = lines[lines.length - 3]
  target?.click()
  return target?.textContent
})
await sleep(600)
out.lyricSeek = { clicked: seeked }

// 4. 收藏（全屏播放器爱心）
await page.evaluate(() => {
  const btns = [...document.querySelectorAll('.np__extra .iconbtn')]
  btns[0]?.click()
})
await sleep(500)
out.liked = await page.evaluate(() => {
  const raw = JSON.parse(localStorage.getItem('echo.profile.v2') || '{}')
  return { liked: (raw.liked || []).length }
})

// 5. 队列抽屉：移除一首
await page.evaluate(() => {
  const btns = [...document.querySelectorAll('.np__extra .iconbtn')]
  btns[2]?.click()
})
await sleep(700)
out.queue = await page.evaluate(() => ({
  drawer: !!document.querySelector('.qdrawer'),
  rows: document.querySelectorAll('.qdrawer .qrow').length,
}))
const beforeRemove = out.queue.rows
await page.evaluate(() => {
  document.querySelector('.qdrawer .qrow:not(.qrow--current) .qrow__remove')?.click()
})
await sleep(400)
out.queueAfterRemove = await page.evaluate(() => document.querySelectorAll('.qdrawer .qrow').length)
out.queueRemoveWorks = out.queueAfterRemove === beforeRemove - 1
await page.screenshot({ path: `${SHOT}/s3-queue.png` })
await page.keyboard.press('Escape') // 关队列
await sleep(300)
await page.keyboard.press('Escape') // 关播放器
await sleep(400)

// 6. 搜索
await page.goto(`${BASE}/#/search`, { waitUntil: 'domcontentloaded' })
await sleep(800)
await page.type('.searchbox input', '周杰倫')
await page.keyboard.press('Enter')
await sleep(1200)
out.search = await page.evaluate(() => ({
  topResult: document.querySelector('.topresult__title')?.textContent,
  rows: document.querySelectorAll('.rows .row').length,
  tabs: [...document.querySelectorAll('.tabs .chip')].map((n) => n.textContent),
}))
await page.screenshot({ path: `${SHOT}/s4-search.png` })

// 7. 专辑页
await page.evaluate(() => {
  const chip = [...document.querySelectorAll('.tabs .chip')].find((n) => n.textContent.startsWith('专辑'))
  chip?.click()
})
await sleep(600)
await page.evaluate(() => document.querySelector('.grid .card')?.click())
await sleep(1000)
out.album = await page.evaluate(() => ({
  title: document.querySelector('.detailhead__title')?.textContent,
  rows: document.querySelectorAll('.rows .row').length,
  bigplay: !!document.querySelector('.bigplay'),
}))
await page.screenshot({ path: `${SHOT}/s5-album.png` })

// 8. 歌手页（点击专辑页歌手名）
await page.evaluate(() => document.querySelector('.detailhead__meta strong')?.click())
await sleep(1000)
out.artist = await page.evaluate(() => ({
  name: document.querySelector('.artistbanner__name')?.textContent,
  banner: !!document.querySelector('.artistbanner__bg img'),
  followBtn: [...document.querySelectorAll('.actionbar .btn')].map((b) => b.textContent),
}))
await page.evaluate(() => {
  const btn = [...document.querySelectorAll('.actionbar .btn')].find((b) => b.textContent.includes('关注'))
  btn?.click()
})
await sleep(400)
out.artistFollowed = await page.evaluate(() => {
  const raw = JSON.parse(localStorage.getItem('echo.user.v1') || '{}')
  return (raw.followed || []).length
})
await page.screenshot({ path: `${SHOT}/s6-artist.png` })

// 9. 创建歌单 + 添加歌曲
await page.goto(`${BASE}/#/library?tab=playlists`, { waitUntil: 'domcontentloaded' })
await sleep(800)
await page.evaluate(() => {
  const btn = [...document.querySelectorAll('.btn')].find((b) => b.textContent.includes('新建歌单'))
  btn?.click()
})
await sleep(500)
await page.type('.modal input', '深夜电台')
await page.evaluate(() => {
  const btn = [...document.querySelectorAll('.modal .btn')].find((b) => b.textContent === '创建')
  btn?.click()
})
await sleep(900)
out.playlist = await page.evaluate(() => ({
  title: document.querySelector('.detailhead__title')?.textContent,
  empty: !!document.querySelector('.empty'),
}))
// 通过推荐添加区更多菜单加入歌单
await page.evaluate(() => document.querySelector('.rows .row .row__more')?.click())
await sleep(400)
await page.evaluate(() => {
  const item = [...document.querySelectorAll('.menu__item')].find((n) => n.textContent.includes('添加到歌单'))
  item?.click()
})
await sleep(400)
await page.evaluate(() => {
  const item = [...document.querySelectorAll('.modal .menu__item')].find((n) => n.textContent.includes('深夜电台'))
  item?.click()
})
await sleep(600)
out.playlistAdded = await page.evaluate(() => {
  const raw = JSON.parse(localStorage.getItem('echo.user.v1') || '{}')
  return (raw.playlists || []).map((p) => ({ name: p.name, n: p.tracks.length }))
})
await page.screenshot({ path: `${SHOT}/s7-playlist.png` })

// 10. 浅色主题
await page.evaluate(() => document.querySelector('.topbar .iconbtn')?.click())
await sleep(600)
out.theme = await page.evaluate(() => document.documentElement.dataset.theme)
await page.goto(`${BASE}/#/home`, { waitUntil: 'domcontentloaded' })
await sleep(1200)
await page.screenshot({ path: `${SHOT}/s8-light.png` })
await page.evaluate(() => document.querySelector('.topbar .iconbtn')?.click())
await sleep(400)

// 11. 移动端
await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true })
await page.goto(`${BASE}/#/home`, { waitUntil: 'domcontentloaded' })
await sleep(1800)
// 刷新后播放状态清空，先点一个磁贴开始播放
await page.evaluate(() => document.querySelector('.tile')?.click())
await sleep(2500)
out.mobile = await page.evaluate(() => ({
  sidebarHidden: getComputedStyle(document.querySelector('.sidebar')).display === 'none',
  tabbar: getComputedStyle(document.querySelector('.mobilebar')).display,
  tabs: document.querySelectorAll('.mobilebar__item').length,
  mini: document.querySelector('.miniplayer') ? getComputedStyle(document.querySelector('.miniplayer')).display : 'absent',
}))
await page.screenshot({ path: `${SHOT}/s9-mobile-home.png` })

// 移动端全屏播放器
await page.evaluate(() => document.querySelector('.miniplayer')?.click())
await sleep(1200)
out.mobileNp = await page.evaluate(() => ({
  open: !!document.querySelector('.np'),
  cover: !!document.querySelector('.np__cover img'),
  lyricsHidden: getComputedStyle(document.querySelector('.np__right') || document.body).display,
}))
await page.screenshot({ path: `${SHOT}/s10-mobile-np.png` })

// 移动端歌词浮层
await page.evaluate(() => {
  const btns = [...document.querySelectorAll('.np__extra .iconbtn')]
  btns[1]?.click()
})
await sleep(1000)
out.mobileLyrics = await page.evaluate(() => ({
  overlay: !!document.querySelector('.lyricsoverlay'),
  lines: document.querySelectorAll('.lyricsoverlay .lyric').length,
}))
await page.screenshot({ path: `${SHOT}/s11-mobile-lyrics.png` })

console.log(JSON.stringify(out, null, 1))
console.log('\n▶ 控制台错误:', errors.length ? errors : '无')
await browser.close()
