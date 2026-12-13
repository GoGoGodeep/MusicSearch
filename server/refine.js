/**
 * 曲库精炼器
 * ---------------------------------------------------------------
 * 两步处理：
 *   1. 补采：韩国区接口不返回数据，改由日本 / 美国区补足 K-Pop
 *   2. 均衡：按流派配额抽样，避免 Pop 这类大流派吃掉候选池
 *
 * 运行：node server/refine.js
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { deriveMood, clamp01, coreGenre } from './taxonomy.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const LIB = path.resolve(__dirname, '..', 'data', 'library.json')

const AUGMENT = [
  { term: 'k-pop', country: 'jp' },
  { term: 'kpop', country: 'jp' },
  { term: 'blackpink', country: 'jp' },
  { term: 'bts', country: 'jp' },
  { term: 'newjeans', country: 'jp' },
  { term: 'twice', country: 'jp' },
  { term: '아이유', country: 'jp' },
  { term: 'stray kids', country: 'jp' },
  { term: 'seventeen', country: 'jp' },
  { term: 'korean pop', country: 'us' },
]

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function pickArtwork(url) {
  if (!url) return ''
  return url.replace(/\/\d+x\d+bb\.(jpg|png)$/, '/400x400bb.$1')
}

async function fetchTerm(term, country) {
  const url = new URL('https://itunes.apple.com/search')
  url.searchParams.set('term', term)
  url.searchParams.set('entity', 'song')
  url.searchParams.set('limit', '200')
  url.searchParams.set('country', country)
  url.searchParams.set('explicit', 'No')
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'EchoTaste/1.0' },
      signal: AbortSignal.timeout(20000),
    })
    if (!res.ok) return []
    const json = await res.json()
    return Array.isArray(json.results) ? json.results : []
  } catch {
    return []
  }
}

function toTrack(raw, term, country, idx) {
  if (!raw.previewUrl || !raw.artworkUrl100 || !raw.trackName || !raw.artistName) return null
  const ms = Number(raw.trackTimeMillis) || 0
  if (ms < 45000 || ms > 1500000) return null
  const year = Number(String(raw.releaseDate || '').slice(0, 4)) || 0
  if (year && (year < 1930 || year > 2027)) return null

  const mood = deriveMood(raw.primaryGenreName, [term], year)
  const rel = 1 - idx / 200

  return {
    id: raw.trackId,
    t: String(raw.trackName).slice(0, 120),
    ar: String(raw.artistName).slice(0, 90),
    al: String(raw.collectionName || '').slice(0, 120),
    g: raw.primaryGenreName || '',
    y: year,
    ms,
    art: pickArtwork(raw.artworkUrl100),
    p: raw.previewUrl,
    r: country,
    e: mood.e,
    v: mood.v,
    a: mood.a,
    d: mood.d,
    pop: clamp01(0.35 + rel * 0.4),
    tags: mood.tags,
    ex: raw.trackExplicitness === 'explicit' ? 1 : 0,
  }
}

/** 按核心流派样本量分配保留额度；亚洲流行样本稀少给予更高留存比例，但设上限 */
function quota(count, cg) {
  let q
  if (count >= 1200) q = 300
  else if (count >= 700) q = 230
  else if (count >= 350) q = 175
  else if (count >= 150) q = 120
  else if (count >= 60) q = 64
  else if (count >= 25) q = 34
  else if (count >= 10) q = 18
  else q = 8

  if (['华语流行', '粤语流行', '日本流行', '韩国流行', '动漫游戏'].includes(cg)) {
    q = Math.min(340, Math.max(q, Math.round(count * 0.72)))
  }
  return q
}

async function main() {
  const lib = JSON.parse(fs.readFileSync(LIB, 'utf8'))
  console.log(`▶ 现有曲库：${lib.count} 首`)

  // ── 1. 补采 ────────────────────────────────────────────────────
  const SKIP_AUGMENT = process.argv.includes('--rebalance')
  const byId = new Map(lib.tracks.map((t) => [t.id, t]))
  const titleKey = new Set(
    lib.tracks.map((t) => `${t.t.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]/g, '')}|${t.ar.toLowerCase()}`)
  )

  let added = 0
  if (!SKIP_AUGMENT) {
    for (const q of AUGMENT) {
    const rows = await fetchTerm(q.term, q.country)
    for (let i = 0; i < rows.length; i++) {
      const t = toTrack(rows[i], q.term, q.country, i)
      if (!t || byId.has(t.id)) continue
      const key = `${t.t.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]/g, '')}|${t.ar.toLowerCase()}`
      if (titleKey.has(key)) continue
      titleKey.add(key)
      byId.set(t.id, t)
      added++
    }
    console.log(`  补采 ${q.term} (${q.country}) → 新增 ${added} 累计 ${byId.size}`)
    await sleep(2200)
    }
  }

  const all = [...byId.values()]

  // ── 2. 核心流派归一化 ──────────────────────────────────────────
  // 原始流派名会随区域本地化（Rock / 搖滾 / ロック），统一收敛到规范名
  for (const t of all) {
    t.cg = coreGenre(t.g).name
  }

  // ── 3. 流派分组与配额均衡 ──────────────────────────────────────
  const groups = new Map()
  for (const t of all) {
    const g = t.cg || '其他'
    const arr = groups.get(g)
    if (arr) arr.push(t)
    else groups.set(g, [t])
  }

  // 组内按主流度排序，取 head 保留；实时榜单曲目无条件保留，保证新鲜度
  const kept = []
  const report = []
  for (const [g, list] of groups) {
    list.sort((a, b) => (b.chart ? 1 : 0) - (a.chart ? 1 : 0) || b.pop - a.pop)
    const cap = quota(list.length, g)
    const take = list.slice(0, Math.min(cap, list.length))
    for (const t of list.slice(cap)) {
      if (t.chart) take.push(t)
    }
    kept.push(...take)
    report.push({ g, total: list.length, kept: take.length })
  }

  kept.sort((a, b) => (b.chart ? 1 : 0) - (a.chart ? 1 : 0) || b.pop - a.pop)

  // ── 3b. 剔除素材库 / 功能性音乐 ───────────────────────────────
  // 场景关键词检索会带进批量生产的背景音乐，它们的流派与情绪标签
  // 看似完美匹配，实际缺乏辨识度，会挤占真人作品的推荐位
  const JUNK_ARTIST =
    /(relaxing|spa\b|nature sounds|white noise|karaoke|tribute|mindfulness|meditation|sleep (aid|music)|study (aid|music)|academy$|academy\b|lullaby (baby|version)|music for (sleep|study|massage|yoga)|sounds of nature|rain sounds|ocean sounds)/i
  const JUNK_TITLE = /^(smooth jazz|jazz|rock|pop|chill|chillout|relax|relaxing|sleep|study|focus|ambient|piano music|background music|instrumental)$/i

  const before = kept.length
  for (let i = kept.length - 1; i >= 0; i--) {
    const t = kept[i]
    if (JUNK_ARTIST.test(t.ar) || JUNK_TITLE.test(t.t.trim())) kept.splice(i, 1)
  }
  console.log(`  剔除素材库曲目：${before - kept.length} 首`)

  // ── 3c. 同流派内同名曲目限量 ──────────────────────────────────
  // 同一核心流派内同名曲最多保留 2 首，否则推荐流观感会明显变差
  const titleBudget = new Map()
  const deduped = []
  for (const t of kept) {
    const key = `${t.cg}|${t.t.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]/g, '')}`
    const n = titleBudget.get(key) || 0
    if (n >= 2) continue
    titleBudget.set(key, n + 1)
    deduped.push(t)
  }
  kept.length = 0
  kept.push(...deduped)

  // ── 3. 统计与落盘 ──────────────────────────────────────────────
  const genreHist = {}
  const regionHist = {}
  for (const t of kept) {
    genreHist[t.cg || '其他'] = (genreHist[t.cg || '其他'] || 0) + 1
    regionHist[t.r] = (regionHist[t.r] || 0) + 1
  }

  const payload = {
    builtAt: new Date().toISOString(),
    count: kept.length,
    tracks: kept,
  }
  fs.writeFileSync(LIB, JSON.stringify(payload))
  const sizeMB = (fs.statSync(LIB).size / 1024 / 1024).toFixed(2)

  console.log(`\n✅ 精炼完成：${all.length} → ${kept.length} 首 / ${sizeMB} MB`)
  console.log('  区域:', Object.entries(regionHist).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}:${v}`).join('  '))
  console.log('\n  流派（保留/原有）:')
  report
    .sort((a, b) => b.kept - a.kept)
    .forEach((r) => console.log(`    ${r.g.padEnd(22)} ${String(r.kept).padStart(4)} / ${r.total}`))
}

main().catch((e) => {
  console.error('精炼失败:', e)
  process.exit(1)
})
