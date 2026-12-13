/**
 * 第三轮性能测量（可与基线对比）
 * ---------------------------------------------------------------
 * 全部指标基于「同一台机器、同一份曲库、同一份构建产物、无节流」的真实浏览器，
 * 每项重复 RUNS 次，输出中位数与样本。
 *
 * 指标定义：
 *   cold     首次导航（清空 localStorage / IndexedDB / HTTP 缓存）→ 首页主视觉标题可见
 *   warm     同一浏览器再次导航（允许 IndexedDB 曲库缓存与 HTTP 缓存命中）→ 主视觉可见
 *   reroll   点击「换一批」→ 精选网格内容变化
 *   search   打开搜索浮层、输入关键词 → 第一条歌曲命中出现
 *   playable 点击首页播放按钮 → 音频 currentTime 首次 > 0.15s
 *
 * 用法：npm run build && node server/index.js
 *       node scripts/perf-v13.mjs [--label baseline|after] [--json out.json]
 */
import puppeteer from 'puppeteer-core'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const EDGE = process.env.CHROME || '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'
const BASE = process.env.BASE || 'http://localhost:3000'
const RUNS = Number(process.env.RUNS || 5)
const label = process.argv.includes('--label') ? process.argv[process.argv.indexOf('--label') + 1] : 'run'
const jsonOut = process.argv.includes('--json') ? process.argv[process.argv.indexOf('--json') + 1] : null
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const browser = await puppeteer.launch({
  executablePath: EDGE,
  headless: 'new',
  args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required', '--mute-audio'],
  defaultViewport: { width: 1440, height: 960, deviceScaleFactor: 1 },
})

function median(xs) {
  const a = [...xs].sort((x, y) => x - y)
  if (!a.length) return null
  return a[Math.floor(a.length / 2)]
}

/** 清空全部站点数据（存储 + 缓存），确保每次冷启动一致 */
async function wipe(page) {
  const client = await page.createCDPSession()
  await client.send('Network.enable')
  await client.send('Network.clearBrowserCache')
  await client.send('Network.clearBrowserCookies')
  await client.send('Storage.clearDataForOrigin', { origin: BASE, storageTypes: 'all' })
}

async function waitFor(page, fn, timeout = 15000) {
  const t0 = Date.now()
  while (Date.now() - t0 < timeout) {
    if (await page.evaluate(fn)) return Date.now() - t0
    await sleep(16)
  }
  return null
}

async function coldRun() {
  const page = await browser.newPage()
  await page.goto('about:blank')
  await wipe(page)
  const t0 = Date.now()
  await page.goto(BASE, { waitUntil: 'domcontentloaded' })
  const ms = await waitFor(
    page,
    () => !!document.querySelector('.hero2__title') || !!document.querySelector('.welcomepage'),
    20000
  )
  await page.close()
  return ms ?? Date.now() - t0
}

/** 欢迎页 → 点「开始探索」，确保后续测量处于已进入首页的状态 */
async function ensureHome(page) {
  const welcome = await page.$('.welcomepage')
  if (welcome) {
    await page.evaluate(() => {
      const b = [...document.querySelectorAll('.welcomeopt')].find((x) => (x.textContent || '').includes('开始探索'))
      b?.click()
    })
  }
  await waitFor(page, () => !!document.querySelector('.hero2__title'), 15000)
}

async function warmRun() {
  // 同一浏览器上下文里第二次导航：HTTP 缓存与 IndexedDB 曲库缓存均已存在
  const page = await browser.newPage()
  await page.goto(BASE, { waitUntil: 'domcontentloaded' })
  await waitFor(page, () => !!document.querySelector('.hero2__title') || !!document.querySelector('.welcomepage'))
  await ensureHome(page)
  const t0 = Date.now()
  await page.goto(BASE, { waitUntil: 'domcontentloaded' })
  const ms = await waitFor(page, () => !!document.querySelector('.hero2__title'), 15000)
  await page.close()
  return ms ?? Date.now() - t0
}

async function openHome(page) {
  await page.goto(BASE, { waitUntil: 'domcontentloaded' })
  await waitFor(page, () => !!document.querySelector('.hero2__title') || !!document.querySelector('.welcomepage'), 15000)
  await ensureHome(page)
  await sleep(400)
}

async function rerollRun() {
  const page = await browser.newPage()
  await openHome(page)
  const before = await page.evaluate(
    () => [...document.querySelectorAll('.pickgrid .pickcard__title, .pickgrid .card__title')].map((e) => e.textContent).join('|')
  )
  const ms = await page.evaluate(async (prev) => {
    const btn = [...document.querySelectorAll('button')].find((b) => (b.textContent || '').includes('换一批'))
    if (!btn) return -1
    const t = performance.now()
    btn.click()
    return new Promise((resolve) => {
      let n = 0
      const iv = setInterval(() => {
        const now = [...document.querySelectorAll('.pickgrid .pickcard__title, .pickgrid .card__title')]
          .map((e) => e.textContent)
          .join('|')
        if (now && now !== prev) {
          clearInterval(iv)
          resolve(performance.now() - t)
        }
        if (++n > 400) {
          clearInterval(iv)
          resolve(-1)
        }
      }, 16)
    })
  }, before)
  await page.close()
  return ms
}

async function searchRun(q = '周杰伦') {
  const page = await browser.newPage()
  await openHome(page)
  const ms = await page.evaluate(async (query) => {
    const trigger = document.querySelector('.topbar__search')
    if (!trigger) return -1
    trigger.click()
    await new Promise((r) => setTimeout(r, 120))
    const input = document.querySelector('.searchpanel input')
    if (!input) return -1
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
    setter.call(input, query)
    input.dispatchEvent(new Event('input', { bubbles: true }))
    const t = performance.now()
    return new Promise((resolve) => {
      let n = 0
      const iv = setInterval(() => {
        if (document.querySelector('.searchhit')) {
          clearInterval(iv)
          resolve(performance.now() - t)
        }
        if (++n > 500) {
          clearInterval(iv)
          resolve(-1)
        }
      }, 16)
    })
  }, q)
  await page.close()
  return ms
}

async function playableRun() {
  const page = await browser.newPage()
  await openHome(page)
  const ms = await page.evaluate(async () => {
    const btn = document.querySelector('.hero2__actions .btn--primary')
    if (!btn) return -1
    const t = performance.now()
    btn.click()
    return new Promise((resolve) => {
      let n = 0
      const iv = setInterval(() => {
        const p = window.__echo?.player
        if (p && p.getSnapshot().playing && p.getTime() > 0.15) {
          clearInterval(iv)
          resolve(performance.now() - t)
        }
        if (++n > 900) {
          clearInterval(iv)
          resolve(-1)
        }
      }, 16)
    })
  })
  await page.close()
  return ms
}

const samples = { cold: [], warm: [], reroll: [], search: [], playable: [] }
for (let i = 0; i < RUNS; i++) {
  samples.cold.push(await coldRun())
  process.stdout.write(`cold ${i + 1}/${RUNS} `)
}
console.log('')
for (let i = 0; i < Math.min(3, RUNS); i++) samples.warm.push(await warmRun())
for (let i = 0; i < Math.min(3, RUNS); i++) samples.reroll.push(await rerollRun())
for (let i = 0; i < Math.min(3, RUNS); i++) samples.search.push(await searchRun())
for (let i = 0; i < Math.min(3, RUNS); i++) samples.playable.push(await playableRun())

await browser.close()

const summary = {
  label,
  at: new Date().toISOString(),
  runs: RUNS,
  metrics: Object.fromEntries(
    Object.entries(samples).map(([k, v]) => {
      const valid = v.filter((x) => typeof x === 'number' && x >= 0)
      return [k, { median: median(valid), samples: v, valid: valid.length }]
    })
  ),
}
console.log(`\n== 性能（${label}）==`)
for (const [k, v] of Object.entries(summary.metrics)) {
  console.log(`${k.padEnd(9)} 中位数 ${v.median == null ? '—' : Math.round(v.median) + ' ms'}  ${JSON.stringify(v.samples.map((x) => (x == null ? null : Math.round(x))))}`)
}
if (jsonOut) {
  const p = path.resolve(__dirname, '..', jsonOut)
  fs.mkdirSync(path.dirname(p), { recursive: true })
  fs.writeFileSync(p, JSON.stringify(summary, null, 2))
  console.log('已写入', p)
}
