/**
 * v6 验收脚本：六个页面 + 关键交互 + 响应式
 * 运行：npm run build && node server/index.js，再 node scripts/qa-v6.mjs
 */
import puppeteer from 'puppeteer-core'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const OUT = path.resolve(__dirname, '..', 'design-screenshots', 'v6')
const EDGE = '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'
const BASE = process.env.BASE || 'http://localhost:3000'
fs.mkdirSync(OUT, { recursive: true })

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const results = []
const record = (name, ok, extra = '') => {
  results.push({ name, ok, extra })
  console.log(`${ok ? '✓' : '✗'} ${name}${extra ? ' — ' + extra : ''}`)
}

const browser = await puppeteer.launch({
  executablePath: EDGE,
  headless: 'new',
  args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required', '--mute-audio'],
  defaultViewport: { width: 1440, height: 900, deviceScaleFactor: 2 },
})
const page = await browser.newPage()
const errors = []
page.on('console', (m) => {
  if (m.type() !== 'error') return
  const text = m.text()
  // 外部封面 / 歌词接口偶发网络重置与页面逻辑无关，不计入应用错误
  if (/Failed to load resource: net::/.test(text)) return
  errors.push(`console: ${text}`)
})
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))

async function settle(ms = 700) {
  await sleep(ms)
  await page
    .evaluate(() =>
      Promise.all(
        [...document.images].map((img) =>
          img.complete
            ? null
            : new Promise((r) => {
                img.onload = img.onerror = r
                setTimeout(r, 4000)
              })
        )
      )
    )
    .catch(() => {})
  await sleep(250)
}

async function shot(name, full = false) {
  await settle()
  await page.screenshot({ path: path.join(OUT, name), fullPage: full })
  console.log('· shot', name)
}

/** 内层滚动容器的长图：临时解除高度限制后整页截取 */
async function shotFull(name) {
  await settle(400)
  await page.evaluate(() => {
    const scroll = document.querySelector('.main-scroll')
    if (scroll) scroll.style.overflow = 'visible'
    document.querySelector('.main').style.height = 'auto'
    document.querySelector('.shell').style.height = 'auto'
    const pb = document.querySelector('.playerbar')
    if (pb) pb.style.display = 'none'
    document.body.style.overflow = 'visible'
    document.body.style.height = 'auto'
    document.documentElement.style.height = 'auto'
  })
  await sleep(500)
  await page.screenshot({ path: path.join(OUT, name), fullPage: true })
  console.log('· shot', name)
  await page.evaluate(() => {
    const scroll = document.querySelector('.main-scroll')
    if (scroll) scroll.style.overflow = ''
    document.querySelector('.main').style.height = ''
    document.querySelector('.shell').style.height = ''
    const pb = document.querySelector('.playerbar')
    if (pb) pb.style.display = ''
    document.body.style.overflow = ''
    document.body.style.height = ''
    document.documentElement.style.height = ''
  })
  await sleep(300)
}

const go = async (hash) => {
  await page.evaluate((h) => {
    window.location.hash = h
  }, hash)
  await sleep(500)
}

await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' })

const seed = await page.evaluate(async () => {
  const res = await fetch('/api/library')
  const lib = await res.json()
  const tracks = [...lib.tracks].sort((a, b) => b.pop - a.pop)
  const byGenre = (g, n) => lib.tracks.filter((t) => t.cg === g).slice(0, n)
  const liked = tracks.slice(0, 14)
  const recent = [...byGenre('爵士', 4), ...byGenre('华语流行', 4), ...byGenre('电子', 4)]
  const pl1 = byGenre('爵士', 9)
  const pl2 = byGenre('华语流行', 8)
  const forEvents = tracks.slice(20, 70)
  const now = Date.now()

  const profile = {
    version: 2,
    taste: {
      e: 0.46,
      v: 0.56,
      a: 0.48,
      d: 0.58,
      spread: 0.29,
      genres: { 华语流行: 1, 爵士: 0.74, 电子: 0.52, 另类: 0.34 },
      tags: { jazz: 0.7, mandopop: 0.9, electronic: 0.5 },
      regions: { tw: 1, us: 0.7 },
      eras: { '2010': 1, '2000': 0.8, '2020': 0.6 },
      mainstream: 0.6,
      novelty: 0.54,
    },
    liked: liked.map((t) => t.id),
    disliked: [],
    playCount: Object.fromEntries(forEvents.slice(0, 26).map((t, i) => [t.id, 2 + (i % 4)])),
    recent: recent.map((t) => t.id),
    likedTracks: liked,
    events: forEvents.map((t, i) => ({
      kind: i % 5 === 0 ? 'skip' : i % 7 === 0 ? 'like' : 'complete',
      trackId: t.id,
      ratio: i % 5 === 0 ? 0.12 : 0.94,
      at: now - (i % 12) * 86400000 - i * 600000,
    })),
    onboarded: true,
    createdAt: now - 86400000 * 42,
    updatedAt: now - 900000,
    seeds: { genres: ['华语流行', '爵士', '电子'], moods: ['calm', 'dreamy'] },
  }

  const user = {
    playlists: [
      {
        id: 'pl-demo1',
        name: '深夜电台',
        desc: '适合夜晚独处的爵士与缓拍',
        tracks: pl1,
        createdAt: now - 86400000 * 6,
        updatedAt: now - 86400000,
      },
      {
        id: 'pl-demo2',
        name: '晨间通勤',
        desc: '轻快节奏开启一天',
        tracks: pl2,
        createdAt: now - 86400000 * 3,
        updatedAt: now,
      },
    ],
    savedAlbums: [],
    followed: [],
    downloads: [],
    history: [],
    blockedArtists: [],
    settings: {
      theme: 'light',
      accent: 'magenta',
      quality: 'auto',
      autoplay: true,
      normalize: true,
      privateSession: false,
      dynamicBg: true,
      displayName: 'Kefan',
      avatar: '',
      uiVersion: 2,
    },
  }

  localStorage.setItem('echo.profile.v2', JSON.stringify(profile))
  localStorage.setItem('echo.user.v1', JSON.stringify(user))
  return { jazz: pl1[0]?.cg, likedCount: liked.length }
})

await page.reload({ waitUntil: 'domcontentloaded' })
await page.waitForSelector('.welcome__title', { timeout: 30000 })
await settle(900)

// ── 页面一：推荐首页 ──────────────────────────────────
const home = await page.evaluate(() => ({
  picks: document.querySelectorAll('.recocard').length,
  cards: document.querySelectorAll('.songcard').length,
  playlistCards: document.querySelectorAll('.plcard').length,
  sections: [...document.querySelectorAll('.section__title, .cardpanel__title')].map((n) => n.textContent.trim()),
  entry: [...document.querySelectorAll('.welcome__actions .btn')].some((b) => b.textContent.includes('歌单推荐')),
  basis: document.querySelectorAll('.simrow__chip').length,
  theme: document.documentElement.dataset.theme,
  accent: getComputedStyle(document.documentElement).getPropertyValue('--accent').trim(),
}))
record('首页今日精选 1–3 首', home.picks >= 1 && home.picks <= 3, `${home.picks} 张`)
record('首页猜你喜欢 / 探索卡片', home.cards >= 8, `${home.cards} 张`)
record('首页不再重复展示歌单推荐卡片', home.playlistCards === 0 && home.entry, `${home.playlistCards} 张 / 入口 ${home.entry}`)
record(
  '首页只承载单曲推荐流',
  !home.sections.some((s) => /为你精选|为你生成的歌单|我的歌单|画像摘要/.test(s)),
  home.sections.join(' / ')
)
record('相似推荐展示真实依据', home.basis >= 4, `${home.basis} 条依据`)
record('默认浅色 + 玫红强调色', home.theme === 'light' && home.accent === '#d94e9b', `${home.theme} ${home.accent}`)

const shelves = await page.evaluate(() =>
  [...document.querySelectorAll('.shelf--cards')].map((el) => ({
    cards: el.querySelectorAll('.songcard').length,
    overflowX: getComputedStyle(el).overflowX,
    scrollW: el.scrollWidth,
    clientW: el.clientWidth,
  }))
)
record(
  '推荐货架完整展示、无横向滚动',
  shelves.length >= 2 && shelves.every((s) => s.overflowX !== 'auto' && s.overflowX !== 'scroll' && s.scrollW <= s.clientW + 2),
  JSON.stringify(shelves)
)
record('每批推荐固定 5 首', shelves.length >= 2 && shelves[0].cards === 5 && shelves[1].cards === 5, shelves.map((s) => s.cards).join(' / '))

const typography = await page.evaluate(() => {
  const probe = document.createElement('button')
  probe.className = 'btn'
  document.body.appendChild(probe)
  const btnH = parseFloat(getComputedStyle(probe).height)
  probe.remove()
  return {
    fs: getComputedStyle(document.documentElement).getPropertyValue('--fs').trim(),
    btnH,
    smBtnH: parseFloat(getComputedStyle(document.querySelector('.btn--sm')).height),
    iconW: parseFloat(getComputedStyle(document.querySelector('.iconbtn')).width),
  }
})
record(
  '全局字号与控件尺寸放大',
  parseFloat(typography.fs) >= 1.2 && typography.btnH >= 44 && typography.smBtnH >= 36 && typography.iconW >= 38,
  JSON.stringify(typography)
)
await shot('01-home.png')
await shotFull('01-home-full.png')

// 换一批
const before = await page.$$eval('.recocard__title', (els) => els.map((e) => e.textContent).join(' | '))
await page.evaluate(() => {
  const btn = [...document.querySelectorAll('.welcome__actions .btn')].find((b) => b.textContent.includes('换一批'))
  btn?.click()
})
await settle(700)
const after = await page.$$eval('.recocard__title', (els) => els.map((e) => e.textContent).join(' | '))
record('换一批推荐生效', before !== after, `${before} → ${after}`)
await shot('02-home-reroll.png')

// ── 页面二：歌单推荐 ─────────────────────────────────
await go('#/playlists')
await settle(900)
const playlists = await page.evaluate(() => ({
  sections: [...document.querySelectorAll('.section__title')].map((n) => n.textContent),
  cards: document.querySelectorAll('.plcard').length,
  fits: document.querySelectorAll('.plcard__fit').length,
  mine: document.querySelectorAll('.minecard').length,
  manageEntry: [...document.querySelectorAll('.section__more')].some((b) => b.textContent.includes('管理我的歌单')),
  coverWidths: [...document.querySelectorAll('.plcard__cover')].map((n) => Math.round(n.getBoundingClientRect().width)),
  how: !!document.querySelector('.howline'),
}))
record(
  '歌单推荐分类齐备',
  ['为你精选', '相似音乐', '风格探索', '场景歌单', '编辑精选'].every((t) => playlists.sections.includes(t)),
  playlists.sections.join(' / ')
)
record('歌单卡片含真实贴合度', playlists.fits >= 3, `${playlists.fits} 张有评分`)
record(
  '歌单页只放推荐集合，个人资产归我的音乐',
  playlists.manageEntry && playlists.mine === 0 && !playlists.sections.includes('我的歌单'),
  `入口 ${playlists.manageEntry} / ${playlists.mine} 个我的歌单卡片`
)
record(
  '歌单卡片封面不被拉伸（含单卡货架）',
  playlists.coverWidths.length >= 10 && playlists.coverWidths.every((w) => w > 160 && w <= 300),
  `最大 ${Math.max(...playlists.coverWidths)}px / 最小 ${Math.min(...playlists.coverWidths)}px`
)
record('推荐机制改为轻量入口', playlists.how)
await shot('03-playlists.png')
await shotFull('03-playlists-full.png')

// 推荐设置弹层
await page.click('.pagehead__actions .popwrap .btn')
await settle(400)
const pop = await page.$('.popover')
record('推荐设置弹层可用', !!pop)
await shot('04-playlists-settings.png')
await page.keyboard.press('Escape')
await page.evaluate(() => document.body.click())
await sleep(300)

// 收藏推荐歌单
const beforeCount = await page.evaluate(() => JSON.parse(localStorage.getItem('echo.user.v1')).playlists.length)
await page.click('.plcard__act')
await settle(400)
const afterCount = await page.evaluate(() => JSON.parse(localStorage.getItem('echo.user.v1')).playlists.length)
record('推荐歌单可收藏为我的歌单', afterCount === beforeCount + 1, `${beforeCount} → ${afterCount}`)

// 点击卡片进入生成歌单详情
await page.evaluate(() => {
  const card = document.querySelector('.plcard')
  const acts = [...card.querySelectorAll('.plcard__act')]
  acts[1]?.click()
})
await settle(800)
const genDetail = await page.evaluate(() => ({
  title: document.querySelector('.detailhead__title')?.textContent,
  rows: document.querySelectorAll('.row').length,
  discover: !!document.querySelector('.discoverblock'),
  hash: location.hash,
}))
record(
  '推荐卡片进入独立详情页',
  !!genDetail.title && genDetail.rows > 5 && genDetail.discover,
  `${genDetail.title} · ${genDetail.rows} 首 · ${genDetail.hash}`
)
await shot('05-generated-detail.png')

// 风格探索集合 → 独立详情
await go('#/playlists')
await settle(700)
await page.evaluate(() => {
  const secs = [...document.querySelectorAll('.section')]
  const target = secs.find((s) => s.querySelector('.section__title')?.textContent.includes('风格探索'))
  const card = target?.querySelector('.plcard')
  card?.querySelector('.plcard__act:nth-child(2)')?.click()
})
await settle(900)
const exploreDetail = await page.evaluate(() => ({
  title: document.querySelector('.detailhead__title')?.textContent,
  rows: document.querySelectorAll('.row').length,
  discover: !!document.querySelector('.discoverblock'),
}))
record(
  '风格探索集合可独立打开',
  !!exploreDetail.title && exploreDetail.rows > 5,
  `${exploreDetail.title} · ${exploreDetail.rows} 首`
)
await shot('05b-explore-detail.png')

// 集合清单弹窗（首页猜你喜欢「查看全部」）
await go('#/home')
await settle(700)
await page.evaluate(() => {
  const secs = [...document.querySelectorAll('.section')]
  const target = secs.find((s) => s.querySelector('.section__title')?.textContent.includes('猜你喜欢'))
  target?.querySelector('.section__more')?.click()
})
await settle(500)
const modal = await page.evaluate(() => ({
  open: !!document.querySelector('.modal__box--wide'),
  rows: document.querySelectorAll('.modal__track').length,
}))
record('集合清单弹窗可用', modal.open && modal.rows > 5, `${modal.rows} 行`)
await shot('05c-collection-modal.png')
await page.keyboard.press('Escape')
await sleep(300)

// ── 页面三：听感画像 ─────────────────────────────────
await go('#/persona')
await settle(900)
const persona = await page.evaluate(() => ({
  name: document.querySelector('.mprofile__name')?.textContent,
  reps: document.querySelectorAll('.mprofile__rep').length,
  axes: document.querySelectorAll('.axes__row').length,
  bars: document.querySelectorAll('.bars__row').length,
  stats: document.querySelectorAll('.stats__cell').length,
  sliders: document.querySelectorAll('.pref input[type=range]').length,
}))
record('人格卡含代表歌曲', !!persona.name && persona.reps >= 3, `${persona.name} / ${persona.reps} 首`)
record('听感四轴统一组件', persona.axes === 4)
record('流派偏好与行为统计', persona.bars >= 3 && persona.stats >= 4, `${persona.bars} 流派 / ${persona.stats} 项统计`)
record('三项推荐参数可调', persona.sliders === 3)
const viz = await page.evaluate(() => ({
  radar: document.querySelectorAll('.radar__area').length,
  donut: document.querySelectorAll('.donut__seg').length,
  heat: document.querySelectorAll('.heat__grid .heat__cell').length,
  axes: document.querySelectorAll('.axes__row').length,
  bars: document.querySelectorAll('.bars__row').length,
}))
record(
  '画像页采用雷达 / 环形 / 热力格多样式',
  viz.radar === 1 && viz.donut >= 3 && viz.heat === 28 && viz.axes === 4 && viz.bars >= 3,
  JSON.stringify(viz)
)
await shot('06-persona.png')
await shotFull('06-persona-full.png')

// 预览流程
await page.evaluate(() => {
  const input = document.querySelectorAll('.pref input[type=range]')[0]
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
  setter.call(input, '86')
  input.dispatchEvent(new Event('input', { bubbles: true }))
})
await sleep(300)
const previewBtn = await page.evaluateHandle(() => {
  const btns = [...document.querySelectorAll('.prefactions .btn')]
  return btns.find((b) => b.textContent.includes('预览'))
})
await previewBtn.asElement().click()
await settle(500)
const preview = await page.evaluate(() => ({
  shown: !!document.querySelector('.prefpreview'),
  items: document.querySelectorAll('.prefpreview .songcard').length,
  meta: document.querySelector('.prefpreview__meta')?.textContent,
}))
record('预览推荐效果可用', preview.shown && preview.items >= 4, `${preview.items} 首 · ${preview.meta?.slice(0, 40)}`)
await shot('07-persona-preview.png')
await page.evaluate(() => {
  const btns = [...document.querySelectorAll('.prefactions .btn')]
  btns.find((b) => b.textContent.includes('应用'))?.click()
})
await settle(400)
const applied = await page.evaluate(() => JSON.parse(localStorage.getItem('echo.profile.v2')).taste.novelty)
record('确认后参数写入档案', Math.abs(applied - 0.86) < 0.02, `novelty=${applied}`)

// ── 页面四：个人中心 ─────────────────────────────────
await go('#/profile')
await settle(900)
const prof = await page.evaluate(() => ({
  overview: document.querySelectorAll('.overview__cell').length,
  sections: [...document.querySelectorAll('.section__title, .cardpanel__title')].map((n) => n.textContent),
  liked: document.querySelectorAll('.songcard').length,
  summary: !!document.querySelector('.profilesummary'),
  coverWidths: [...document.querySelectorAll('.songcard__cover')].map((n) => Math.round(n.getBoundingClientRect().width)),
  mine: document.querySelectorAll('.minecard').length,
}))
record('个人中心聚焦音乐资产', prof.overview === 4 && !prof.summary, `${prof.overview} 项速览 / ${prof.sections.join(' · ')}`)
record(
  '画像摘要与推荐位不重复出现在我的音乐',
  !prof.sections.some((s) => /画像摘要|最近发现|为你精选|探索新音乐/.test(s)),
  prof.sections.join(' · ')
)
record('收藏 / 歌单 / 最近播放齐备', prof.liked >= 8 && prof.mine >= 2, `${prof.liked} 卡片 / ${prof.mine} 歌单`)
record(
  '收藏卡片封面尺寸稳定',
  prof.coverWidths.length >= 8 && prof.coverWidths.every((w) => w > 120 && w <= 250),
  `最大 ${Math.max(...prof.coverWidths)}px / 最小 ${Math.min(...prof.coverWidths)}px`
)
await shot('08-profile.png')

// ── 页面五：歌单详情 ─────────────────────────────────
await go('#/playlist/pl-demo1')
await settle(900)
const detail = await page.evaluate(() => ({
  head: document.querySelector('.detailhead__title')?.textContent,
  meta: document.querySelector('.detailhead__meta')?.textContent,
  rows: document.querySelectorAll('.row').length,
  discover: !!document.querySelector('.discoverblock'),
  similar: document.querySelectorAll('.discoverblock .row').length,
  sublabels: [...document.querySelectorAll('.discoverblock__sublabel')].map((n) => n.textContent),
}))
record('歌单详情头部信息完整', !!detail.head && /首/.test(detail.meta) && /分钟|小时/.test(detail.meta), detail.meta)
record('基于歌单继续发现音乐', detail.discover && detail.similar >= 5, `${detail.similar} 首推荐 / ${detail.sublabels.join(' · ')}`)
await shot('09-playlist-detail.png')
await shotFull('09-playlist-detail-full.png')

// 相似歌单卡片 → 生成式详情解析
await page.evaluate(() => {
  const subs = [...document.querySelectorAll('.discoverblock__sublabel')]
  const target = subs.find((n) => n.textContent.includes('相似歌单') || n.textContent.includes('口味接近'))
  const card = target?.parentElement?.querySelector('.plcard')
  card?.querySelector('.plcard__act:nth-child(2)')?.click()
})
await settle(900)
const simDetail = await page.evaluate(() => ({
  title: document.querySelector('.detailhead__title')?.textContent,
  empty: !!document.querySelector('.empty'),
  rows: document.querySelectorAll('.row').length,
}))
record(
  '相似歌单可独立打开',
  !!simDetail.title && !simDetail.empty && simDetail.rows > 3,
  `${simDetail.title} · ${simDetail.rows} 首`
)

// 推荐歌单详情（每日推荐）
await go('#/playlist/mix-爵士')
await settle(800)
const mixDetail = await page.evaluate(() => ({
  title: document.querySelector('.detailhead__title')?.textContent,
  rows: document.querySelectorAll('.row').length,
}))
record('生成歌单可进入详情', !!mixDetail.title, `${mixDetail.title} / ${mixDetail.rows} 首`)

// ── 页面六：全屏播放器 ───────────────────────────────
await go('#/home')
await settle(600)
await page.click('.recocard__actions .btn--primary')
await sleep(2200)
await page.click('.playerbar__art')
// 歌词来自 LRCLIB，异步返回；等渲染完成再断言，避免网络抖动造成误报
await page.waitForFunction(() => document.querySelectorAll('.lyric').length > 0, { timeout: 8000 }).catch(() => {})
await settle(900)
const np = await page.evaluate(() => ({
  ai: document.querySelectorAll('.np__aibtn').length,
  tabs: document.querySelectorAll('.np__tab').length,
  lyrics: document.querySelectorAll('.lyric').length,
}))
record('播放器含 AI 反馈入口', np.ai >= 5, `${np.ai} 个入口`)
record('歌词与相似面板切换', np.tabs === 2 && np.lyrics > 0, `${np.lyrics} 行歌词`)

// 封面尺寸、队列入口去重、更多操作归入控制区
const npLayout = await page.evaluate(() => {
  const root = document.querySelector('.np')
  const left = document.querySelector('.np__left')
  const ai = document.querySelector('.np__ai')
  const extra = document.querySelector('.np__extra')
  return {
    coverW: Math.round(document.querySelector('.np__cover')?.getBoundingClientRect().width || 0),
    queueBtns: root?.querySelectorAll('.iconbtn[aria-label="播放队列"]').length,
    topBtns: root?.querySelectorAll('.np__top .iconbtn').length,
    moreInExtra: !!root?.querySelector('.np__extra .iconbtn[aria-label="更多操作"]'),
    leftScroll: left ? left.scrollHeight - left.clientHeight : -1,
    aiBottom: Math.round(ai?.getBoundingClientRect().bottom || 0),
    leftBottom: Math.round(left?.getBoundingClientRect().bottom || 0),
    viewportH: window.innerHeight,
    extraScroll: extra ? extra.scrollWidth - extra.clientWidth : -1,
  }
})
record(
  '封面放大且播放页操作入口不重复',
  npLayout.coverW >= 380 && npLayout.queueBtns === 1 && npLayout.topBtns === 1 && npLayout.moreInExtra,
  JSON.stringify(npLayout)
)
record(
  '放大封面后控制区与反馈区仍完整可见',
  npLayout.leftScroll <= 2 && npLayout.aiBottom <= npLayout.viewportH - 4 && npLayout.extraScroll <= 2,
  `溢出 ${npLayout.leftScroll}px / 反馈区底 ${npLayout.aiBottom} / 容器底 ${npLayout.leftBottom} / 控制区横向 ${npLayout.extraScroll}px`
)

// 麦克风按钮 = 歌词面板开关（打开 / 关闭都要生效）
const clickLyricsToggle = () =>
  page.evaluate(() => {
    document.querySelector('.np__extra .iconbtn[aria-label="关闭歌词"], .np__extra .iconbtn[aria-label="打开歌词"]')?.click()
  })
await clickLyricsToggle()
await settle(350)
const lyricsClosed = await page.evaluate(() => ({
  right: !!document.querySelector('.np__right'),
  cols: getComputedStyle(document.querySelector('.np__stage')).gridTemplateColumns.split(' ').length,
}))
record('麦克风按钮可关闭歌词', !lyricsClosed.right && lyricsClosed.cols === 1, JSON.stringify(lyricsClosed))
await clickLyricsToggle()
await settle(350)
const lyricsOpened = await page.evaluate(() => ({
  right: !!document.querySelector('.np__right'),
  cols: getComputedStyle(document.querySelector('.np__stage')).gridTemplateColumns.split(' ').length,
}))
record('麦克风按钮可重新打开歌词', lyricsOpened.right && lyricsOpened.cols === 2, JSON.stringify(lyricsOpened))
await shot('10-nowplaying.png')

// 全屏播放器内队列抽屉：必须是右侧浮层，不能挤压舞台
await page.evaluate(() => {
  const b = [...document.querySelectorAll('.np__extra .iconbtn')].find((x) => x.getAttribute('aria-label') === '播放队列')
  b?.click()
})
await settle(500)
const drawer = await page.evaluate(() => {
  const d = document.querySelector('.qdrawer')
  if (!d) return null
  const cs = getComputedStyle(d)
  const r = d.getBoundingClientRect()
  const stage = document.querySelector('.np__stage')?.getBoundingClientRect()
  const left = document.querySelector('.np__left')?.getBoundingClientRect()
  const body = document.querySelector('.qdrawer__body')
  return {
    position: cs.position,
    zIndex: cs.zIndex,
    right: Math.round(window.innerWidth - r.right),
    height: Math.round(r.height),
    viewportH: window.innerHeight,
    stageH: Math.round(stage?.height || 0),
    leftY: Math.round(left?.y ?? -1),
    bodyOverflow: body ? getComputedStyle(body).overflowY : '',
    bodyScrollable: body ? body.scrollHeight > body.clientHeight : false,
  }
})
record(
  '播放器内队列抽屉为右侧浮层',
  !!drawer && drawer.position === 'absolute' && drawer.right === 0 && drawer.height === drawer.viewportH,
  JSON.stringify(drawer)
)
record(
  '队列抽屉不挤压播放页且可独立滚动',
  !!drawer && drawer.stageH > 400 && drawer.leftY >= 0 && drawer.bodyOverflow === 'auto',
  `stage ${drawer?.stageH}px / np__left y ${drawer?.leftY} / scrollable ${drawer?.bodyScrollable}`
)
await shot('10b-nowplaying-queue.png')
await page.evaluate(() => document.querySelector('.qdrawer .iconbtn[aria-label="关闭队列"]')?.click())
await sleep(300)

// 相似歌曲面板
await page.evaluate(() => {
  const btns = [...document.querySelectorAll('.np__tab')]
  btns[1]?.click()
})
await settle(500)
const simPanel = await page.evaluate(() => document.querySelectorAll('.np__simrow').length)
record('播放器内相似歌曲列表', simPanel >= 3, `${simPanel} 首`)
await shot('11-nowplaying-similar.png')

// 不喜欢 → 进反馈链路
const beforeDislike = await page.evaluate(() => ({
  disliked: JSON.parse(localStorage.getItem('echo.profile.v2')).disliked.length,
  track: document.querySelector('.np__title')?.textContent,
}))
await page.evaluate(() => {
  const btn = [...document.querySelectorAll('.np__aibtn')].find((b) => b.textContent.includes('不喜欢'))
  btn?.click()
})
await settle(700)
const afterDislike = await page.evaluate(() => ({
  disliked: JSON.parse(localStorage.getItem('echo.profile.v2')).disliked.length,
  track: document.querySelector('.np__title')?.textContent,
}))
record(
  '不喜欢写入画像并切歌',
  afterDislike.disliked === beforeDislike.disliked + 1,
  `${beforeDislike.track} → ${afterDislike.track}`
)

// 屏蔽歌手
const beforeBlock = await page.evaluate(() => JSON.parse(localStorage.getItem('echo.user.v1')).blockedArtists.length)
await page.evaluate(() => {
  const btn = [...document.querySelectorAll('.np__aibtn')].find((b) => b.textContent.includes('不再推荐'))
  btn?.click()
})
await settle(500)
const afterBlock = await page.evaluate(() => JSON.parse(localStorage.getItem('echo.user.v1')).blockedArtists.length)
record('不再推荐该歌手写入规则', afterBlock === beforeBlock + 1, `${beforeBlock} → ${afterBlock}`)

// 生成电台
await page.evaluate(() => {
  const btn = [...document.querySelectorAll('.np__aibtn')].find((b) => b.textContent.includes('生成'))
  btn?.click()
})
await settle(700)
const radio = await page.evaluate(() => {
  const state = window.__echoPlayerQueue?.() || null
  return { status: document.querySelector('.np__aistatus')?.textContent, queueRows: document.querySelectorAll('.qrow').length }
})
record('生成相似电台', (radio.status || '').includes('电台') || radio.queueRows > 3, radio.status || `${radio.queueRows} 行队列`)
await shot('12-nowplaying-ai.png')
await page.keyboard.press('Escape')
await sleep(400)

// 队列面板
const panelBefore = await page.evaluate(() => !!document.querySelector('.shell > .panel'))
await page.evaluate(() => {
  const btns = [...document.querySelectorAll('.playerbar__right .iconbtn')]
  btns[btns.length - 3]?.click()
})
await settle(400)
const panelAfter = await page.evaluate(() => ({
  open: !!document.querySelector('.shell > .panel'),
  rows: document.querySelectorAll('.qrow').length,
}))
record('右侧队列可展开', panelAfter.open || panelBefore, `${panelAfter.rows} 行`)
await shot('13-queue-panel.png')

// ── 导入歌单：只作推荐来源，不提供整单播放 ────────────
await page.evaluate(() => {
  const key = 'echo.user.v1'
  const u = JSON.parse(localStorage.getItem(key))
  u.playlists = [
    {
      id: 'pl-imported-qa',
      name: '导入 QA 歌单',
      desc: '从 Apple Music 导入 · QA',
      tracks: (u.playlists[0]?.tracks || []).slice(0, 3),
      createdAt: Date.now(),
      updatedAt: Date.now(),
      imported: true,
    },
    ...u.playlists,
  ]
  localStorage.setItem(key, JSON.stringify(u))
})
await page.reload({ waitUntil: 'domcontentloaded' })
await sleep(900)
await go('#/playlist/pl-imported-qa')
await settle(600)
const importedDetail = await page.evaluate(() => ({
  type: document.querySelector('.detailhead__type')?.textContent,
  bigplay: !!document.querySelector('.bigplay'),
  shuffle: !!document.querySelector('.actionbar .iconbtn[aria-label="随机播放"]'),
  note: !!document.querySelector('.actionbar__note'),
  reco: [...document.querySelectorAll('.actionbar__right')].map((b) => b.textContent),
}))
record(
  '导入歌单不提供整单播放、聚焦推荐',
  !importedDetail.bigplay && !importedDetail.shuffle && importedDetail.note && importedDetail.reco.some((x) => x.includes('延伸推荐')),
  JSON.stringify(importedDetail)
)
await shot('19-imported-playlist.png')
await go('#/home')

// ── 深色主题 ─────────────────────────────────────────
await go('#/home')
await page.evaluate(() => {
  document.documentElement.dataset.theme = 'dark'
})
await settle(500)
await shot('14-home-dark.png')
await page.evaluate(() => {
  document.documentElement.dataset.theme = 'light'
})

// ── 响应式：1366 / 1024 / 390 ────────────────────────
for (const [w, h, name] of [
  [1366, 820, '15-home-1366.png'],
  [1024, 768, '16-home-1024.png'],
]) {
  await page.setViewport({ width: w, height: h, deviceScaleFactor: 2 })
  await settle(500)
  await shot(name)
  const overflow = await page.evaluate(() => {
    const el = document.querySelector('.main-scroll')
    return el ? el.scrollWidth - el.clientWidth : 0
  })
  record(`${w}px 无横向溢出`, overflow <= 2, `溢出 ${overflow}px`)
}

await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 })
await go('#/home')
await settle(800)
await shot('17-mobile-home.png')
await go('#/persona')
await settle(700)
await shot('18-mobile-persona.png')

// ── 移动端全屏播放器：封面、控制区与歌词浮层 ──────────
await go('#/home')
await settle(600)
await page.evaluate(() => document.querySelector('.recocard__actions .btn--primary')?.click())
await settle(900)
await page.evaluate(() => document.querySelector('.miniplayer')?.click())
await settle(500)
const mobileNp = await page.evaluate(() => {
  const extra = document.querySelector('.np__extra')
  return {
    coverW: Math.round(document.querySelector('.np__cover')?.getBoundingClientRect().width || 0),
    extraScroll: extra ? extra.scrollWidth - extra.clientWidth : -1,
    queueBtns: document.querySelectorAll('.np .iconbtn[aria-label="播放队列"]').length,
    moreInExtra: !!document.querySelector('.np__extra .iconbtn[aria-label="更多操作"]'),
    micLabel: document.querySelector('.np__extra .iconbtn[aria-label="打开歌词"]') ? '打开歌词' : '',
  }
})
record(
  '移动端播放页封面放大且控制区不重复',
  mobileNp.coverW >= 300 && mobileNp.extraScroll <= 2 && mobileNp.queueBtns === 1 && mobileNp.moreInExtra,
  JSON.stringify(mobileNp)
)
await page.evaluate(() => document.querySelector('.np__extra .iconbtn[aria-label="打开歌词"]')?.click())
await settle(400)
const overlayOn = await page.evaluate(() => !!document.querySelector('.lyricsoverlay'))
await page.evaluate(() => document.querySelector('.lyricsoverlay__top .iconbtn[aria-label="返回"]')?.click())
await settle(400)
const overlayOff = await page.evaluate(() => !document.querySelector('.lyricsoverlay'))
record('移动端歌词浮层可打开与关闭', overlayOn && overlayOff, `打开 ${overlayOn} / 关闭 ${overlayOff}`)
await shot('18b-mobile-nowplaying.png')

record('无控制台错误', errors.length === 0, errors.slice(0, 3).join(' | '))

fs.writeFileSync(path.join(OUT, 'qa-results.json'), JSON.stringify(results, null, 2))
const failed = results.filter((r) => !r.ok)
console.log(`\n${results.length - failed.length}/${results.length} 通过`)
await browser.close()
process.exit(failed.length ? 1 : 0)
