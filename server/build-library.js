/**
 * 曲库采集器
 * ---------------------------------------------------------------
 * 通过 iTunes 公开搜索接口（无需授权密钥）按语义维度聚合曲目，
 * 去重后推导听感特征，产出 data/library.json 供推荐引擎消费。
 *
 * 运行：node server/build-library.js [--max=80] [--fast]
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { deriveMood, QUERY_MOOD, clamp01 } from './taxonomy.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const OUT_DIR = path.join(ROOT, 'data')

const ARGS = process.argv.slice(2)
const FAST = ARGS.includes('--fast')
const MAXQ = Number((ARGS.find((a) => a.startsWith('--max=')) || '').split('=')[1]) || 999

// ── 查询种子 ────────────────────────────────────────────────────────
// 每个查询取 limit 首，term 本身携带语义，命中的曲目会用 QUERY_MOOD 做软修正
const QUERIES = [
  // 欧美主流 / 摇滚
  { term: 'pop hits', country: 'us' },
  { term: 'top hits', country: 'us' },
  { term: 'rock', country: 'us' },
  { term: 'indie rock', country: 'us' },
  { term: 'alternative', country: 'us' },
  { term: 'classic rock', country: 'us' },
  { term: 'punk rock', country: 'us' },
  { term: 'metal', country: 'us' },
  { term: 'grunge', country: 'us' },
  { term: 'post rock', country: 'us' },

  // 电子
  { term: 'electronic', country: 'us' },
  { term: 'house music', country: 'us' },
  { term: 'techno', country: 'us' },
  { term: 'trance', country: 'us' },
  { term: 'dubstep', country: 'us' },
  { term: 'drum and bass', country: 'us' },
  { term: 'synthwave', country: 'us' },
  { term: 'ambient', country: 'us' },
  { term: 'downtempo', country: 'us' },
  { term: 'trip hop', country: 'us' },

  // 嘻哈 / R&B / 灵魂
  { term: 'hip hop', country: 'us' },
  { term: 'rap', country: 'us' },
  { term: 'trap', country: 'us' },
  { term: 'lofi hip hop', country: 'us' },
  { term: 'r&b', country: 'us' },
  { term: 'soul', country: 'us' },
  { term: 'funk', country: 'us' },
  { term: 'disco', country: 'us' },
  { term: 'neo soul', country: 'us' },

  // 爵士 / 古典 / 蓝调
  { term: 'jazz', country: 'us' },
  { term: 'smooth jazz', country: 'us' },
  { term: 'vocal jazz', country: 'us' },
  { term: 'blues', country: 'us' },
  { term: 'classical', country: 'us' },
  { term: 'piano', country: 'us' },
  { term: 'orchestra', country: 'us' },

  // 民谣 / 乡村
  { term: 'folk', country: 'us' },
  { term: 'acoustic', country: 'us' },
  { term: 'country', country: 'us' },
  { term: 'singer songwriter', country: 'us' },

  // 世界
  { term: 'reggae', country: 'us' },
  { term: 'latin', country: 'us' },
  { term: 'bossa nova', country: 'us' },
  { term: 'afrobeat', country: 'us' },
  { term: 'amapiano', country: 'us' },
  { term: 'reggaeton', country: 'us' },
  { term: 'flamenco', country: 'us' },

  // 场景 / 情绪
  { term: 'study music', country: 'us' },
  { term: 'workout', country: 'us' },
  { term: 'sleep', country: 'us' },
  { term: 'chill', country: 'us' },
  { term: 'sad', country: 'us' },
  { term: 'happy', country: 'us' },
  { term: 'party', country: 'us' },
  { term: 'rainy day', country: 'us' },
  { term: 'late night', country: 'us' },
  { term: 'coffee shop', country: 'us' },
  { term: 'road trip', country: 'us' },

  // 年代 / 原声
  { term: '80s hits', country: 'us' },
  { term: '90s hits', country: 'us' },
  { term: 'oldies', country: 'us' },
  { term: 'soundtrack', country: 'us' },
  { term: 'anime', country: 'us' },

  // 华语
  { term: '華語流行', country: 'tw' },
  { term: '抒情', country: 'tw' },
  { term: '情歌', country: 'tw' },
  { term: '華語搖滾', country: 'tw' },
  { term: '獨立音樂', country: 'tw' },
  { term: '華語嘻哈', country: 'tw' },
  { term: '華語電子', country: 'tw' },
  { term: '經典老歌', country: 'tw' },

  // 粤语
  { term: '粵語流行', country: 'hk' },
  { term: '粵語情歌', country: 'hk' },
  { term: '廣東歌', country: 'hk' },
  { term: '香港搖滾', country: 'hk' },

  // 日本 / 韩国
  { term: 'j-pop', country: 'jp' },
  { term: 'シティポップ', country: 'jp' },
  { term: 'アニソン', country: 'jp' },
  { term: '邦楽ロック', country: 'jp' },
  { term: 'k-pop', country: 'kr' },
  { term: '발라드', country: 'kr' },
  { term: 'korean indie', country: 'kr' },

  // 欧洲 / 南亚
  { term: 'britpop', country: 'gb' },
  { term: 'grime', country: 'gb' },
  { term: 'french pop', country: 'fr' },
  { term: 'chanson', country: 'fr' },
  { term: 'german pop', country: 'de' },
  { term: 'mpb', country: 'br' },
  { term: 'bollywood', country: 'in' },
  { term: 'punjabi', country: 'in' },
]

const LIMIT = 200
const GAP_MS = FAST ? 900 : 3000

// ── Apple Music 官方实时榜单（most-played RSS）─────────────────────
// 搜索接口的结果偏向历史热门，新歌覆盖不足；榜单feed每日更新，
// 能稳定带入当前最热与最新发行的曲目。单地区失败不影响整体。
const CHART_REGIONS = ['us', 'gb', 'jp', 'kr', 'tw', 'hk', 'cn', 'de', 'fr', 'br', 'in', 'au']
const CHART_SIZE = 50

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function fetchChart(region) {
  const url = `https://rss.marketingtools.apple.com/api/v2/${region}/music/most-played/${CHART_SIZE}/songs.json`
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'EchoTaste/1.0 (personal music discovery)' },
      signal: AbortSignal.timeout(12000),
    })
    if (!res.ok) return []
    const json = await res.json()
    const rows = json?.feed?.results
    return Array.isArray(rows) ? rows : []
  } catch {
    return []
  }
}

/** 榜单只给 id / 名称 / 封面，用 lookup 批量补全试听与元数据 */
async function lookupIds(ids, country) {
  const url = new URL('https://itunes.apple.com/lookup')
  url.searchParams.set('id', ids.join(','))
  url.searchParams.set('country', country)
  url.searchParams.set('entity', 'song')
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': 'EchoTaste/1.0 (personal music discovery)' },
        signal: AbortSignal.timeout(20000),
      })
      if (res.status === 429 || res.status === 403) {
        await sleep(6000 * (attempt + 1))
        continue
      }
      if (!res.ok) return []
      const json = await res.json()
      return Array.isArray(json.results) ? json.results : []
    } catch {
      await sleep(2000)
    }
  }
  return []
}

async function fetchQuery({ term, country }) {
  const url = new URL('https://itunes.apple.com/search')
  url.searchParams.set('term', term)
  url.searchParams.set('entity', 'song')
  url.searchParams.set('limit', String(LIMIT))
  url.searchParams.set('country', country)
  url.searchParams.set('explicit', 'No')

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': 'EchoTaste/1.0 (personal music discovery)' },
        signal: AbortSignal.timeout(20000),
      })
      if (res.status === 429 || res.status === 403) {
        process.stdout.write(`  ! ${res.status} 限流，退避 ${8 * (attempt + 1)}s\n`)
        await sleep(8000 * (attempt + 1))
        continue
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const json = await res.json()
      return Array.isArray(json.results) ? json.results : []
    } catch (err) {
      if (attempt === 2) {
        process.stdout.write(`  ! ${term} 失败: ${err.message}\n`)
        return []
      }
      await sleep(2500)
    }
  }
  return []
}

function pickArtwork(url) {
  if (!url) return ''
  return url.replace(/\/\d+x\d+bb\.(jpg|png)$/, '/400x400bb.$1')
}

function normalize(raw, term, country, idx) {
  if (!raw.previewUrl || !raw.artworkUrl100) return null
  if (!raw.trackName || !raw.artistName) return null
  const ms = Number(raw.trackTimeMillis) || 0
  if (ms < 45000 || ms > 1500000) return null
  const year = Number(String(raw.releaseDate || '').slice(0, 4)) || 0
  if (year && (year < 1930 || year > 2027)) return null

  return {
    id: raw.trackId,
    title: String(raw.trackName).slice(0, 120),
    artist: String(raw.artistName).slice(0, 90),
    album: String(raw.collectionName || '').slice(0, 120),
    genre: raw.primaryGenreName || '',
    year,
    ms,
    art: pickArtwork(raw.artworkUrl100),
    preview: raw.previewUrl,
    region: country,
    _rank: idx,
    _term: term,
    _explicit: raw.trackExplicitness === 'explicit',
  }
}

async function main() {
  const queries = QUERIES.slice(0, MAXQ)
  console.log(`▶ 开始采集：${queries.length} 个查询 × ${LIMIT} 首\n`)

  /** @type {Map<number, any>} */
  const bank = new Map()
  let done = 0

  for (const q of queries) {
    const rows = await fetchQuery(q)
    let added = 0
    rows.forEach((raw, idx) => {
      const t = normalize(raw, q.term, q.country, idx)
      if (!t) return
      const exist = bank.get(t.id)
      if (exist) {
        exist._relevance += 1 - idx / LIMIT
        if (!exist._terms.includes(q.term)) exist._terms.push(q.term)
      } else {
        t._relevance = 1 - idx / LIMIT
        t._terms = [q.term]
        bank.set(t.id, t)
        added++
      }
    })
    done++
    const pct = ((done / queries.length) * 100).toFixed(0)
    console.log(`  [${String(done).padStart(2)}/${queries.length}] ${pct.padStart(3)}%  ${q.term} (${q.country})  +${added} 累计 ${bank.size}`)
    if (done < queries.length) await sleep(GAP_MS)
  }

  // ── 实时榜单并入：保证曲库包含当前最热 / 最新发行 ────────────────
  const titleKeyOf = (t) =>
    `${t.title.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]/g, '')}|${t.artist.toLowerCase()}`
  const bankByTitle = new Map()
  for (const t of bank.values()) bankByTitle.set(titleKeyOf(t), t)

  let chartAdded = 0
  let chartRegions = 0
  for (const region of CHART_REGIONS) {
    const chart = await fetchChart(region)
    if (!chart.length) {
      console.log(`  [榜单] ${region} 不可用，跳过`)
      continue
    }
    chartRegions++
    const ids = chart.map((r) => String(r.id)).filter(Boolean)
    const raws = await lookupIds(ids, region)
    const rankById = new Map(chart.map((r, i) => [String(r.id), i + 1]))
    let added = 0
    for (const raw of raws) {
      if (raw.wrapperType && raw.wrapperType !== 'track') continue
      const rank = rankById.get(String(raw.trackId)) || CHART_SIZE
      const t = normalize(raw, 'apple-chart', region, rank - 1)
      if (!t) continue
      const exist = bank.get(t.id) || bankByTitle.get(titleKeyOf(t))
      if (exist) {
        exist._chart = Math.min(exist._chart || 999, rank)
        exist._relevance += 1.2
      } else {
        t._chart = rank
        t._relevance = 1.6 - rank / CHART_SIZE
        t._terms = ['apple-chart']
        bank.set(t.id, t)
        bankByTitle.set(titleKeyOf(t), t)
        added++
      }
    }
    chartAdded += added
    console.log(`  [榜单] ${region}  ${chart.length} 首 → 新增 ${added}  累计 ${bank.size}`)
    await sleep(FAST ? 800 : 1500)
  }
  console.log(`  [榜单] ${chartRegions}/${CHART_REGIONS} 个地区可用，共新增 ${chartAdded} 首\n`)

  // ── 艺人作品数，作为「主流度」的辅助信号 ─────────────────────────
  const artistCount = new Map()
  for (const t of bank.values()) {
    artistCount.set(t.artist, (artistCount.get(t.artist) || 0) + 1)
  }

  // ── 特征推导 ────────────────────────────────────────────────────
  const tracks = []
  const seenTitleArtist = new Set()

  for (const t of bank.values()) {
    const key = `${t.title.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]/g, '')}|${t.artist.toLowerCase()}`
    if (seenTitleArtist.has(key)) continue
    seenTitleArtist.add(key)

    const mood = deriveMood(t.genre, t._terms, t.year)

    // 查询词的情绪软修正（来自 QUERY_MOOD）
    let { e, v, a, d } = mood
    let moodHits = 0
    for (const term of t._terms) {
      const m = QUERY_MOOD[term]
      if (!m) continue
      e = e * 0.78 + m.e * 0.22
      v = v * 0.78 + m.v * 0.22
      d = d * 0.78 + m.d * 0.22
      moodHits++
    }

    const ac = artistCount.get(t.artist) || 1
    // 榜单曲目直接赋予高主流度，确保最新热单进入首屏与推荐池
    const pop = t._chart
      ? clamp01(0.78 + ((CHART_SIZE - t._chart) / CHART_SIZE) * 0.22)
      : clamp01((t._relevance / 2.4) * 0.72 + Math.min(1, ac / 14) * 0.28)

    tracks.push({
      id: t.id,
      t: t.title,
      ar: t.artist,
      al: t.album,
      g: t.genre,
      y: t.year,
      ms: t.ms,
      art: t.art,
      p: t.preview,
      r: t.region,
      e: Math.round(e * 100) / 100,
      v: Math.round(v * 100) / 100,
      a: Math.round(a * 100) / 100,
      d: Math.round(d * 100) / 100,
      pop: Math.round(pop * 100) / 100,
      tags: mood.tags,
      ex: t._explicit ? 1 : 0,
      ...(t._chart ? { chart: t._chart } : {}),
    })
  }

  // 排序：主流在前，保证前端首屏质量
  tracks.sort((x, y) => y.pop - x.pop)

  // ── 曲库统计 ────────────────────────────────────────────────────
  const genreHist = {}
  const regionHist = {}
  for (const t of tracks) {
    genreHist[t.g || '未知'] = (genreHist[t.g || '未知'] || 0) + 1
    regionHist[t.r] = (regionHist[t.r] || 0) + 1
  }

  const payload = {
    builtAt: new Date().toISOString(),
    count: tracks.length,
    tracks,
  }

  fs.mkdirSync(OUT_DIR, { recursive: true })
  const outPath = path.join(OUT_DIR, 'library.json')
  fs.writeFileSync(outPath, JSON.stringify(payload))

  const sizeMB = (fs.statSync(outPath).size / 1024 / 1024).toFixed(2)
  console.log(`\n✅ 曲库生成完成：${tracks.length} 首 / ${sizeMB} MB`)
  console.log('  区域分布:', Object.entries(regionHist).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}:${v}`).join('  '))
  console.log('  流派 Top15:', Object.entries(genreHist).sort((a, b) => b[1] - a[1]).slice(0, 15).map(([k, v]) => `${k}(${v})`).join('  '))
}

main().catch((e) => {
  console.error('采集失败:', e)
  process.exit(1)
})
