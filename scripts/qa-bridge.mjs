/**
 * 桥接链路验收：模拟「线上页面」访问本机 Apple Music。
 *
 * 关键点：页面必须不是回环地址，才会走桥接分支。
 * 做法是用 --host-resolver-rules 把 echo-test.local 指到 127.0.0.1。
 *
 * 前提：主服务跑在 :3000，桥接（scripts/bridge.mjs）已启动。
 */
import fs from 'node:fs'
import puppeteer from 'puppeteer-core'

const EDGE = '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'
const ORIGIN = process.argv[2] || 'http://echo-test.local:3000'
const BRIDGE_URL = fs.readFileSync('data/bridge-url.txt', 'utf8').trim()
const TOKEN = fs.readFileSync('data/bridge-token.txt', 'utf8').trim()

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const args = ['--no-sandbox', '--mute-audio']
// 本地模拟线上：把假域名解析到本机，让页面 hostname 不是回环地址
if (/echo-test\.local/.test(ORIGIN)) args.push('--host-resolver-rules=MAP echo-test.local 127.0.0.1')

const browser = await puppeteer.launch({
  executablePath: EDGE,
  headless: 'new',
  args,
  defaultViewport: { width: 1440, height: 940 },
})

const page = await browser.newPage()
const errs = []
page.on('console', (m) => {
  if (m.type() === 'error') errs.push('CON ' + m.text().slice(0, 160))
})
page.on('pageerror', (e) => errs.push('PAGEERR ' + e.message))
page.on('requestfailed', (r) => {
  const u = r.url()
  if (!/analytics|jsdelivr|mzstatic|itunes|apple\.com/.test(u)) errs.push('FAIL ' + u.slice(0, 90))
})

const text = () => page.evaluate(() => document.body.innerText)

console.log('桥接地址:', BRIDGE_URL)
await page.goto(ORIGIN, { waitUntil: 'domcontentloaded' })
try {
  await page.waitForFunction(() => (document.querySelector('#root')?.children.length ?? 0) > 0, {
    timeout: 45000,
  })
} catch {
  console.log('页面未渲染，诊断信息：')
  console.log(' url:', page.url())
  console.log(' body:', (await text()).replace(/\s+/g, ' ').slice(0, 200))
  console.log(' errors:', errs.slice(0, 8))
  await browser.close()
  process.exit(1)
}
await sleep(900)

// 首次进入会有引导
const hasOnb = await page.$('.onb__chip')
if (hasOnb) {
  await page.evaluate(() => {
    ;[...document.querySelectorAll('.onb__chip')].slice(0, 3).forEach((e) => e.click())
  })
  await sleep(400)
  await page.evaluate(() => document.querySelector('.onb__foot .btn--primary')?.click())
  await page.waitForSelector('.onb__moodcard', { timeout: 15000 })
  await page.evaluate(() => document.querySelector('.onb__moodcard')?.click())
  await sleep(300)
  await page.evaluate(() => {
    const btns = [...document.querySelectorAll('.onb__foot .btn--primary')]
    btns[btns.length - 1]?.click()
  })
  await sleep(3500)
  console.log('引导已完成')
} else {
  console.log('已有档案，跳过引导')
}

// ── 1. 设置页应出现「云端连接本机」 ──
await page.evaluate(() => {
  location.hash = '#/settings'
})
await page.waitForSelector('.set-section', { timeout: 20000 })
await sleep(700)
let body = await text()
const rowText = body.includes('云端连接本机') ? '云端连接本机' : null
console.log('设置页包含桥接行:', !!rowText)

// ── 2. 展开配置、填地址与令牌、保存并测试 ──
await page.evaluate(() => {
  const row = [...document.querySelectorAll('.set-row')].find((r) => r.textContent.includes('云端连接本机'))
  const btn = [...row.querySelectorAll('button')].find((b) => /配置|修改/.test(b.textContent))
  btn?.click()
})
await page.waitForSelector('input[placeholder*="trycloudflare"]', { timeout: 8000 })

const fill = async (selector, value) => {
  const el = await page.$(selector)
  await el.click({ clickCount: 3 })
  await page.keyboard.press('Backspace')
  await el.type(value, { delay: 1 })
}
await fill('input[placeholder*="trycloudflare"]', BRIDGE_URL)
await fill('input[placeholder*="令牌"]', TOKEN)

const formState = await page.evaluate(() => {
  const inputs = [...document.querySelectorAll('.set-section input')]
  const btn = [...document.querySelectorAll('button')].find((b) => b.textContent.includes('保存并测试'))
  return { values: inputs.map((i) => i.value.slice(0, 12)), disabled: !!btn?.disabled }
})
console.log('表单状态:', JSON.stringify(formState))

await page.evaluate(() => {
  const btn = [...document.querySelectorAll('button')].find((b) => b.textContent.includes('保存并测试'))
  btn?.click()
})
// 隧道首次连接需要几秒（TLS + 回源），轮询等结果
await page
  .waitForFunction(
    () => /已连通|令牌不正确|连不上隧道|该地址不是|服务返回|不可用/.test(document.body.innerText),
    { timeout: 30000 }
  )
  .catch(() => {})
body = await text()
const tested = /已连通|令牌不正确|连不上隧道|该地址不是|服务返回|不可用/.exec(body)
const rowStatus = await page.evaluate(() => {
  const row = [...document.querySelectorAll('.set-row')].find((r) => r.textContent.includes('云端连接本机'))
  return row ? row.innerText.replace(/\s+/g, ' ') : '(未找到)'
})
console.log('桥接行状态:', rowStatus)
console.log('测试提示:', tested ? tested[0] : '（成功时面板收起，改用行内状态判断）')
const connected = /已连接/.test(rowStatus)

// ── 3. 打开 Apple Music 弹窗，确认走的是桥接而不是「未连接」 ──
await page.evaluate(() => {
  const btn = [...document.querySelectorAll('.set-row button')].find((b) => /导入歌单|重新导入/.test(b.textContent))
  btn?.click()
})
await page.waitForSelector('.modal__box', { timeout: 10000 })
// 隧道首包慢，等弹窗离开「读取中」状态
await page
  .waitForFunction(
    () => {
      const box = document.querySelector('.modal__box')
      if (!box) return false
      return !/正在读取音乐 App/.test(box.innerText)
    },
    { timeout: 40000 }
  )
  .catch(() => {})
await sleep(400)
const modal = await page.evaluate(() => {
  const m = document.querySelector('.modal__box')
  return m ? m.innerText.replace(/\s+/g, ' ').slice(0, 300) : '(弹窗未打开)'
})
console.log('弹窗内容:', modal)

const verdict = {
  设置行: !!text && rowText !== null,
  连通: connected,
  走桥接: !modal.includes('云端版本尚未连接本机'),
  权限或歌单: /读取音乐 App 失败|权限|个歌单|首/.test(modal),
  console错误: errs.slice(0, 6),
}
console.log('结论:', JSON.stringify(verdict, null, 1))

await browser.close()
