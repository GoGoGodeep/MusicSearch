import puppeteer from 'puppeteer-core'
import * as OpenCC from 'opencc-js/t2cn'
const t2s = OpenCC.Converter({ from: 't', to: 'cn' })
const EDGE = '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'
const BASE = process.argv[2] || 'http://localhost:3000/'
const b = await puppeteer.launch({ executablePath: EDGE, headless: 'new', args: ['--no-sandbox', '--mute-audio'], defaultViewport: { width: 1440, height: 1200 } })
const p = await b.newPage()
const errs = []
p.on('pageerror', (e) => errs.push(e.message))
await p.goto(BASE, { waitUntil: 'domcontentloaded' })
await p.waitForSelector('.onb__chip', { timeout: 45000 })
await new Promise((r) => setTimeout(r, 600))
for (const n of ['华语流行', '爵士', '电子']) {
  await p.evaluate((label) => { const el = [...document.querySelectorAll('.onb__chip')].find((e) => e.textContent.trim() === label); if (el) el.click() }, n)
}
await new Promise((r) => setTimeout(r, 300))
await p.evaluate(() => document.querySelector('.onb__foot .btn--primary')?.click())
await p.waitForSelector('.onb__moodcard', { timeout: 8000 })
await p.evaluate(() => { const c = [...document.querySelectorAll('.onb__moodcard')]; c[0]?.click(); c[6]?.click() })
await new Promise((r) => setTimeout(r, 300))
await p.evaluate(() => { const btns = [...document.querySelectorAll('.onb__foot .btn--primary')]; btns[btns.length - 1]?.click() })
await p.waitForSelector('.hero__title', { timeout: 40000 })
await new Promise((r) => setTimeout(r, 1200))

const scan = async (label) => {
  const text = await p.evaluate(() => document.body.innerText)
  const lines = text.split('\n').map((s) => s.trim()).filter(Boolean)
  const trad = lines.filter((l) => t2s(l) !== l)
  const en = lines.filter((l) => /^[A-Za-z0-9 ·\-_/&.'":()]+$/.test(l) && /[A-Za-z]{2,}/.test(l))
  console.log(`[${label}] 行数 ${lines.length} · 繁体 ${trad.length}`)
  if (trad.length) console.log('  繁体:', trad.slice(0, 8).join(' | '))
  console.log('  英文:', en.slice(0, 12).join(' | '))
  return trad.length
}

let bad = 0
bad += await scan('首页')

// 播放第一首并打开全屏播放器（含歌词）
await p.evaluate(() => document.querySelector('.hero__actions .btn--primary')?.click())
await new Promise((r) => setTimeout(r, 1500))
await p.evaluate(() => document.querySelector('.playerbar__now')?.click())
await new Promise((r) => setTimeout(r, 3500))
bad += await scan('全屏播放器+歌词')
const lyricState = await p.evaluate(() => ({
  lines: document.querySelectorAll('.lyric').length,
  state: document.querySelector('.lyrics__state')?.textContent?.trim() || '',
}))
console.log('  歌词行数', lyricState.lines, '状态', lyricState.state)
await p.screenshot({ path: '/tmp/echo-player-after.png' })
await p.evaluate(() => document.querySelector('.np__top .iconbtn')?.click())
await new Promise((r) => setTimeout(r, 400))

for (const [name, hash] of [['歌单', '#/playlists'], ['画像', '#/persona'], ['我的', '#/profile'], ['设置', '#/settings']]) {
  await p.evaluate((h) => { location.hash = h }, hash)
  await new Promise((r) => setTimeout(r, 900))
  bad += await scan(name)
}
await p.screenshot({ path: '/tmp/echo-settings-after.png' })
console.log('页面报错:', errs.length ? errs.slice(0, 5) : '无')
console.log(bad === 0 ? '✅ 未发现繁体' : `❌ 仍有 ${bad} 行繁体`)
await b.close()
