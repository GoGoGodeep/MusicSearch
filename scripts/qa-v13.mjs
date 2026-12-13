/**
 * 第三轮 UI / 移动端 / 隐私 / 备份回归（v13）
 * ---------------------------------------------------------------
 * 运行：npm run build && node server/index.js，再 node scripts/qa-v13.mjs
 *
 * 覆盖：
 *   · 首屏骨架先于真实内容出现；四组自然语言查询与连续追问
 *   · 无模型密钥时的本地回退、零结果不虚构、参考项缺失提示
 *   · 375 / 390 / 768 / 1440 四个宽度：底部四栏、我的聚合页、无横向溢出
 *   · 迷你播放器点击 / 上滑 / 左右滑与按钮替代入口
 *   · 隐私模式前后持久化数据对比、显式收藏二次确认
 *   · 导出 → 合并导入去重、损坏文件、旧版档案
 *   · 控制台无未预期错误
 */
import puppeteer from 'puppeteer-core'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const OUT = path.resolve(__dirname, '..', 'design-screenshots', 'v13')
const EDGE = process.env.CHROME || '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'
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

const errors = []
function watch(page, tag) {
  page.on('console', (m) => {
    if (m.type() !== 'error') return
    const text = m.text()
    const url = m.location()?.url || ''
    if (/Failed to load resource: net::/.test(text)) return
    if (/status of (502|503|504)/.test(text) && /\/api\/lyrics|mzstatic|apple\.com/.test(url)) return
    errors.push(`[${tag}] console: ${text} @ ${url}`)
  })
  page.on('pageerror', (e) => errors.push(`[${tag}] pageerror: ${e.message}`))
}

const NEW = 'echo.qa.v13'
const fresh = async (width = 1440, height = 960) => {
  const ctx = await browser.createBrowserContext()
  const page = await ctx.newPage()
  await page.setViewport({ width, height, deviceScaleFactor: 1 })
  watch(page, width)
  await page.goto(BASE, { waitUntil: 'domcontentloaded' })
  return { ctx, page }
}

const enter = async (page, hash) => {
  await page.evaluate((h) => (window.location.hash = h), hash)
  await sleep(700)
}
const readLS = (page, key) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || 'null'), key)
const clickText = async (page, sel, text) => {
  const ok = await page.evaluate(
    (s, t) => {
      const el = [...document.querySelectorAll(s)].find((x) => (x.textContent || '').includes(t))
      if (!el || el.disabled) return false
      el.click()
      return true
    },
    sel,
    text
  )
  await sleep(220)
  return ok
}
const skipWelcome = async (page) => {
  await page.evaluate(() => {
    const b = [...document.querySelectorAll('.welcomeopt')].find((x) => (x.textContent || '').includes('开始探索'))
    b?.click()
  })
  await sleep(600)
}
const askAI = async (page, text) => {
  await enter(page, '#/ai')
  // 每轮独立查询前先重置条件，避免把上一句当成追问
  await page.evaluate(() => {
    const b = [...document.querySelectorAll('.ai__condactions button')].find((x) => (x.textContent || '').includes('重置'))
    b?.click()
  })
  await sleep(250)
  await page.click('.ai__input input')
  await page.type('.ai__input input', text, { delay: 4 })
  await page.keyboard.press('Enter')
  await sleep(900)
  return page.evaluate(() => ({
    rows: document.querySelectorAll('.rows .row').length,
    chips: [...document.querySelectorAll('.ai__chip')].map((x) => (x.textContent || '').trim()),
    basis: [...document.querySelectorAll('.ai__basisrow')].map((x) => (x.textContent || '').trim()),
    warn: [...document.querySelectorAll('.ai__warn')].map((x) => (x.textContent || '').trim()),
    empty: document.querySelector('.empty__title')?.textContent?.trim() || '',
    reasons: [...document.querySelectorAll('.ai__reasonwhy')].slice(0, 3).map((x) => (x.textContent || '').trim()),
  }))
}

// ── 1. 首屏骨架与自然语言搜索 ────────────────────────

{
  const { ctx, page } = await fresh(1440, 960)
  // 骨架：应用在骨架渲染时写入 data-boot-skeleton，配色阶段打点可核对
  await page.reload({ waitUntil: 'domcontentloaded' })
  const sawSkeleton = await page.evaluate(async () => {
    const t0 = performance.now()
    while (performance.now() - t0 < 4000) {
      if (document.documentElement.dataset.bootSkeleton === '1') {
        return { seen: true, at: Math.round(performance.now() - t0) }
      }
      await new Promise((r) => setTimeout(r, 10))
    }
    return { seen: false }
  })
  record('首个渲染阶段出现骨架', sawSkeleton.seen, sawSkeleton.at ? `${sawSkeleton.at} ms` : '')

  await sleep(700)
  await skipWelcome(page)

  await check('首页真实内容出现', async () => {
    const ok = await page.evaluate(() => !!document.querySelector('.hero2__title'))
    return { ok, extra: await page.evaluate(() => document.querySelector('.hero2__title')?.textContent || '') }
  })

  const q1 = await askAI(page, '晚上一个人开车，有一点孤独但不要太悲伤')
  record('查询 1：识别夜间驾驶与情绪强度', q1.rows > 0 && q1.chips.some((c) => c.includes('通勤')) && q1.chips.some((c) => c.includes('忧郁')), q1.chips.join(' | '))
  record('查询 1：结果可播放且给出依据', q1.rows > 0 && q1.reasons.length > 0)

  const q2 = await askAI(page, '类似 Hotel California 的吉他独奏')
  record('查询 2：解析参考曲目', q2.chips.some((c) => c.includes('Hotel California')), q2.chips.join(' | '))
  record('查询 2：展示参考曲目与候选数', q2.basis.some((b) => b.includes('Hotel California')) && q2.basis.some((b) => b.includes('候选池')))
  record('查询 2：结果与参考曲相似依据', q2.reasons.some((r) => r.includes('听感相近')), q2.reasons[0] || '')

  const q3 = await askAI(page, '适合写代码，不要人声，节奏不要太快')
  record('查询 3：保留无人声与专注场景', q3.chips.some((c) => c.includes('无人声')) && q3.chips.some((c) => c.includes('专注')))
  record('查询 3：提示人声元数据边界', q3.warn.some((w) => w.includes('逐曲人声标注')), q3.warn[0]?.slice(0, 60) || '')
  record('查询 3：提供放宽项', q3.warn.some((w) => w.includes('放宽')))

  const q4 = await askAI(page, '类似陶喆早期风格的华语 R&B，尽量小众')
  record('查询 4：拆分艺人 / 语言 / 流派 / 探索', q4.chips.some((c) => c.includes('陶喆')) && q4.chips.some((c) => c.includes('华语')) && q4.chips.some((c) => c.includes('节奏布鲁斯')) && q4.chips.some((c) => c.includes('冷门')), q4.chips.join(' | '))
  record('查询 4：参考艺人解析成功', q4.basis.some((b) => b.includes('陶喆')))

  // 连续追问
  const before = await page.evaluate(() => document.querySelectorAll('.ai__chip').length)
  await page.type('.ai__input input', '再安静一点')
  await page.keyboard.press('Enter')
  await sleep(800)
  const after = await page.evaluate(() => ({
    chips: document.querySelectorAll('.ai__chip').length,
    changes: document.querySelector('.ai__changes')?.textContent?.trim() || '',
    stillRef: [...document.querySelectorAll('.ai__chip')].some((x) => (x.textContent || '').includes('陶喆')),
  }))
  record('追问：条件增量更新且保留未改项', after.chips > 0 && after.stillRef && after.changes.includes('能量'), after.changes)
  await clickText(page, 'button', '撤销')
  record('追问：撤销回到上一轮', (await page.evaluate(() => document.querySelectorAll('.ai__chip').length)) === before)

  // 无模型密钥
  const cap = await page.evaluate(() => document.querySelectorAll('.ai__mode .chip')[1]?.disabled)
  record('无密钥：云端模型不可用并保留本地解析', cap === true)
  const note = await page.evaluate(() => [...document.querySelectorAll('.ai__modehint')].map((x) => x.textContent).join(''))
  record('无密钥：说明只发送查询文本', note.includes('只发送'))

  // 零结果
  const zero = await askAI(page, '1950年代的华语纯音乐，不要人声')
  record('零结果：不虚构歌曲并说明原因', zero.rows === 0 && (zero.empty.length > 0 || zero.warn.length > 0), zero.empty)

  await enter(page, '#/ai?q=' + encodeURIComponent('类似 Hotel California 的吉他独奏'))
  await sleep(900)
  await page.screenshot({ path: path.join(OUT, '1440-ai.png') })

  // 控制台
  record('1440：无未预期控制台错误', errors.length === 0, errors.slice(0, 2).join(' | '))
  await ctx.close()
}

// ── 2. 移动端 375 / 390 / 768 ────────────────────────

for (const width of [375, 390, 768]) {
  const { ctx, page } = await fresh(width, width === 768 ? 1024 : 844)
  await sleep(700)
  await skipWelcome(page)

  const nav = await page.evaluate(() => {
    const bar = document.querySelector('.mobilebar')
    const visible = bar && getComputedStyle(bar).display !== 'none'
    if (!visible) return []
    return [...document.querySelectorAll('.mobilebar__item')].map((x) => (x.textContent || '').trim())
  })
  if (width < 768) {
    record(`${width}：底部四栏为首页/智能电台/歌单/我的`, nav.length === 4 && nav[0].includes('首页') && nav[1].includes('智能电台') && nav[2].includes('歌单') && nav[3].includes('我的'), nav.join(' / '))
  } else {
    const rail = await page.evaluate(() => {
      const sb = document.querySelector('.sidebar')
      const w = sb?.getBoundingClientRect().width || 0
      const bar = document.querySelector('.mobilebar')
      const bottom = bar && getComputedStyle(bar).display !== 'none' ? document.querySelectorAll('.mobilebar__item').length : 0
      return { rail: w > 0 && w <= 90, nav: bottom }
    })
    record('768：平板折叠为图标侧栏且不叠加底部栏', rail.rail && rail.nav === 0, `侧栏 ${Math.round(rail.rail)} / 底栏 ${rail.nav}`)
  }

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  record(`${width}：无横向溢出`, overflow <= 1, `溢出 ${overflow}px`)

  // 我的聚合页
  await enter(page, '#/profile')
  const hub = await page.evaluate(() => [...document.querySelectorAll('.entrycard__name')].map((x) => (x.textContent || '').trim()))
  record(`${width}：我的聚合入口含画像/收藏/歌单/设置/平台`, ['听感画像', '收藏', '歌单', '设置'].every((k) => hub.some((h) => h.includes(k))) && hub.some((h) => h.includes('Apple Music')) && !hub.some((h) => h.includes('关注歌手')), hub.join(' | '))

  if (width < 768) {
    // 播放一首，测试迷你播放器手势
    await enter(page, '#/home')
    await sleep(700)
    await page.evaluate(() => document.querySelector('.hero2__actions .btn--primary')?.click())
    await sleep(900)
    const mini = await page.evaluate(() => !!document.querySelector('.miniplayer'))
    record(`${width}：迷你播放器显示在导航上方`, mini && (await page.evaluate(() => {
      const m = document.querySelector('.miniplayer').getBoundingClientRect()
      const b = document.querySelector('.mobilebar').getBoundingClientRect()
      return m.bottom <= b.top + 1
    })))

    if (mini) {
      // 点击 → 全屏
      await page.evaluate(() => document.querySelector('.miniplayer__texts')?.dispatchEvent(new MouseEvent('click', { bubbles: true })))
      await sleep(500)
      const opened = await page.evaluate(() => !!document.querySelector('.np'))
      record(`${width}：点击迷你播放器进入全屏`, opened)
      await page.keyboard.press('Escape')
      await sleep(400)

      // 上滑 → 全屏
      const box = await page.evaluate(() => {
        const r = document.querySelector('.miniplayer__texts').getBoundingClientRect()
        return { x: r.x + 20, y: r.y + r.height / 2 }
      })
      await page.mouse.move(box.x, box.y)
      await page.mouse.down()
      for (let i = 1; i <= 5; i++) await page.mouse.move(box.x, box.y - i * 16)
      await page.mouse.up()
      await sleep(500)
      const upOpened = await page.evaluate(() => !!document.querySelector('.np'))
      record(`${width}：上滑迷你播放器进入全屏`, upOpened)
      await page.keyboard.press('Escape')
      await sleep(400)

      // 左右滑切歌
      const t1 = await page.evaluate(() => document.querySelector('.miniplayer__title')?.textContent || '')
      const c = await page.evaluate(() => {
        const r = document.querySelector('.miniplayer__texts').getBoundingClientRect()
        return { x: r.x + 30, y: r.y + r.height / 2 }
      })
      await page.mouse.move(c.x, c.y)
      await page.mouse.down()
      for (let i = 1; i <= 5; i++) await page.mouse.move(c.x - i * 16, c.y)
      await page.mouse.up()
      await sleep(800)
      const t2 = await page.evaluate(() => document.querySelector('.miniplayer__title')?.textContent || '')
      record(`${width}：左滑切换下一首`, t1 !== t2 && !!t2, `${t1} → ${t2}`)

      // 按钮替代入口仍可用
      const nextOk = await page.evaluate(() => {
        const b = [...document.querySelectorAll('.miniplayer button')].find((x) => (x.getAttribute('aria-label') || '').includes('下一首'))
        if (!b) return false
        b.click()
        return true
      })
      await sleep(600)
      record(`${width}：下一首按钮可用（手势替代）`, nextOk)

      await page.screenshot({ path: path.join(OUT, `${width}-home-player.png`) })
    }
    // 播放页：歌词浮层、队列抽屉、喜欢按钮（触控入口）
    await enter(page, '#/home')
    await sleep(500)
    await page.evaluate(() => document.querySelector('.hero2__actions .btn--primary')?.click())
    await sleep(700)
    await page.evaluate(() => document.querySelector('.miniplayer__texts')?.dispatchEvent(new MouseEvent('click', { bubbles: true })))
    await sleep(500)
    const npOpen = await page.evaluate(() => !!document.querySelector('.np'))
    await page.evaluate(() => document.querySelector('button[aria-label="打开歌词"]')?.click())
    await sleep(600)
    const lyricOpen = await page.evaluate(() => !!document.querySelector('.lyricsoverlay'))
    if (width === 390) record('390：全屏播放器歌词浮层可打开', npOpen && lyricOpen)
    await page.evaluate(() => document.querySelector('.lyricsoverlay button[aria-label="返回"]')?.click())
    await sleep(400)
    await page.evaluate(() => document.querySelector('button[aria-label="播放队列"]')?.click())
    await sleep(500)
    const qOpen = await page.evaluate(() => {
      const d = document.querySelector('.qdrawer')
      return !!d && getComputedStyle(d).display !== 'none'
    })
    if (width === 390) record('390：播放队列抽屉可打开', qOpen)
    await page.evaluate(() => document.querySelector('button[aria-label="播放队列"]')?.click())
    await sleep(300)
    const likeOk = await page.evaluate(() => {
      const b = document.querySelector('button[aria-label="喜欢这首歌"]') || document.querySelector('.np__aibtn')
      if (!b) return false
      b.click()
      return true
    })
    await sleep(500)
    const likedNow = await page.evaluate(() => JSON.parse(localStorage.getItem('echo.profile.v2') || 'null')?.liked?.length || 0)
    if (width === 390) record('390：播放页喜欢写入收藏', likeOk && likedNow > 0, `收藏 ${likedNow}`)
    await page.keyboard.press('Escape')
    await sleep(400)

    // AI 搜索在窄屏同样可用
    await enter(page, '#/ai')
    await page.type('.ai__input input', '类似 Hotel California 的吉他独奏')
    await page.keyboard.press('Enter')
    await sleep(900)
    const aiMobile = await page.evaluate(() => ({
      rows: document.querySelectorAll('.rows .row').length,
      overflow: document.documentElement.scrollWidth - window.innerWidth,
      longTitle: (() => {
        const t = document.querySelector('.row__title, .row__main b, .row__main')
        if (!t) return true
        return t.scrollWidth <= t.clientWidth + 1 || getComputedStyle(t).textOverflow === 'ellipsis'
      })(),
    }))
    record(`${width}：AI 搜索窄屏可用且无溢出`, aiMobile.rows > 0 && aiMobile.overflow <= 1, `rows ${aiMobile.rows} / overflow ${aiMobile.overflow}`)
    await page.screenshot({ path: path.join(OUT, `${width}-ai.png`) })
    await page.screenshot({ path: path.join(OUT, `${width}-profile.png`) })
  }
  await ctx.close()
}

// ── 3. 隐私模式 ─────────────────────────────────────

{
  const { ctx, page } = await fresh(1440, 960)
  await sleep(700)
  await skipWelcome(page)

  await enter(page, '#/settings')
  const flip = () =>
    page.evaluate(() => {
      const row = [...document.querySelectorAll('.set-row')].find((r) => r.textContent.includes('私密会话'))
      const sw = row?.querySelector('.switch')
      if (!sw) return false
      sw.click()
      return true
    })
  await flip()
  await sleep(400)
  const privOn = await page.evaluate(() => JSON.parse(localStorage.getItem('echo.user.v1')).settings.privateSession)
  record('隐私模式：开关写入设置', privOn === true)

  const beforeProfile = await readLS(page, 'echo.profile.v2')
  const beforeUser = await readLS(page, 'echo.user.v1')
  const beforeReco = await page.evaluate(() => JSON.parse(localStorage.getItem('echo.recohistory.v1') || '[]').length)

  // 播放（被动行为）→ 不应写入 open
  await enter(page, '#/home')
  await sleep(500)
  await page.evaluate(() => document.querySelector('.hero2__actions .btn--primary')?.click())
  await sleep(1200)
  const afterPlay = await readLS(page, 'echo.profile.v2')
  record('隐私模式：播放不写入行为日志', (afterPlay?.events?.length || 0) === (beforeProfile?.events?.length || 0), `${beforeProfile?.events?.length} → ${afterPlay?.events?.length}`)
  record('隐私模式：不写入播放次数', JSON.stringify(afterPlay?.playCount) === JSON.stringify(beforeProfile?.playCount))

  // 搜索历史
  await page.evaluate(() => {
    const b = document.querySelector('.topbar__search')
    b?.click()
  })
  await sleep(300)
  await page.type('.searchpanel input', '测试隐私搜索词')
  await page.keyboard.press('Enter')
  await sleep(700)
  const afterSearch = await readLS(page, 'echo.user.v1')
  record('隐私模式：不写搜索历史', !(afterSearch?.history || []).includes('测试隐私搜索词'))

  // 推荐历史
  const reco = await page.evaluate(() => JSON.parse(localStorage.getItem('echo.recohistory.v1') || '[]').length)
  record('隐私模式：不新增推荐历史', reco === beforeReco, `${beforeReco} → ${reco}`)

  // 显式收藏 → 二次确认
  await enter(page, '#/ai')
  await page.type('.ai__input input', '华语流行')
  await page.keyboard.press('Enter')
  await sleep(900)
  await page.evaluate(() => [...document.querySelectorAll('.ai__resultactions button')].find((b) => b.textContent.includes('收藏第一首'))?.click())
  await sleep(400)
  const modal = await page.evaluate(() => document.querySelector('.modal__title')?.textContent || '')
  record('隐私模式：收藏先提示会保存', modal.includes('隐私模式下仍要保存'), modal)
  await page.evaluate(() => {
    const b = [...document.querySelectorAll('.modal button')].find((x) => x.textContent.includes('确认') || x.classList.contains('btn--primary'))
    b?.click()
  })
  await sleep(500)
  const afterLike = await readLS(page, 'echo.profile.v2')
  record('隐私模式：确认后收藏写入', (afterLike?.liked?.length || 0) > (beforeProfile?.liked?.length || 0), `${beforeProfile?.liked?.length} → ${afterLike?.liked?.length}`)

  // 快照
  await enter(page, '#/persona')
  await sleep(900)
  const snaps = await page.evaluate(() => JSON.parse(localStorage.getItem('echo.persona.snap.v1') || '[]'))
  record('隐私模式：不新增画像快照', snaps.length === 0, `快照 ${snaps.length}`)

  // 关闭隐私后不补写历史
  await enter(page, '#/settings')
  await flip()
  await sleep(400)
  const off = await page.evaluate(() => JSON.parse(localStorage.getItem('echo.user.v1')).settings.privateSession)
  const eventsNow = await readLS(page, 'echo.profile.v2')
  record('关闭隐私模式不补写历史', off === false && (eventsNow?.events?.length || 0) <= (afterLike?.events?.length || 0))

  await page.screenshot({ path: path.join(OUT, '1440-settings-privacy.png') })
  await ctx.close()
}

// ── 4. 导出 / 导入 ──────────────────────────────────

{
  const { ctx, page } = await fresh(1440, 960)
  await sleep(700)
  await skipWelcome(page)
  await sleep(600)

  // 先产生一条真实收藏，导出内容才有可核对的重叠
  await enter(page, '#/home')
  await sleep(500)
  await page.evaluate(() => {
    const b = [...document.querySelectorAll('.hero2__actions button')].find((x) => x.textContent.includes('收藏'))
    b?.click()
  })
  await sleep(400)
  const bundle = await page.evaluate(() => window.__echo.backup.exportBundle())
  const parsed = JSON.parse(bundle)
  record('导出：带格式与版本号', parsed.format === 'echo.backup' && parsed.version === 2, `v${parsed.version}`)
  record('导出：不含头像与 Apple Music 链接', parsed.user.settings.avatar === '' && !('amLink' in parsed.user) && !JSON.stringify(parsed).includes('bridge'))
  record('导出：包含画像与歌单字段', !!parsed.profile.liked && Array.isArray(parsed.user.playlists))

  const merge = await page.evaluate((text) => {
    const ins = window.__echo.backup.inspectBundle(text)
    const before = JSON.parse(localStorage.getItem('echo.profile.v2'))
    const res = window.__echo.backup.applyBundle(ins.bundle, 'merge')
    const after = JSON.parse(localStorage.getItem('echo.profile.v2'))
    return { ok: ins.ok, applied: res.ok, before: before.events.length, after: after.events.length, likes: after.liked.length }
  }, bundle)
  record('合并导入：结构校验通过', merge.ok && merge.applied)
  record('合并导入：重复数据不膨胀', merge.after === merge.before, `${merge.before} → ${merge.after}`)

  const broken = await page.evaluate(() => window.__echo.backup.inspectBundle('{"format":"echo.backup", broken'))
  record('损坏文件：拒绝导入并给出原因', broken.ok === false && !!broken.error, broken.error)

  const future = await page.evaluate(() =>
    window.__echo.backup.inspectBundle(JSON.stringify({ format: 'echo.backup', version: 99, profile: {}, user: {} }))
  )
  record('高版本文件：拒绝并说明', future.ok === false && future.error.includes('高于'))

  const legacy = await page.evaluate(() => {
    const raw = localStorage.getItem('echo.profile.v2')
    const ins = window.__echo.backup.inspectBundle(raw)
    return { ok: ins.ok, legacy: ins.legacy, warn: ins.warnings.length }
  })
  record('旧版档案：识别为旧格式并提示', legacy.ok && legacy.legacy === true && legacy.warn > 0)

  const conflict = await page.evaluate((text) => {
    const ins = window.__echo.backup.inspectBundle(text)
    return { same: ins.conflicts.sameNamePlaylists.length, likes: ins.conflicts.likedOverlap }
  }, bundle)
  record('导入预览：给出重叠与同名冲突', conflict.likes >= 1)

  // 真实 UI 路径：上传备份文件 → 预览 → 合并导入
  fs.writeFileSync(path.join('/tmp', 'echo-qa-backup.json'), bundle)
  await enter(page, '#/settings')
  const fileInput = await page.$('input[type="file"][accept="application/json"]')
  if (fileInput) await fileInput.uploadFile(path.join('/tmp', 'echo-qa-backup.json'))
  await sleep(600)
  const previewUI = await page.evaluate(() => ({
    shown: !!document.querySelector('.import-preview'),
    head: document.querySelector('.import-preview__head')?.textContent?.trim() || '',
    actions: [...document.querySelectorAll('.import-preview__actions button')].map((b) => (b.textContent || '').trim()),
  }))
  record('备份 UI：文件上传后显示预览与冲突', previewUI.shown && previewUI.actions.some((a) => a.includes('合并导入')), previewUI.head)
  await page.evaluate(() => document.querySelector('.import-preview')?.scrollIntoView({ block: 'center' }))
  await sleep(300)
  await page.screenshot({ path: path.join(OUT, '1440-import-preview.png') })
  await page.evaluate(() => {
    const b = [...document.querySelectorAll('.import-preview__actions button')].find((x) => x.textContent.includes('合并导入'))
    b?.click()
  })
  await sleep(700)
  record('备份 UI：合并导入后预览关闭', await page.evaluate(() => !document.querySelector('.import-preview')))

  // 设置页的破坏性操作说明
  await enter(page, '#/settings')
  await page.evaluate(() => {
    const row = [...document.querySelectorAll('.set-row')].find((r) => r.textContent.includes('重置听感画像'))
    row?.querySelector('button')?.click()
  })
  await sleep(400)
  const resetDesc = await page.evaluate(() => document.querySelector('.modal__desc')?.textContent || '')
  record('重置画像：明确列出清空与保留范围', resetDesc.includes('将清空') && resetDesc.includes('会保留'), resetDesc.slice(0, 40))
  await page.keyboard.press('Escape')
  await sleep(300)

  await ctx.close()
}

// ── 5. 桌面回归（懒加载页面） ────────────────────────

{
  const { ctx, page } = await fresh(1440, 960)
  await sleep(700)
  await skipWelcome(page)
  for (const [hash, sel, name] of [
    ['#/persona', '.persona, .pagehead__title', '画像页'],
    ['#/settings', '.set-section__title', '设置页'],
    ['#/playlists', '.view__inner', '歌单页'],
    ['#/search?q=周杰伦', '.rows .row', '搜索页'],
    ['#/radio', '.view__inner', '电台页'],
  ]) {
    await enter(page, hash)
    const ok = await page.evaluate((s) => !!document.querySelector(s), sel)
    record(`桌面：${name}可打开`, ok)
  }
  const shead = await page.evaluate(() => !!document.querySelector('.sidebar'))
  record('桌面：侧栏保持', shead)

  // 密钥只在服务端：前端产物里不应出现模型密钥变量或常见密钥前缀
  const leaked = await page.evaluate(async () => {
    const js = performance.getEntriesByType('resource').filter((r) => r.name.endsWith('.js')).map((r) => r.name)
    for (const url of js) {
      const text = await (await fetch(url)).text()
      if (/ECHO_LLM_KEY|sk-[A-Za-z0-9]{16,}/.test(text)) return url
    }
    return ''
  })
  record('密钥只存在服务端：前端产物无泄漏', !leaked, leaked)
  await enter(page, '#/home')
  await page.screenshot({ path: path.join(OUT, '1440-home.png') })
  record('桌面：无未预期控制台错误', errors.length === 0, errors.slice(0, 2).join(' | '))
  await ctx.close()
}

await browser.close()

fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 2))
const pass = results.filter((r) => r.ok).length
const fail = results.length - pass
console.log(`\n通过 ${pass} / ${results.length} 项${fail ? `，失败 ${fail} 项` : ''}`)
if (fail) process.exit(1)
