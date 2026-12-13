/**
 * 交互验收脚本
 * ---------------------------------------------------------------
 * 用真实浏览器走一遍关键路径：冷启动建档 → 推荐页 → 播放 →
 * 全屏播放器 → 收藏 → 切页，并抓取控制台错误。
 */

import puppeteer from 'puppeteer-core'
import fs from 'node:fs'

const EDGE = '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'
const BASE = 'http://localhost:8787'

const profile = {
  version: 2,
  taste: {
    e: 0.44, v: 0.52, a: 0.54, d: 0.56, spread: 0.29,
    genres: { 华语流行: 1, 爵士: 0.72, 另类独立: 0.58, 电子: 0.4 },
    tags: { mandopop: 0.9, jazz: 0.7, indie: 0.6, lofi: 0.4 },
    regions: { tw: 1, us: 0.75, jp: 0.5 },
    eras: { '2010': 1, '2000': 0.85, '1990': 0.5 },
    mainstream: 0.62, novelty: 0.58,
  },
  liked: [], disliked: [], playCount: {}, events: [], recent: [], likedTracks: [],
  onboarded: true,
  createdAt: Date.now() - 86400000,
  updatedAt: Date.now(),
  seeds: { genres: ['华语流行', '爵士', '另类独立'], moods: ['calm', 'dreamy'] },
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const browser = await puppeteer.launch({
  executablePath: EDGE,
  headless: 'new',
  args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required', '--mute-audio'],
  defaultViewport: { width: 1440, height: 940 },
})

const page = await browser.newPage()
const errors = []
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(`console: ${m.text()}`)
})
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))

await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' })
await page.evaluate((p) => localStorage.setItem('echo.profile.v2', JSON.stringify(p)), profile)
// 仅改 hash 不会重新加载，必须 reload 才能让档案生效
await page.reload({ waitUntil: 'domcontentloaded' })
// 曲库约 2.5 MB，需等待加载与首次推荐计算完成
await page.waitForSelector('.hero__title', { timeout: 30000 })
await sleep(900)

// ── 1. 推荐页结构 ───────────────────────────────────────────────
const structure = await page.evaluate(() => ({
  hero: !!document.querySelector('.hero__title'),
  heroTitle: document.querySelector('.hero__title')?.textContent,
  rows: document.querySelectorAll('.rows .row').length,
  sections: [...document.querySelectorAll('.section__title')].map((n) => n.textContent),
  genres: [...document.querySelectorAll('.rows .row .row__meta')].slice(0, 8).map((n) => n.textContent),
}))
console.log('▶ 首页结构:', JSON.stringify(structure, null, 1))

// ── 2. 点击播放 ─────────────────────────────────────────────────
await page.click('.hero__actions .btn--primary')
await sleep(3200)

const playState = await page.evaluate(() => {
  const a = document.querySelector('audio') || [...document.querySelectorAll('audio')][0]
  const audioEl = a || window.__echoAudio
  const playerBar = document.querySelector('.player')
  return {
    playerVisible: playerBar ? !playerBar.classList.contains('player--empty') : false,
    nowTitle: document.querySelector('.player__title')?.textContent,
    // 通过 UI 判断播放态：暂停图标出现即说明在播
    playingIcon: !!document.querySelector('.player__play svg rect'),
    audioTagCount: document.querySelectorAll('audio').length,
    audioPaused: audioEl ? audioEl.paused : null,
    audioSrc: audioEl ? audioEl.src.slice(0, 60) : null,
    audioTime: audioEl ? Number(audioEl.currentTime.toFixed(2)) : null,
  }
})
console.log('▶ 播放状态:', JSON.stringify(playState, null, 1))

// ── 3. 全屏播放器 + 频谱 ────────────────────────────────────────
await page.click('.player__now')
await sleep(2200)
const fs_state = await page.evaluate(() => {
  const canvas = document.querySelector('.fsviz')
  let painted = false
  if (canvas) {
    const ctx = canvas.getContext('2d')
    const d = ctx.getImageData(0, 0, canvas.width, Math.min(40, canvas.height)).data
    let nonzero = 0
    for (let i = 3; i < d.length; i += 4) if (d[i] > 8) nonzero++
    painted = nonzero > 40
  }
  return {
    open: !!document.querySelector('.fullscreen'),
    title: document.querySelector('.fstitle')?.textContent,
    spectrumPainted: painted,
    analyzedHint: !!document.body.innerText.includes('实时频谱'),
  }
})
console.log('▶ 全屏播放器:', JSON.stringify(fs_state, null, 1))
await page.screenshot({ path: '/tmp/qa-full.png' })

// ── 4. 收藏 ─────────────────────────────────────────────────────
await page.click('.fscontrols .fsbtn:last-child')
await sleep(700)
const liked = await page.evaluate(() => {
  const raw = JSON.parse(localStorage.getItem('echo.profile.v2') || '{}')
  return { likedCount: (raw.liked || []).length, likedTracks: (raw.likedTracks || []).length }
})
console.log('▶ 收藏后:', JSON.stringify(liked))

await page.keyboard.press('Escape')
await sleep(500)

// ── 5. 其他页面 ─────────────────────────────────────────────────
for (const [hash, label] of [['#/discover', '发现'], ['#/persona', '画像'], ['#/liked', '收藏']]) {
  await page.goto(`${BASE}/${hash}`, { waitUntil: 'networkidle2' })
  await sleep(1100)
  const info = await page.evaluate(() => ({
    title: document.querySelector('.pagehead__title')?.textContent,
    cards: document.querySelectorAll('.grid .card').length,
    chips: document.querySelectorAll('.chip').length,
    empty: !!document.querySelector('.empty'),
  }))
  console.log(`▶ ${label}:`, JSON.stringify(info))
  await page.screenshot({ path: `/tmp/qa-${hash.slice(2)}.png` })
}

// ── 6. 搜索 ─────────────────────────────────────────────────────
await page.goto(`${BASE}/#/discover`, { waitUntil: 'networkidle2' })
await sleep(900)
await page.type('.search input', '陈奕迅')
await sleep(2600)
const searchInfo = await page.evaluate(() => ({
  cards: document.querySelectorAll('.grid .card').length,
  first: document.querySelector('.grid .card__title')?.textContent,
  desc: document.querySelector('.section__desc')?.textContent,
}))
console.log('▶ 搜索:', JSON.stringify(searchInfo))

// ── 7. 移动端 ───────────────────────────────────────────────────
await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true })
await page.goto(`${BASE}/#/home`, { waitUntil: 'networkidle2' })
await sleep(1400)
await page.screenshot({ path: '/tmp/qa-mobile.png' })
const mobile = await page.evaluate(() => ({
  sidebarHidden: getComputedStyle(document.querySelector('.side')).display === 'none',
  bottomBar: getComputedStyle(document.querySelector('.mobilebar')).display,
  heroTitle: document.querySelector('.hero__title')?.textContent,
}))
console.log('▶ 移动端:', JSON.stringify(mobile))

console.log('\n▶ 控制台错误:', errors.length ? errors : '无')
await browser.close()
