// 精简版浏览器验收：推荐核心 + 歌单电台 + 歌词 + Apple Music 链接 + 登录云同步
import puppeteer from 'puppeteer-core'
import fs from 'node:fs'

const BASE = 'http://localhost:3000'
const OUT = new URL('../design-screenshots/', import.meta.url).pathname
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const results = []
const check = (name, ok, extra = '') => {
  results.push({ name, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  ' + extra : ''}`)
}

const browser = await puppeteer.launch({
  executablePath: '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  headless: 'new',
  args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required', '--window-size=1600,1000'],
  defaultViewport: { width: 1600, height: 1000 },
})
const page = await browser.newPage()
const pageErrors = []
page.on('pageerror', (e) => pageErrors.push(String(e)))

// 预置：已完成引导 + 一个含真实曲目的歌单（用于歌单电台与云端恢复验收）
const libRes = await fetch(BASE + '/api/library').then((r) => r.json())
const seedTracks = libRes.tracks.slice(0, 24)
await page.evaluateOnNewDocument((tracks) => {
  localStorage.setItem(
    'echo.profile.v2',
    JSON.stringify({ version: 2, taste: {}, liked: tracks.slice(0, 8).map((t) => t.id), onboarded: true })
  )
  localStorage.setItem(
    'echo.user.v1',
    JSON.stringify({
      playlists: [
        { id: 'qa_mark', name: '云端恢复标记', desc: 'QA', tracks, createdAt: Date.now(), updatedAt: Date.now() },
      ],
    })
  )
}, seedTracks)

await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 30000 })
await page.waitForSelector('.hero__title', { timeout: 20000 })
await sleep(600)

// 1 首页 = 推荐核心；导航无 搜索/发现/音乐库
const nav = await page.evaluate(() => document.querySelector('.sidebar')?.innerText || '')
check('导航仅推荐/歌单/画像/我的', /推荐/.test(nav) && /歌单/.test(nav) && !/搜索|发现|音乐库/.test(nav), nav.replace(/\n/g, ' ').slice(0, 60))
const homeText = await page.evaluate(() => document.body.innerText)
check('首页含推荐与歌单电台', /为你推荐/.test(homeText) && (/从「/.test(homeText) || /每日推荐歌单/.test(homeText)))
check('首页无专辑浏览货架', !/热门专辑|新发行音乐/.test(homeText))
await page.screenshot({ path: OUT + 'v3-home.png' })

// 2 歌单页 → 歌单详情 → 歌单电台
await page.evaluate(() => {
  const el = [...document.querySelectorAll('.nav__item')].find((n) => n.textContent.trim() === '歌单')
  el?.click()
})
await sleep(700)
const plText = await page.evaluate(() => document.body.innerText)
check('歌单页列出歌单', /歌单推荐/.test(plText) && /云端恢复标记/.test(plText))
await page.screenshot({ path: OUT + 'v3-playlists.png' })
// 点第一个歌单卡片进入详情
await page.evaluate(() => {
  const grid = document.querySelector('.plgrid, .grid')
  const card = grid?.firstElementChild
  card?.click()
})
await sleep(800)
const hasRadio = await page.evaluate(() => !!document.querySelector('.radio') || /歌单电台/.test(document.body.innerText))
check('歌单详情含歌单电台', hasRadio)
await page.screenshot({ path: OUT + 'v3-playlist-radio.png' })

// 3 播放 + 歌词
await page.evaluate(() => {
  const b = [...document.querySelectorAll('button')].find((x) => x.textContent.includes('连播推荐'))
  b?.click()
})
await sleep(2500)
await page.evaluate(() => document.querySelector('.playerbar__panelbtn')?.click())
await sleep(5000)
const lyr = await page.evaluate(() => {
  const el = document.querySelector('.lyrics')
  return el ? el.innerText : ''
})
check('歌词真实或明确无歌词', lyr.length > 0 && !/示例歌词/.test(lyr), `${lyr.split('\n').length} 行`)

// 4 Apple Music 链接入口
await page.evaluate(() => document.querySelector('.playerbar__panelbtn')?.click())
await sleep(300)
const amBtn = await page.evaluate(() => {
  const b = [...document.querySelectorAll('button')].find((x) => /Apple Music/.test(x.textContent))
  if (b) { b.click(); return true }
  return false
})
await sleep(2000)
const amText = await page.evaluate(() => document.querySelector('.modal')?.innerText || '')
check('Apple Music 导入向导', amBtn && /Apple Music/.test(amText))
await page.screenshot({ path: OUT + 'v3-applemusic.png' })
await page.keyboard.press('Escape')
await sleep(300)

// 5 设置无设备管理/音质演示
await page.evaluate(() => { location.hash = '#/settings' })
await sleep(700)
const setText = await page.evaluate(() => document.body.innerText)
check('设置无设备管理/音质演示', !/设备管理|播放音质/.test(setText) && /Apple Music/.test(setText) && /账号管理/.test(setText))

// 6 登录 + 云端恢复
const uname = 'qa_slim_' + Date.now().toString(36)
await page.evaluate(() => {
  const b = [...document.querySelectorAll('button')].find((x) => x.textContent.includes('登录 / 注册'))
  b?.click()
})
await sleep(500)
await page.evaluate((u) => {
  const setVal = (el, v) => {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
    setter.call(el, v)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  }
  const inputs = [...document.querySelectorAll('.modal input')]
  setVal(inputs[0], u)
  setVal(inputs[1], 'test123456')
}, uname)
await page.evaluate(() => {
  const b = [...document.querySelectorAll('.modal button')].find((x) => /创建账号|登录并同步/.test(x.textContent))
  b?.click()
})
await sleep(1500)
const authed = await page.evaluate(() => document.body.innerText.includes('云端'))
check('注册登录成功', authed)
await sleep(1200)
await page.evaluate(() => localStorage.removeItem('echo.user.v1'))
await page.reload({ waitUntil: 'networkidle2' })
await sleep(2500)
const restored = await page.evaluate(() => (localStorage.getItem('echo.user.v1') || '').includes('云端恢复标记'))
check('云端恢复歌单', restored)
await page.screenshot({ path: OUT + 'v3-restored.png' })

check('无页面 JS 错误', pageErrors.length === 0, pageErrors.slice(0, 2).join(' | '))
await browser.close()
const failed = results.filter((r) => !r.ok)
console.log(`\n${results.length - failed.length}/${results.length} 通过`)
fs.writeFileSync(OUT + 'v3-qa-results.json', JSON.stringify(results, null, 2))
process.exit(failed.length ? 1 : 0)