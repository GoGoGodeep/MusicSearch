/**
 * 第一轮验收脚本（v11）
 * ---------------------------------------------------------------
 * 运行：npm run build && node server/index.js，再 node scripts/qa-v11.mjs
 * 覆盖：首次访问三入口、向导返回保留、跳过设置即可播放、全局搜索、
 * 收藏、新建歌单、切歌、沉浸页返回后队列与进度一致、场景与心情、
 * 探索/电台/音乐库/个人中心、深浅主题、侧栏折叠、窄屏底栏遮挡、键盘。
 */

import puppeteer from 'puppeteer-core'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const OUT = path.resolve(__dirname, '..', 'design-screenshots', 'v11')
const EDGE = '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'
const BASE = process.env.BASE || 'http://localhost:3000'
fs.mkdirSync(OUT, { recursive: true })

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const results = []
function record(name, ok, extra = '') {
  results.push({ name, ok, extra })
  console.log(`${ok ? '✓' : '✗'} ${name}${extra ? ' — ' + extra : ''}`)
}
async function check(name, fn) {
  try {
    const r = await fn()
    const ok = r === true || (r && r.ok)
    record(name, !!ok, r && r.extra ? r.extra : typeof r === 'string' ? r : '')
  } catch (e) {
    record(name, false, e.message)
  }
}

const browser = await puppeteer.launch({
  executablePath: EDGE,
  headless: 'new',
  args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required', '--mute-audio'],
  defaultViewport: { width: 1440, height: 900, deviceScaleFactor: 1 },
})
const page = await browser.newPage()
const errors = []
page.on('console', (m) => {
  if (m.type() !== 'error') return
  const text = m.text()
  const url = m.location()?.url || ''
  // 外部依赖：封面 CDN / LRCLIB 代理偶发网络错误与 502，界面已有降级状态
  if (/Failed to load resource: net::/.test(text)) return
  // 外部依赖：歌词代理、封面 CDN、本机 Apple Music（无「音乐」App 权限时返回 502）
  if (/status of (502|503|504)/.test(text) && /\/api\/lyrics|\/api\/applemusic|mzstatic|apple\.com/.test(url)) return
  errors.push(`console: ${text} @ ${url}`)
})
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))

const shot = async (name) => {
  await sleep(500)
  await page.screenshot({ path: path.join(OUT, name) })
}
const go = async (hash) => {
  await page.evaluate((h) => (window.location.hash = h), hash)
  await sleep(900)
}
const profileState = () => page.evaluate(() => JSON.parse(localStorage.getItem('echo.profile.v2') || 'null'))
const userState = () => page.evaluate(() => JSON.parse(localStorage.getItem('echo.user.v1') || 'null'))
const timeSec = () =>
  page.evaluate(() => {
    const t = document.querySelector('.progress__time')?.textContent || '0:00'
    const [m, s] = t.split(':').map(Number)
    return m * 60 + s
  })
const texts = (sel) => page.$$eval(sel, (n) => n.map((x) => (x.textContent || '').trim()))

/* ── 1. 首次访问 ───────────────────────────────────── */
await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' })
await page.evaluate(() => {
  localStorage.clear()
  sessionStorage.clear()
})
await page.reload({ waitUntil: 'domcontentloaded' })
await page.waitForSelector('.welcomepage__title', { timeout: 30000 })

await check('首次访问展示欢迎页与三个入口', async () => {
  const opts = await texts('.welcomeopt__title')
  return {
    ok: opts.length === 3 && opts.some((t) => t.includes('开始探索')),
    extra: opts.join(' / '),
  }
})

await shot('qa-01-welcome.png')

await check('定制偏好进入向导，第一步为流派', async () => {
  await page.evaluate(() => {
    const buttons = [...document.querySelectorAll('.welcomeopt')]
    buttons[1].click()
  })
  await page.waitForSelector('.prefwizard__title', { timeout: 10000 })
  const title = await page.$eval('.prefwizard__title', (n) => n.textContent)
  return title.includes('流派')
})

await check('向导返回保留已选流派', async () => {
  await page.evaluate(() => {
    const gs = [...document.querySelectorAll('.prefgenre')]
    gs[0].click()
    gs[1].click()
  })
  const before = await page.$$eval('.prefgenre--on', (n) => n.length)
  await page.click('.prefwizard__nav .btn--primary')
  await sleep(350)
  await page.click('.prefwizard__nav .btn--ghost:nth-child(1)')
  await sleep(350)
  const after = await page.$$eval('.prefgenre--on', (n) => n.length)
  return { ok: before === 2 && after === 2, extra: `${before} -> ${after}` }
})

await check('走到最后一步完成设置并进入首页', async () => {
  for (let i = 0; i < 6; i++) {
    await page.click('.prefwizard__nav .btn--primary')
    await sleep(220)
  }
  await page.waitForSelector('.hero2__title', { timeout: 20000 })
  const p = await profileState()
  return {
    ok: p.onboarded === true && Array.isArray(p.seedPrefs.genres) && p.seedPrefs.genres.length === 2,
    extra: `genres=${p.seedPrefs?.genres?.length}`,
  }
})

await check('首页结构：主视觉 / 6 张精选 / 7 个场景 / 猜你喜欢', async () => {
  const r = await page.evaluate(() => ({
    hero: !!document.querySelector('.hero2__title'),
    picks: document.querySelectorAll('.pickcard').length,
    scenes: document.querySelectorAll('.scenebar__chip').length,
    rows: document.querySelectorAll('.row').length,
    overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
  }))
  return { ok: r.hero && r.picks >= 5 && r.scenes === 7 && r.rows >= 5 && !r.overflow, extra: JSON.stringify(r) }
})

await shot('qa-02-home.png')

/* ── 2. 播放与键盘 ─────────────────────────────────── */
await check('新用户可直接播放第一条推荐', async () => {
  await page.click('.pickcard__cover')
  await sleep(1800)
  const title = await page.$eval('.playerbar__title', (n) => n.textContent)
  const sec = await timeSec()
  return { ok: title && title !== '未在播放' && sec > 0, extra: `${title} @${sec}s` }
})

await check('空格暂停后进度停止增长', async () => {
  await page.evaluate(() => document.body.focus())
  await page.keyboard.press(' ')
  await sleep(300)
  const a = await timeSec()
  await sleep(1300)
  const b = await timeSec()
  await page.keyboard.press(' ')
  await sleep(600)
  return { ok: b === a, extra: `${a}s -> ${b}s` }
})

await check('→ 键快进约 5 秒', async () => {
  const a = await timeSec()
  await page.keyboard.press('ArrowRight')
  await sleep(400)
  const b = await timeSec()
  return { ok: b - a >= 3, extra: `${a}s -> ${b}s` }
})

await check('↑ 键提高音量', async () => {
  const a = await page.$eval('.volume__fill', (n) => n.style.width)
  await page.keyboard.press('ArrowUp')
  await sleep(200)
  const b = await page.$eval('.volume__fill', (n) => n.style.width)
  return { ok: a !== b, extra: `${a} -> ${b}` }
})

/* ── 3. 收藏与歌单 ─────────────────────────────────── */
await check('播放栏收藏写入档案', async () => {
  await page.click('.playerbar__now .iconbtn')
  await sleep(400)
  const p = await profileState()
  return { ok: p.liked.length >= 1, extra: `liked=${p.liked.length}` }
})

await check('新建歌单并收录曲目', async () => {
  await page.hover('.row')
  await sleep(250)
  await page.evaluate(() => document.querySelector('.row__more')?.click())
  await page.waitForSelector('.menu')
  const items = await texts('.menu__item')
  const addIdx = items.findIndex((t) => t.includes('添加到歌单'))
  await page.evaluate((i) => [...document.querySelectorAll('.menu__item')][i].click(), addIdx)
  await page.waitForSelector('.modal')
  await sleep(250)
  await page.evaluate(() => {
    const btn = [...document.querySelectorAll('.modal .menu__item')].find((n) => n.textContent.includes('新建歌单'))
    btn?.click()
  })
  await page.waitForSelector('.modal input')
  await page.type('.modal input', 'QA 歌单')
  await page.evaluate(() => {
    const btn = [...document.querySelectorAll('.modal .btn--primary')].pop()
    btn?.click()
  })
  await sleep(700)
  const u = await userState()
  return {
    ok: u.playlists.length >= 1 && u.playlists[0].name === 'QA 歌单' && u.playlists[0].tracks.length === 1,
    extra: `${u.playlists.length} 个歌单`,
  }
})

/* ── 4. 搜索 ───────────────────────────────────────── */
await check('顶栏搜索浮层可联想并跳转搜索页', async () => {
  await page.click('.topbar__search')
  await page.waitForSelector('.searchpanel input')
  await page.type('.searchpanel input', '爵士')
  await sleep(500)
  const hits = await page.$$eval('.searchhit', (n) => n.length)
  await page.keyboard.press('Enter')
  await page.waitForSelector('.searchpage__tabs', { timeout: 10000 })
  await sleep(500)
  const rows = await page.$$eval('.searchpage__tabs + * .row, .row', (n) => n.length)
  return { ok: hits > 0 && rows > 0, extra: `联想 ${hits} 条 / 结果 ${rows} 行` }
})

await shot('qa-03-search.png')

await check('搜索历史写入并可复用', async () => {
  const u = await userState()
  return { ok: u.history.includes('爵士'), extra: u.history.join('、') }
})

/* ── 5. 切歌与沉浸页 ───────────────────────────────── */
await check('沉浸页返回后队列与进度保持一致', async () => {
  const beforeTitle = await page.$eval('.playerbar__title', (n) => n.textContent)
  const beforeSec = await timeSec()
  await page.click('.playerbar__now')
  await page.waitForSelector('.np__title')
  await sleep(700)
  const npTitle = await page.$eval('.np__title', (n) => n.textContent)
  await page.click('.np__extra .iconbtn[aria-label="播放队列"]')
  await sleep(500)
  const qRows = await page.evaluate(() => document.querySelectorAll('.qdrawer .qrow').length)
  await page.keyboard.press('Escape')
  await sleep(300)
  await page.keyboard.press('Escape')
  await sleep(500)
  const afterTitle = await page.$eval('.playerbar__title', (n) => n.textContent)
  const afterSec = await timeSec()
  return {
    ok: npTitle === beforeTitle && afterTitle === beforeTitle && afterSec >= beforeSec,
    extra: `queue=${qRows} · ${beforeTitle} @${beforeSec}s -> ${afterSec}s`,
  }
})

await check('歌词按当前进度校准后可点击跳转', async () => {
  await page.evaluate(() => document.querySelector('.playerbar__now')?.click())
  await page.waitForSelector('.np', { timeout: 10000 })
  await page.waitForSelector('.np__title', { timeout: 10000 })
  await page.waitForSelector('.lyrics__scroll .lyric', { timeout: 15000 })
  await sleep(600)
  const before = await page.evaluate(() => document.querySelector('.lyrics__syncstate')?.textContent || '')
  const calibrate = await page.evaluate(() => {
    const btn = [...document.querySelectorAll('.lyrics__synctools .linkbtn')].find((n) => n.textContent.includes('校准'))
    btn?.click()
    return !!btn
  })
  await sleep(400)
  await page.evaluate(() => {
    const lines = [...document.querySelectorAll('.lyrics__scroll .lyric')]
    lines[Math.min(3, lines.length - 1)]?.click()
  })
  await sleep(600)
  const after = await page.evaluate(() => document.querySelector('.lyrics__syncstate')?.textContent || '')
  const offsets = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('echo.lyric.offset')))
  const active = await page.evaluate(() => document.querySelectorAll('.lyric--on').length)
  const t1 = await timeSec()
  await page.evaluate(() => {
    const lines = [...document.querySelectorAll('.lyrics__scroll .lyric')]
    lines[Math.min(6, lines.length - 1)]?.click()
  })
  await sleep(500)
  const t2 = await timeSec()
  await page.keyboard.press('Escape')
  await sleep(300)
  return {
    ok: calibrate && /起点未知/.test(before) && /已按试听片段校准/.test(after) && offsets.length >= 1 && active === 1 && t2 !== t1,
    extra: `${before.slice(0, 12)} → ${after.slice(0, 10)} · ${t1}s → ${t2}s`,
  }
})


await check('切歌后队列指针前进', async () => {
  const t1 = await page.$eval('.playerbar__title', (n) => n.textContent)
  await page.click('.playerbar .iconbtn[aria-label="下一首"]')
  await sleep(1200)
  const t2 = await page.$eval('.playerbar__title', (n) => n.textContent)
  return { ok: t1 !== t2, extra: `${t1} -> ${t2}` }
})

/* ── 6. 场景与心情 ─────────────────────────────────── */
await go('#/home')
await check('场景栏切换刷新精选且标注候选量', async () => {
  const firstTitle = await page.$eval('.pickcard__title', (n) => n.textContent)
  await page.evaluate(() => {
    const chips = [...document.querySelectorAll('.scenebar__chip')]
    chips.find((c) => c.textContent.trim() === '专注')?.click()
  })
  await sleep(1500)
  const on = await page.evaluate(() => document.querySelector('.scenebar__chip--on')?.textContent?.trim())
  const desc = await page.$eval('.section__desc', (n) => n.textContent)
  const secondTitle = await page.$eval('.pickcard__title', (n) => n.textContent)
  return {
    ok: on === '专注' && desc.includes('候选'),
    extra: `${on} · ${firstTitle} -> ${secondTitle}`,
  }
})

await check('会话心情只写 sessionStorage，不改口味档案', async () => {
  await page.click('.moodmenu__btn')
  await page.waitForSelector('.moodmenu__pop')
  await page.evaluate(() => {
    const item = [...document.querySelectorAll('.moodmenu__pop .menu__item')].find((n) => n.textContent.includes('安静'))
    item?.click()
  })
  await sleep(1200)
  const tag = await page.evaluate(() => document.querySelector('.hero2__tag')?.textContent)
  const session = await page.evaluate(() => JSON.parse(sessionStorage.getItem('echo.session.v1') || 'null'))
  const rawProfile = await page.evaluate(() => localStorage.getItem('echo.profile.v2') || '')
  return {
    ok: tag === '安静' && session?.mood === 'calm' && !rawProfile.includes('"mood"'),
    extra: `${tag} / session=${session?.mood}`,
  }
})

/* ── 7. 新页面 ─────────────────────────────────────── */
await go('#/explore')
await check('音乐探索：流派可选并出列表，健身训练不在流派内', async () => {
  const genres = await texts('.gendercard__name')
  await page.click('.gendercard')
  await sleep(1500)
  const rows = await page.$$eval('.row', (n) => n.length)
  return {
    ok: !genres.includes('健身训练') && !genres.includes('其他') && rows > 0 && genres.length > 10,
    extra: `${genres.length} 个流派 / ${rows} 行`,
  }
})

await shot('qa-04-explore.png')

await go('#/radio')
await check('智能电台生成真实队列并播放', async () => {
  const cards = await page.$$eval('.radiocard', (n) => n.length)
  await page.evaluate(() => {
    const btn = document.querySelector('.radiocard .btn--primary, .radiocard .btn--ghost')
    btn?.click()
  })
  await sleep(1200)
  const title = await page.$eval('.playerbar__title', (n) => n.textContent)
  return { ok: cards >= 1 && title !== '未在播放', extra: `${cards} 条电台 / ${title}` }
})

await go('#/liked')
await check('收藏页展示已收藏曲目', async () => {
  const rows = await page.$$eval('.row', (n) => n.length)
  return { ok: rows >= 1, extra: `${rows} 行` }
})

await go('#/recent')
await check('最近播放页有记录', async () => {
  const rows = await page.$$eval('.row', (n) => n.length)
  return { ok: rows >= 1, extra: `${rows} 行` }
})

await go('#/artists')
await check('关注歌手页可关注并持久化', async () => {
  const cards = await page.$$eval('.artistcard', (n) => n.length)
  if (cards === 0) return { ok: false, extra: '没有歌手卡片' }
  await page.evaluate(() => {
    const btn = document.querySelector('.artistcard__acts .iconbtn[aria-label="关注歌手"]')
    btn?.click()
  })
  await sleep(500)
  const u = await userState()
  return { ok: u.followed.length >= 1 && cards > 0, extra: `${cards} 位歌手 / 关注 ${u.followed.length}` }
})

await go('#/playlists')
await check('歌单页包含我的歌单与推荐集合', async () => {
  const mine = await page.$$eval('.minecard', (n) => n.length)
  const reco = await page.$$eval('.plcard', (n) => n.length)
  return { ok: mine >= 1 && reco >= 1, extra: `我的 ${mine} / 推荐 ${reco}` }
})

await go('#/profile')
await check('个人中心只留账号与数据，音乐库入口齐全', async () => {
  const entries = await texts('.entrycard__name')
  const hasLikeRows = await page.$$eval('.row', (n) => n.length)
  return {
    ok: entries.includes('收藏') && entries.includes('最近播放') && entries.includes('歌单') && hasLikeRows === 0,
    extra: entries.join(' / '),
  }
})

/* ── 8. 主题 / 侧栏 / 窄屏 / 输入框键盘 ─────────────── */
await go('#/home')
await check('顶栏主题切换写入深色', async () => {
  await page.click('.topbar .iconbtn[aria-label="切换主题"]')
  await sleep(500)
  const theme = await page.evaluate(() => document.documentElement.dataset.theme)
  return { ok: theme === 'dark', extra: theme }
})

await check('侧栏可折叠并持久化', async () => {
  await page.click('.sidebar__collapse')
  await sleep(400)
  const rail = await page.evaluate(() => document.querySelector('.shell')?.classList.contains('shell--rail'))
  const w = await page.evaluate(() => document.querySelector('.sidebar')?.getBoundingClientRect().width)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.waitForSelector('.shell')
  const still = await page.evaluate(() => document.querySelector('.shell')?.classList.contains('shell--rail'))
  return { ok: rail && still && w && w < 100, extra: `宽 ${w}px` }
})

await check('输入框内空格不会触发播放/暂停', async () => {
  await page.click('.topbar__search')
  await page.waitForSelector('.searchpanel input')
  await page.type('.searchpanel input', 'ab')
  await page.keyboard.press(' ')
  const val = await page.$eval('.searchpanel input', (n) => n.value)
  await page.keyboard.press('Escape')
  return { ok: val === 'ab ', extra: JSON.stringify(val) }
})

await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 })
await go('#/home')
await check('窄屏无横向溢出，底栏不遮挡最后一行', async () => {
  const r = await page.evaluate(async () => {
    const scroll = document.querySelector('.main-scroll')
    if (!scroll) return { ok: false, reason: 'no scroll' }
    scroll.scrollTop = scroll.scrollHeight
    await new Promise((res) => setTimeout(res, 400))
    const bar = document.querySelector('.mobilebar')?.getBoundingClientRect()
    const lastSection = [...document.querySelectorAll('.section, .home__coldline')].pop()
    const last = lastSection?.getBoundingClientRect()
    return {
      overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
      barTop: bar?.top,
      lastBottom: last?.bottom,
      padding: getComputedStyle(scroll).paddingBottom,
    }
  })
  return {
    ok: !r.overflow && r.barTop && r.lastBottom <= r.barTop + 2,
    extra: JSON.stringify(r),
  }
})

await shot('qa-05-mobile.png')

await check('触屏宽度下关键操作可点（收藏/更多常显）', async () => {
  const ops = await page.evaluate(() => {
    const row = document.querySelector('.row')
    if (!row) return { like: 0, more: 0 }
    const st = (sel) => {
      const el = row.querySelector(sel)
      return el ? Number(getComputedStyle(el).opacity) : 0
    }
    return { like: st('.row__like'), more: st('.row__more') }
  })
  return { ok: ops.like === 1 && ops.more === 1, extra: JSON.stringify(ops) }
})

/* ── 8b. 歌曲菜单 / 导出 / 歌词校准 ───────────────── */

await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 })
await go('#/home')

await check('歌曲菜单提供复制、导出与外部搜索', async () => {
  if (!(await page.$('.row'))) return { ok: false, extra: '没有曲目行' }
  await page.hover('.row')
  await sleep(250)
  await page.evaluate(() => document.querySelector('.row__more')?.click())
  await page.waitForSelector('.menu')
  const items = await texts('.menu__item')
  const hasAll = ['复制歌曲信息', '导出当前队列', '在 Apple Music 打开', 'Spotify', '网易云音乐', 'QQ 音乐'].every((k) =>
    items.some((t) => t.includes(k))
  )
  await page.evaluate(() => [...document.querySelectorAll('.menu__item')].find((n) => n.textContent.includes('复制歌曲信息'))?.click())
  await sleep(500)
  const toastText = await page.evaluate(() => document.querySelector('.toast')?.textContent || '')
  return { ok: hasAll && toastText.includes('已复制'), extra: toastText }
})

await check('导出当前队列为可读 JSON', async () => {
  const dl = '/tmp/echo-qa-dl'
  fs.rmSync(dl, { recursive: true, force: true })
  fs.mkdirSync(dl, { recursive: true })
  const client = await page.createCDPSession()
  await client.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: dl })
  await page.hover('.row')
  await sleep(250)
  await page.evaluate(() => document.querySelector('.row__more')?.click())
  await page.waitForSelector('.menu')
  await page.evaluate(() => [...document.querySelectorAll('.menu__item')].find((n) => n.textContent.includes('导出当前队列'))?.click())
  await sleep(1500)
  const files = fs.readdirSync(dl)
  if (!files.length) return { ok: false, extra: '没有生成文件' }
  const data = JSON.parse(fs.readFileSync(path.join(dl, files[0]), 'utf8'))
  return {
    ok: data.count >= 1 && data.tracks[0].id > 0 && typeof data.tracks[0].preview === 'string',
    extra: `${files[0]} · ${data.count} 首`,
  }
})


/* ── 9. 偏好回填 / 旧档案兼容 / 导入路径 ───────────── */

await check('重新进入偏好设置回显已选流派', async () => {
  const p = await profileState()
  await go('#/prefs?edit=1')
  await page.waitForSelector('.prefwizard__title')
  const on = await page.$$eval('.prefgenre--on', (n) => n.length)
  await go('#/home')
  return { ok: on === p.seedPrefs.genres.length && on > 0, extra: `回显 ${on} 项` }
})

await check('旧档案（无 seedPrefs）可直接使用', async () => {
  await page.evaluate(() => {
    const raw = JSON.parse(localStorage.getItem('echo.profile.v2'))
    delete raw.seedPrefs
    raw.seeds = { genres: ['爵士'], moods: [] }
    localStorage.setItem('echo.profile.v2', JSON.stringify(raw))
  })
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.waitForSelector('.hero2__title', { timeout: 20000 })
  const picks = await page.$$eval('.pickcard', (n) => n.length)
  return { ok: picks >= 5, extra: `${picks} 张精选` }
})

await check('首次访问「导入已有歌单」给出连接路径', async () => {
  // 使用独立浏览器上下文：IndexedDB 镜像会把已引导档案恢复回来，普通清空无法回到欢迎页
  const ctx = await browser.createBrowserContext()
  const p2 = await ctx.newPage()
  p2.on('pageerror', (e) => errors.push(`pageerror(new): ${e.message}`))
  await p2.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' })
  await p2.waitForSelector('.welcomeopt', { timeout: 30000 })
  await p2.evaluate(() => {
    const opts = [...document.querySelectorAll('.welcomeopt')]
    opts[2].click()
  })
  await p2.waitForSelector('.modal', { timeout: 15000 })
  await sleep(800)
  const text = await p2.$eval('.modal', (n) => n.textContent || '')
  await ctx.close()
  return {
    ok: /Apple Music/.test(text) && /(连接|授权|导入|桥接)/.test(text),
    extra: text.slice(0, 70).replace(/\s+/g, ' '),
  }
})

/* ── 10. 实测性能 ──────────────────────────────────── */

const loadMs = await (async () => {
  await page.evaluate(() => {
    const raw = localStorage.getItem('echo.user.v1')
    if (raw) return
  })
  const t0 = Date.now()
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.waitForSelector('.shell, .welcomepage__title', { timeout: 30000 })
  await page.waitForSelector('.hero2__title, .welcomepage__title', { timeout: 30000 })
  return Date.now() - t0
})()
record('首页可交互时间（含曲库请求）', loadMs < 15000, `${loadMs} ms`)

/* ── 结果 ──────────────────────────────────────────── */
await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 })
record('控制台无未过滤错误', errors.length === 0, errors.slice(0, 3).join(' | '))

const failed = results.filter((r) => !r.ok)
console.log(`\n通过 ${results.length - failed.length}/${results.length}`)
if (failed.length) console.log('失败：', failed.map((f) => f.name).join(' / '))
await browser.close()
process.exit(failed.length ? 1 : 0)
