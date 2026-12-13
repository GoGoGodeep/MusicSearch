// UI 验收：添加到歌单弹窗中的 Apple Music 歌单区（写入真实歌单）
import puppeteer from 'puppeteer-core'
import { execFileSync } from 'node:child_process'
const osa = (s) => { try { return execFileSync('osascript', ['-e', s], { encoding: 'utf8' }).trim() } catch { return '' } }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const B = 'http://localhost:3000'
const OUT = new URL('../design-screenshots/', import.meta.url).pathname
const T = 'Echo UI 测试'
osa(`tell application "Music" to make new user playlist with properties {name:"${T}"}`)

const lib = await fetch(B + '/api/library').then((r) => r.json())
const qt = lib.tracks.find((t) => t.t === '晴天') || lib.tracks[0]

const browser = await puppeteer.launch({
  executablePath: '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  headless: 'new',
  args: ['--no-sandbox', '--window-size=1600,1000'],
  defaultViewport: { width: 1600, height: 1000 },
})
const page = await browser.newPage()
await page.evaluateOnNewDocument((track) => {
  localStorage.setItem('echo.profile.v2', JSON.stringify({ version: 2, taste: {}, liked: [track.id], onboarded: true }))
  localStorage.setItem('echo.user.v1', JSON.stringify({ playlists: [{ id: 'qa_am', name: 'QA AM', desc: '', tracks: [track], createdAt: Date.now(), updatedAt: Date.now() }] }))
}, qt)
await page.goto(B + '/#/playlist/qa_am', { waitUntil: 'networkidle2', timeout: 30000 })
await page.waitForSelector('.row__more', { timeout: 15000 })
await page.click('.row__more')
await sleep(400)
await page.evaluate(() => {
  const b = [...document.querySelectorAll('.menu__item')].find((x) => x.textContent.includes('添加到歌单'))
  b?.click()
})
await sleep(1500)
const modalText = await page.evaluate(() => document.querySelector('.modal')?.innerText || '')
const hasSection = /Apple Music 歌单/.test(modalText) && modalText.includes(T)
console.log((hasSection ? 'PASS' : 'FAIL') + '  弹窗含 Apple Music 歌单区', hasSection ? '' : modalText.slice(0, 120))
await page.screenshot({ path: OUT + 'v4-am-add-modal.png' })
// 点击临时歌单行写入
await page.evaluate((name) => {
  const rows = [...document.querySelectorAll('.modal .menu__item')]
  const row = rows.find((x) => x.textContent.includes(name))
  row?.click()
}, T)
await sleep(2500)
const after = await page.evaluate(() => document.body.innerText)
const added = /已加入 Apple Music/.test(after)
console.log((added ? 'PASS' : 'FAIL') + '  UI 写入成功提示')
await page.screenshot({ path: OUT + 'v4-am-add-done.png' })
const cnt = osa(`tell application "Music" to return (count of every track of user playlist "${T}") as text`)
console.log((cnt === '1' ? 'PASS' : 'FAIL') + '  真实歌单曲目数=1', cnt)
osa(`tell application "Music" to delete user playlist "${T}"`)
await browser.close()
process.exit(hasSection && added && cnt === '1' ? 0 : 1)