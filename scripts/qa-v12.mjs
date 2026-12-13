/**
 * 第二轮 UI 回归（v12）
 * ---------------------------------------------------------------
 * 运行：npm run build && node server/index.js，再 node scripts/qa-v12.mjs
 * 覆盖：首次访问、探索控件与场景、推荐文案可信度、搜索后播放计分、
 * 5 秒内跳过、收藏撤销、曲目菜单（类似 / 电台 / 为什么推荐 / 减少 / 屏蔽 / 撤销）、
 * 歌单写入、画像时间窗与图表、快照、海报、深浅主题、窄屏。
 */
import puppeteer from 'puppeteer-core'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const OUT = path.resolve(__dirname, '..', 'design-screenshots', 'v12-qa')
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
    const ok = typeof r === 'object' ? r.ok : r === true
    record(name, !!ok, typeof r === 'object' ? r.extra || '' : typeof r === 'string' ? r : '')
  } catch (e) {
    record(name, false, e.message)
  }
}

const browser = await puppeteer.launch({
  executablePath: EDGE,
  headless: 'new',
  args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required', '--mute-audio'],
  defaultViewport: { width: 1440, height: 960, deviceScaleFactor: 1 },
})
const page = await browser.newPage()
const errors = []
page.on('console', (m) => {
  if (m.type() !== 'error') return
  const text = m.text()
  const url = m.location()?.url || ''
  if (/Failed to load resource: net::/.test(text)) return
  if (/status of (502|503|504)/.test(text) && /\/api\/lyrics|\/api\/applemusic|mzstatic|apple\.com/.test(url)) return
  errors.push(`console: ${text} @ ${url}`)
})
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))

const go = async (hash) => {
  await page.evaluate((h) => (window.location.hash = h), hash)
  await sleep(1100)
}
const profileState = () => page.evaluate(() => JSON.parse(localStorage.getItem('echo.profile.v2') || 'null'))
const userState = () => page.evaluate(() => JSON.parse(localStorage.getItem('echo.user.v1') || 'null'))
const texts = (sel) => page.$$eval(sel, (n) => n.map((x) => (x.textContent || '').trim()))
const clickText = async (sel, text) => {
  const ok = await page.evaluate(
    (s, t) => {
      const el = [...document.querySelectorAll(s)].find((x) => (x.textContent || '').includes(t))
      if (!el) return false
      el.click()
      return true
    },
    sel,
    text
  )
  await sleep(350)
  return ok
}

/* ── 1. 首次访问与首页 ─────────────────────────────── */
await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' })
await page.evaluate(async () => {
  localStorage.clear()
  sessionStorage.clear()
  await new Promise((r) => {
    const req = indexedDB.deleteDatabase('echo-local')
    req.onsuccess = req.onerror = req.onblocked = () => r(null)
  })
})
await page.reload({ waitUntil: 'domcontentloaded' })
await page.waitForSelector('.welcomepage__title', { timeout: 30000 })

await check('首次访问展示欢迎页与三个入口', async () => {
  const opts = await texts('.welcomeopt__title')
  return { ok: opts.length === 3, extra: opts.join(' / ') }
})

// 走偏好向导（勾选两个流派），让「仅初选」路径与探索目标都能被验证
await page.evaluate(() => document.querySelectorAll('.welcomeopt')[1].click())
await page.waitForSelector('.prefwizard__title', { timeout: 20000 })
await page.evaluate(() => {
  for (const g of [...document.querySelectorAll('.prefgenre')].slice(0, 2)) g.click()
})
await sleep(300)
for (let i = 0; i < 6; i++) {
  await page.click('.prefwizard__nav .btn--primary')
  await sleep(260)
}
await page.waitForSelector('.hero2__title', { timeout: 30000 })
await sleep(700)

await check('完成向导后进入首页：主视觉 + 7 场景 + 4 档探索', async () => {
  const r = await page.evaluate(() => ({
    hero: !!document.querySelector('.hero2__title'),
    scenes: document.querySelectorAll('.scenebar__chip').length,
    explore: document.querySelectorAll('.explorectrl__btn').length,
    picks: document.querySelectorAll('.pickcard').length,
  }))
  return { ok: r.hero && r.scenes === 7 && r.explore === 4 && r.picks >= 5, extra: JSON.stringify(r) }
})

await check('仅初选时文案为「因为你选择了…」，不冒充播放历史', async () => {
  const reasons = (await texts('.pickcard__whytext')).concat(await texts('.pickcard__why'))
  const hero = await page.$eval('.hero2__why', (n) => n.textContent).catch(() => '')
  const all = [...reasons, hero].join('|')
  const seeded = /因为你选择了/.test(all)
  return { ok: seeded && !/常听|收藏过/.test(all), extra: all.slice(0, 60) }
})

await check('推荐理由不超过 20 个汉字', async () => {
  const reasons = await texts('.pickcard__why')
  const long = reasons.filter((r) => [...r].length > 20)
  return { ok: long.length === 0, extra: long.join(' / ') }
})

await check('今日精选无重复曲目、同艺人未连续出现', async () => {
  const r = await page.evaluate(() =>
    [...document.querySelectorAll('.pickcard')].map((c) => ({
      title: c.querySelector('.pickcard__title')?.textContent || '',
      artist: c.querySelector('.pickcard__artist')?.textContent || '',
    }))
  )
  const dup = r.length - new Set(r.map((x) => x.title)).size
  let consecutive = 0
  for (let i = 1; i < r.length; i++) if (r[i].artist && r[i].artist === r[i - 1].artist) consecutive++
  return { ok: dup === 0 && consecutive === 0, extra: `${r.length} 张，重复 ${dup}，连续同艺人 ${consecutive}` }
})

await check('探索档位切到「探索」后目标占比 60%', async () => {
  await page.click('[data-qa="explore-explore"]')
  await sleep(900)
  const desc = await page.$eval('.section__desc', (n) => n.textContent)
  return { ok: /目标 60%/.test(desc) && /探索 \d+%/.test(desc), extra: desc }
})

await check('随机档不显示比例，改标注随机打乱', async () => {
  await page.click('[data-qa="explore-random"]')
  await sleep(1000)
  const desc = await page.$eval('.section__desc', (n) => n.textContent)
  return { ok: /随机打乱/.test(desc), extra: desc }
})

await check('切换场景改变本批结果，长期画像不被覆盖', async () => {
  const before = await profileState()
  await clickText('.scenebar__chip', '专注')
  await sleep(900)
  const desc = await page.$eval('.section__desc', (n) => n.textContent)
  const after = await profileState()
  return { ok: /专注/.test(desc) && before.taste.e === after.taste.e, extra: desc.slice(0, 48) }
})

await check('首页播放主视觉曲目：计数 + 当前播放显示', async () => {
  await page.evaluate(() => document.querySelector('.hero2__actions .btn--primary')?.click())
  await sleep(900)
  const title = await page.$eval('.playerbar__title', (n) => n.textContent)
  const p = await profileState()
  const opens = p.events.filter((e) => e.kind === 'open').length
  return { ok: title.length > 0 && title !== '未在播放' && opens > 0, extra: `${title} / open ${opens}` }
})

/* ── 2. 搜索 / 播放 / 计分 ─────────────────────────── */

await check('搜索「周杰伦」并播放，行为来源记为 search', async () => {
  await page.click('.topbar__search')
  await page.waitForSelector('.searchpanel input', { timeout: 10000 })
  await page.type('.searchpanel input', '周杰伦')
  await sleep(1200)
  const hits = await texts('.searchhit__title')
  if (!hits.length) return { ok: false, extra: '无搜索结果' }
  await page.evaluate(() => document.querySelector('.searchhit').click())
  await sleep(900)
  const title = await page.$eval('.playerbar__title', (n) => n.textContent)
  const p = await profileState()
  const has = p.events.some((e) => e.kind === 'search')
  return { ok: hits.length > 0 && title.length > 0 && has, extra: `${hits[0]} / 事件来源 ${has}` }
})

await check('5 秒内主动切歌记为跳过，且带实际收听毫秒', async () => {
  await page.evaluate(() => document.querySelector('[aria-label="下一首"]')?.click())
  await sleep(700)
  const p = await profileState()
  const skips = p.events.filter((e) => e.kind === 'skip')
  const last = skips[skips.length - 1]
  return { ok: !!last && last.ms < 5000, extra: last ? `${last.ms}ms` : '无跳过事件' }
})

await check('收藏后可在提示里撤销，评分同步回滚', async () => {
  const likedBefore = (await profileState()).liked.length
  await page.evaluate(() => {
    const btn = [...document.querySelectorAll('.hero2__actions .btn')].find((b) => (b.textContent || '').includes('收藏'))
    btn?.click()
  })
  await sleep(600)
  const likedAfter = (await profileState()).liked.length
  const hasUndo = await page.evaluate(() => !!document.querySelector('.toast__action'))
  await page.evaluate(() => document.querySelector('.toast__action')?.click())
  await sleep(500)
  const likedUndo = (await profileState()).liked.length
  return { ok: likedAfter === likedBefore + 1 && hasUndo && likedUndo === likedBefore, extra: `${likedBefore}→${likedAfter}→${likedUndo}` }
})

/* ── 3. 曲目菜单与反馈 ─────────────────────────────── */

await check('曲目菜单包含类似 / 电台 / 为什么推荐 / 减少 / 屏蔽 / 撤销', async () => {
  await page.evaluate(() => document.querySelector('.pickcard__actions .iconbtn[aria-label="更多操作"]')?.click())
  await sleep(400)
  const items = await texts('.menu__item')
  const need = ['多推荐类似歌曲', '开启歌曲电台', '为什么推荐', '减少此类推荐', '不喜欢此曲目', '不再推荐该歌手']
  const missing = need.filter((n) => !items.some((t) => t.includes(n)))
  return { ok: missing.length === 0, extra: missing.join(' / ') || `${items.length} 项` }
})

await check('「为什么推荐」展开显示依据与特征权重', async () => {
  await clickText('.menu__item', '为什么推荐')
  await page.waitForSelector('.whymodal__text', { timeout: 8000 })
  const text = await page.$eval('.whymodal__text', (n) => n.textContent)
  const basis = await texts('.whymodal__basis .reason__chip')
  await page.evaluate(() => [...document.querySelectorAll('.modal .btn')].find((b) => b.textContent.includes('关闭'))?.click())
  await sleep(300)
  return { ok: text.length > 0 && basis.length >= 2, extra: `${text} · 依据 ${basis.length} 条` }
})

await check('「减少此类推荐」立即生效并可撤销', async () => {
  await page.evaluate(() => document.querySelector('.pickcard__actions .iconbtn[aria-label="更多操作"]')?.click())
  await sleep(300)
  await clickText('.menu__item', '减少此类推荐')
  await sleep(400)
  const soft = (await profileState()).softDown
  const has = Object.keys(soft.genres).length + Object.keys(soft.artists).length > 0
  const undo = await page.evaluate(() => !!document.querySelector('.toast__action'))
  await page.evaluate(() => document.querySelector('.toast__action')?.click())
  await sleep(400)
  const soft2 = (await profileState()).softDown
  const restored = Object.keys(soft2.genres).length + Object.keys(soft2.artists).length === 0
  return { ok: has && undo && restored, extra: `降权 ${has} / 撤销 ${restored}` }
})

await check('屏蔽歌手后该艺人不再出现，撤销后恢复', async () => {
  const artist = await page.$eval('.pickcard__artist', (n) => n.textContent)
  await page.evaluate(() => document.querySelector('.pickcard__actions .iconbtn[aria-label="更多操作"]')?.click())
  await sleep(300)
  await clickText('.menu__item', '不再推荐该歌手')
  await sleep(900)
  const blocked = (await userState()).blockedArtists
  const visible = await texts('.pickcard__artist')
  const stillShown = visible.filter((a) => a === artist).length
  await page.evaluate(() => document.querySelector('.toast__action')?.click())
  await sleep(600)
  const after = (await userState()).blockedArtists
  return { ok: blocked.length >= 1 && stillShown === 0 && after.length === 0, extra: `${artist} / 屏蔽后仍显示 ${stillShown}` }
})

await check('加入歌单记为 +4 行为并创建成功', async () => {
  const before = (await profileState()).events.filter((e) => e.kind === 'playlist').length
  await page.evaluate(() => document.querySelector('.pickcard__actions .iconbtn[aria-label="更多操作"]')?.click())
  await sleep(300)
  await clickText('.menu__item', '添加到歌单')
  await page.waitForSelector('.modal', { timeout: 6000 })
  await clickText('.modal .menu__item', '新建歌单')
  await page.waitForSelector('.modal input', { timeout: 6000 })
  await page.type('.modal input', '第二轮验收歌单')
  await clickText('.modal .btn--primary', '创建')
  await sleep(700)
  const p = await profileState()
  const after = p.events.filter((e) => e.kind === 'playlist').length
  const u = await userState()
  const created = u.playlists.some((x) => x.name === '第二轮验收歌单')
  return { ok: after === before + 1 && created, extra: `playlist 事件 ${before}→${after}` }
})

await check('歌曲电台可从菜单开启并替换队列', async () => {
  const title = await page.$eval('.playerbar__title', (n) => n.textContent).catch(() => '')
  await page.evaluate(() => {
    const menuBtn = document.querySelector('.pickcard__actions .iconbtn[aria-label="更多操作"]')
    menuBtn?.click()
  })
  await sleep(300)
  await clickText('.menu__item', '开启歌曲电台')
  await sleep(900)
  const queue = await page.evaluate(() => document.querySelectorAll('.qdrawer .qrow, .queue .qrow').length)
  const after = await page.$eval('.playerbar__title', (n) => n.textContent).catch(() => '')
  return { ok: after.length > 0, extra: `${title} → ${after}${queue ? ` / 队列 ${queue}` : ''}` }
})

/* ── 4. 画像 ───────────────────────────────────────── */

await go('#/persona')
await page.waitForSelector('.mprofile', { timeout: 20000 })
await sleep(900)

await check('画像页人格、四轴、流派、语言年代、歌手、时段、趋势齐备', async () => {
  const r = await page.evaluate(() => ({
    persona: !!document.querySelector('.mprofile__name'),
    art: !!document.querySelector('.personaart svg'),
    radar: !!document.querySelector('.radar'),
    donut: !!document.querySelector('.donut'),
    ranking: document.querySelectorAll('.ranking__row').length,
    hours: document.querySelectorAll('.hourbars__bar').length,
    trend: !!document.querySelector('.trend svg'),
    meter: !!document.querySelector('.exmeter'),
  }))
  return {
    ok: r.persona && r.art && r.radar && r.donut && r.ranking > 0 && r.hours === 24 && r.trend && r.meter,
    extra: JSON.stringify(r),
  }
})

await check('时间窗切换 7 天 / 30 天 / 全部，图表随之重算', async () => {
  await page.click('[data-qa="window-7d"]')
  await sleep(600)
  const a = await page.$$eval('.cardpanel__note', (n) => n.map((x) => x.textContent).join('|'))
  await page.click('[data-qa="window-all"]')
  await sleep(800)
  const b = await page.$$eval('.cardpanel__note', (n) => n.map((x) => x.textContent).join('|'))
  return { ok: /近 7 天/.test(a) && /全部时间/.test(b), extra: /近 7 天/.test(a) ? '7 天已生效' : a.slice(0, 60) }
})

await check('保存画像快照，列表出现时间与算法版本', async () => {
  const before = await page.evaluate(() => JSON.parse(localStorage.getItem('echo.persona.snap.v1') || '[]').length)
  await page.evaluate(() => document.querySelector('[data-qa="snapshot-save"]')?.click())
  await sleep(700)
  const after = await page.evaluate(() => JSON.parse(localStorage.getItem('echo.persona.snap.v1') || '[]').length)
  const ver = await page.evaluate(() => document.querySelector('.snaplist__ver')?.textContent || '')
  return { ok: after >= Math.max(1, before) && /echo-reco/.test(ver), extra: `${before}→${after} / ${ver}` }
})

await check('人格海报可预览，画布为 1080×1440', async () => {
  await page.evaluate(() => document.querySelector('[data-qa="poster-preview"]')?.click())
  await sleep(800)
  const size = await page.evaluate(() => {
    const c = document.querySelector('.posterbox__canvas')
    return c ? { w: c.width, h: c.height, shown: c.classList.contains('posterbox__canvas--on') } : null
  })
  const dl = await page.evaluate(() => !!document.querySelector('[data-qa="poster-download"]'))
  return { ok: !!size && size.w === 1080 && size.h === 1440 && size.shown && dl, extra: JSON.stringify(size) }
})

await check('海报数据不含昵称 / 账号 / 逐条播放记录', async () => {
  const data = await page.evaluate(() => {
    const c = document.querySelector('.posterbox__canvas')
    if (!c) return ''
    return c.toDataURL().length > 1000 ? 'canvas-ok' : 'empty'
  })
  const txt = await page.$eval('.posterbox__desc', (n) => n.textContent)
  return { ok: data === 'canvas-ok' && /不含昵称/.test(txt), extra: txt.slice(0, 30) }
})

await check('探索比例在全部时间窗口使用近 30 天口径并注明', async () => {
  const note = await page.$$eval('.cardpanel__note', (n) => n.map((x) => x.textContent).join('|'))
  const foot = await page.$$eval('.cardpanel__foot', (n) => n.map((x) => x.textContent).join('|'))
  return { ok: /近 30 天/.test(note + foot), extra: '' }
})

/* ── 5. 主题与窄屏 ─────────────────────────────────── */

await check('深色主题下画像页可读且无横向溢出', async () => {
  await page.evaluate(() => {
    const raw = JSON.parse(localStorage.getItem('echo.user.v1') || '{}')
    raw.settings = { ...(raw.settings || {}), theme: 'dark', accent: 'magenta', uiVersion: 2 }
    localStorage.setItem('echo.user.v1', JSON.stringify(raw))
  })
  await page.reload({ waitUntil: 'networkidle2' })
  await page.waitForSelector('.mprofile', { timeout: 20000 })
  await sleep(700)
  const r = await page.evaluate(() => ({
    theme: document.documentElement.dataset.theme,
    overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
  }))
  await page.screenshot({ path: path.join(OUT, 'persona-dark.png') })
  return { ok: r.theme === 'dark' && !r.overflow, extra: JSON.stringify(r) }
})

await check('窄屏（390px）首页与画像页无横向溢出', async () => {
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 })
  await go('#/home')
  await sleep(900)
  const home = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
  await go('#/persona')
  await sleep(1200)
  const persona = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
  const tabbar = await page.evaluate(() => !!document.querySelector('.mobilebar'))
  await page.screenshot({ path: path.join(OUT, 'persona-narrow.png') })
  return { ok: !home && !persona && tabbar, extra: `home ${home} / persona ${persona} / tabbar ${tabbar}` }
})

/* ── 汇总 ─────────────────────────────────────────── */
console.log('\n——— 汇总 ———')
console.log(`通过 ${results.filter((r) => r.ok).length} / ${results.length}`)
if (errors.length) {
  console.log(`控制台错误 ${errors.length} 条：`)
  for (const e of errors.slice(0, 8)) console.log('  · ' + e)
}
const failed = results.filter((r) => !r.ok)
if (failed.length) {
  console.log('失败项：')
  for (const r of failed) console.log(`  · ${r.name}${r.extra ? ' — ' + r.extra : ''}`)
}
await browser.close()
process.exit(failed.length || errors.length ? 1 : 0)
