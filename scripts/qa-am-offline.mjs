// UI 验收：桥接隧道在导入中断开（502 "No tunnel here"）
// 全部 /api/applemusic/* 用 mock 响应，不依赖「媒体与 Apple Music」权限。
// 验证：不刷出整批假「网络异常」、给出明确指引、去设置更新地址后现场可恢复、重试不会扩散。
import puppeteer from 'puppeteer-core'

const B = process.argv[2] || 'http://localhost:3000'
const CHUNK = 8
const tracks = [
  ['summer', 'keshi'],
  ['董小姐', '宋冬野'],
  ['安和桥', '宋冬野'],
  ['避世烈车', '谭咏麟'],
  ['虐心', '徐良 & 孙羽幽'],
  ['山羊', '王以太 & 艾热AIR'],
  ['Crazy Love', '王以太 & 艾热AIR'],
  ['Oversize', '王以太'],
  ['Starboy (feat. Daft Punk)', 'The Weeknd'],
  ['不是真的爱我', '孙燕姿'],
  ['Secrets', 'The Weeknd'],
  ['True Colors', 'The Weeknd'],
  ['Sidewalks (feat. Kendrick Lamar)', 'The Weeknd'],
  ['心烧', '陈奕迅'],
  ['融化', '梁博'],
  ['听海 (Live)', '张学友'],
  ['In Your Eyes', 'The Weeknd'],
  ['你的背包', '陈奕迅'],
  ['不如这样', '陈奕迅'],
  ['左边', '苏打绿'],
  ['人间天堂', '王以太'],
  ['演员', '薛之谦'],
  ['意外', '薛之谦'],
  ['雨天', '孙燕姿'],
].map(([t, ar]) => ({ t, ar, al: '', ms: 0 }))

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
  if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) {
    errs.push('CON ' + m.text().slice(0, 140))
  }
})

await page.evaluateOnNewDocument(() => {
  localStorage.setItem('echo.profile.v2', JSON.stringify({ version: 2, taste: {}, liked: [], onboarded: true }))
  localStorage.setItem(
    'echo.user.v1',
    JSON.stringify({ playlists: [], savedAlbums: [], followed: [], downloads: [], history: [], settings: {} })
  )
})

let matchCalls = 0
await page.setRequestInterception(true)
page.on('request', (req) => {
  const u = req.url()
  if (!u.includes('/api/applemusic/')) return req.continue()
  const json = (body) =>
    req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
  if (u.includes('/status')) return json({ available: true, running: true })
  if (u.includes('/playlists')) return json({ playlists: [{ name: '测试歌单', count: tracks.length, smart: false }] })
  if (u.includes('/tracks')) return json({ tracks })
  if (u.includes('/match')) {
    matchCalls++
    return req.respond({
      status: 502,
      contentType: 'text/html',
      body: '<!doctype html><h1>No tunnel here</h1><p>There is no localhost.run tunnel at this address.</p>',
    })
  }
  return req.continue()
})

const clickText = (text) =>
  page.evaluate((t) => {
    const b = [...document.querySelectorAll('button')].find((x) => x.textContent.includes(t))
    b?.click()
    return !!b
  }, text)

const readDone = () =>
  page.evaluate(() => {
    const modal = document.querySelector('.modal')
    return {
      hint: modal?.querySelector('.am__hint')?.innerText || '',
      text: modal?.innerText || '',
      misses: [...(modal?.querySelectorAll('.am__list .am__item') || [])].length,
      buttons: [...(modal?.querySelectorAll('button') || [])].map((b) => b.textContent.trim()),
      resume: (() => {
        try {
          const v = JSON.parse(sessionStorage.getItem('echo.am.resume.v1') || 'null')
          return v ? { misses: v.misses.length, bridgeDown: v.bridgeDown } : null
        } catch {
          return null
        }
      })(),
    }
  })

const checks = []
const check = (name, ok, extra = '') => {
  checks.push({ name, ok, extra })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  ' + extra : ''}`)
}

await page.goto(B + '/#/playlists', { waitUntil: 'networkidle2', timeout: 30000 })
await clickText('导入')
await page.waitForSelector('.am__item', { timeout: 15000 })
await clickText('导入所选歌单')
await page.waitForSelector('.am__done', { timeout: 60000 })
const done = await readDone()

check('完成页提示桥接断开', done.text.includes('本机桥接在导入中断开'))
check('完成页不刷出假未匹配', done.misses === 0 && done.text.includes(`另有 ${tracks.length} 首因桥接断开尚未检索`), `list=${done.misses}/${tracks.length}`)
check('提供「更新桥接地址」入口', done.buttons.some((b) => b.includes('更新桥接地址')))
check('现场已保存到 sessionStorage', !!done.resume && done.resume.misses === tracks.length && done.resume.bridgeDown, JSON.stringify(done.resume))
check('未向坏地址反复刷请求', matchCalls === 1, `matchCalls=${matchCalls}`)

await clickText('更新桥接地址')
await page.waitForFunction(() => location.hash.startsWith('#/settings'), { timeout: 15000 })
check('跳转设置页且不清除现场', await page.evaluate(() => !!sessionStorage.getItem('echo.am.resume.v1')))

await page.evaluate(() => { location.hash = '#/playlists' })
await new Promise((r) => setTimeout(r, 600))
await clickText('导入')
await page.waitForSelector('.am__done', { timeout: 15000 })
const resumed = await readDone()
check('回到弹窗直接恢复未完成清单', resumed.misses === done.misses && resumed.text.includes('本机桥接在导入中断开'))

await clickText('重试未匹配')
await page.waitForSelector('.am__done', { timeout: 30000 })
const retried = await readDone()
check('重试失败不扩散假未匹配', retried.misses === done.misses, `misses=${retried.misses}`)
check('重试仍给出断连指引', retried.text.includes('本机桥接在导入中断开'))
check('控制台无错误', errs.length === 0, errs.slice(0, 3).join(' | '))

const pass = checks.every((c) => c.ok)
console.log(`\n${pass ? 'PASS' : 'FAIL'}  ${checks.filter((c) => c.ok).length}/${checks.length} 项`)
await browser.close()
process.exit(pass ? 0 : 1)
