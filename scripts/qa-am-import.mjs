// UI 验收：导入 Apple Music 歌单（多轮重试 + 未命中清单 + 重试未匹配）
// 只读取本机「音乐」App，不写入；生成的歌单只存在于无头浏览器的 localStorage。
import puppeteer from 'puppeteer-core'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const B = process.argv[2] || 'http://localhost:3000'
const OUT = new URL('../design-screenshots/', import.meta.url).pathname

const browser = await puppeteer.launch({
  executablePath: '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  headless: 'new',
  args: ['--no-sandbox', '--window-size=1600,1000'],
  defaultViewport: { width: 1600, height: 1000 },
})
const page = await browser.newPage()
const errs = []
page.on('pageerror', (e) => errs.push('ERR ' + e.message))
page.on('console', (m) => {
  if (m.type() === 'error') errs.push('CON ' + m.text().slice(0, 140))
})

await page.evaluateOnNewDocument(() => {
  localStorage.setItem('echo.profile.v2', JSON.stringify({ version: 2, taste: {}, liked: [], onboarded: true }))
  localStorage.setItem(
    'echo.user.v1',
    JSON.stringify({ playlists: [], savedAlbums: [], followed: [], downloads: [], history: [], settings: {} })
  )
})

await page.goto(B + '/#/playlists', { waitUntil: 'networkidle2', timeout: 30000 })
await sleep(800)
await page.evaluate(() => {
  const b = [...document.querySelectorAll('button')].find((x) => x.textContent.includes('导入 Apple Music 歌单'))
  b?.click()
})
await page.waitForSelector('.am__item', { timeout: 60000 })
const list = await page.evaluate(() =>
  [...document.querySelectorAll('.am__item')].map((e) => ({
    text: e.innerText.replace(/\n+/g, ' · '),
    on: e.classList.contains('am__item--on'),
    disabled: e.disabled,
  }))
)
console.log('歌单列表:', JSON.stringify(list))
await page.screenshot({ path: OUT + 'v5-am-import-list.png' })

await page.evaluate(() => {
  const b = [...document.querySelectorAll('.modal button')].find((x) => x.textContent.includes('导入所选歌单'))
  b?.click()
})
await page.waitForSelector('.am__done', { timeout: 1200000 })

const readDone = () =>
  page.evaluate(() => {
    const modal = document.querySelector('.modal')
    return {
      hint: modal?.querySelector('.am__hint')?.innerText || '',
      misses: [...(modal?.querySelectorAll('.am__list .am__item') || [])].map((e) => e.innerText.replace(/\n+/g, ' · ')),
      buttons: [...(modal?.querySelectorAll('button') || [])].map((b) => b.textContent.trim()),
    }
  })

const done1 = await readDone()
console.log('首轮完成:', JSON.stringify(done1))
await page.screenshot({ path: OUT + 'v5-am-import-done.png' })

let done2 = null
if (done1.buttons.some((b) => b.includes('重试未匹配'))) {
  await page.evaluate(() => {
    const b = [...document.querySelectorAll('.modal button')].find((x) => x.textContent.includes('重试未匹配'))
    b?.click()
  })
  await sleep(1500)
  await page.waitForSelector('.am__done', { timeout: 900000 })
  done2 = await readDone()
  console.log('重试后:', JSON.stringify(done2))
  await page.screenshot({ path: OUT + 'v5-am-import-retry.png' })
}

await page.evaluate(() => {
  const b = [...document.querySelectorAll('.modal button')].find((x) => x.textContent.includes('查看歌单'))
  b?.click()
})
await sleep(1500)
const created = await page.evaluate(() => {
  const raw = localStorage.getItem('echo.user.v1')
  const st = raw ? JSON.parse(raw) : { playlists: [] }
  return st.playlists.map((p) => ({ name: p.name, tracks: p.tracks.length, desc: p.desc }))
})
console.log('已创建歌单:', JSON.stringify(created))
await page.screenshot({ path: OUT + 'v5-am-playlists.png' })

const pass =
  created.length > 0 &&
  created.every((p) => p.tracks > 0) &&
  /匹配 \d+\/\d+ 首/.test(done1.hint) &&
  errs.length === 0
console.log((pass ? 'PASS' : 'FAIL') + '  导入流程', errs.length ? JSON.stringify(errs.slice(0, 5)) : '')
await browser.close()
process.exit(pass ? 0 : 1)
