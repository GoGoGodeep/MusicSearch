/**
 * 歌词服务
 * ---------------------------------------------------------------
 * 代理 LRCLIB 公开歌词库（lrclib.net），返回真实歌词：
 *   - syncedLyrics：LRC 时间轴文本（前端解析）
 *   - plainLyrics：纯文本歌词
 * 命中缓存 7 天，未命中缓存 30 分钟，避免重复请求上游。
 */

const HIT_TTL = 7 * 24 * 3600 * 1000
const MISS_TTL = 30 * 60 * 1000
const MAX_CACHE = 800
const UA = 'EchoTaste/1.0 (personal music discovery web app)'

const cache = new Map()

function cacheGet(key) {
  const rec = cache.get(key)
  if (!rec) return null
  const ttl = rec.payload.found ? HIT_TTL : MISS_TTL
  if (Date.now() - rec.at > ttl) {
    cache.delete(key)
    return null
  }
  return rec.payload
}

function cacheSet(key, payload) {
  if (cache.size >= MAX_CACHE) {
    const oldest = cache.keys().next().value
    cache.delete(oldest)
  }
  cache.set(key, { at: Date.now(), payload })
}

/** 去掉标题中的 feat/with 括注与 remaster 后缀，提高匹配率 */
function cleanTitle(s) {
  return String(s || '')
    .replace(/\s*[\(\[（【][^)\]）】]*\b(feat|ft|with)\b[^)\]）】]*[\)\]）】]/gi, '')
    .replace(/\s*-\s*(\d{4}\s+)?(remaster(ed)?|remastered|version|mono|stereo)(\s+.*)?$/i, '')
    .trim()
}

const norm = (s) =>
  String(s || '')
    .toLowerCase()
    .replace(/[\(\[（【][^)\]）】]*[\)\]）】]/g, '')
    .replace(/[^a-z0-9\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/g, '')

async function lrclib(path, params) {
  const url = new URL('https://lrclib.net/api/' + path)
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v))
  }
  const res = await fetch(url, {
    headers: { 'User-Agent': UA, Accept: 'application/json' },
    signal: AbortSignal.timeout(10000),
  })
  if (res.status === 404) return null
  if (!res.ok) throw new Error(`LRCLIB ${res.status}`)
  return res.json()
}

function toPayload(rec) {
  return {
    found: true,
    instrumental: !!rec.instrumental,
    synced: rec.syncedLyrics || null,
    plain: rec.plainLyrics || null,
    name: rec.trackName || rec.name || '',
    artist: rec.artistName || '',
    source: 'lrclib',
  }
}

/** 在搜索结果中挑最接近的一条：优先有时间轴、时长接近、名称匹配 */
function pickBest(rows, title, artist, duration) {
  if (!Array.isArray(rows) || !rows.length) return null
  const nt = norm(title)
  const na = norm(artist)
  let best = null
  let bestScore = -1
  for (const r of rows) {
    if (!r || (!r.syncedLyrics && !r.plainLyrics)) continue
    const rt = norm(r.trackName || r.name)
    const ra = norm(r.artistName)
    let score = 0
    if (rt === nt) score += 4
    else if (rt && nt && (rt.includes(nt) || nt.includes(rt))) score += 2
    else continue
    if (ra === na) score += 3
    else if (ra && na && (ra.includes(na) || na.includes(ra))) score += 1.5
    if (r.syncedLyrics) score += 1
    if (duration > 0 && r.duration > 0) {
      const diff = Math.abs(r.duration - duration)
      if (diff <= 3) score += 1.5
      else if (diff <= 10) score += 0.8
      else if (diff > 30) score -= 1.5
    }
    if (score > bestScore) {
      bestScore = score
      best = r
    }
  }
  return best
}

export function mountLyrics(app) {
  app.get('/api/lyrics', async (req, res) => {
    const rawTitle = String(req.query.title || '').trim().slice(0, 160)
    const artist = String(req.query.artist || '').trim().slice(0, 120)
    const album = String(req.query.album || '').trim().slice(0, 160)
    const duration = Math.round(Number(req.query.duration) || 0)
    if (!rawTitle || !artist) {
      return res.status(400).json({ error: '缺少 title / artist 参数' })
    }
    const title = cleanTitle(rawTitle) || rawTitle
    const key = [norm(title), norm(artist), norm(album), duration].join('|')
    const cached = cacheGet(key)
    if (cached) {
      res.setHeader('Cache-Control', 'public, max-age=3600')
      return res.json(cached)
    }

    try {
      // 1) 精确获取（需要专辑名与有效时长，否则直接走搜索）
      let rec = null
      if (album && duration > 0) {
        try {
          rec = await lrclib('get', {
            track_name: title,
            artist_name: artist,
            album_name: album,
            duration,
          })
        } catch {
          rec = null
        }
      }
      // 2) 搜索兜底（专辑名 / 时长不一致时）
      if (!rec) {
        const rows = await lrclib('search', { track_name: title, artist_name: artist })
        rec = pickBest(rows, title, artist, duration)
      }
      // 3) 用未清洗的原始标题再试一次
      if (!rec && title !== rawTitle) {
        const rows = await lrclib('search', { track_name: rawTitle, artist_name: artist })
        rec = pickBest(rows, rawTitle, artist, duration)
      }
      const payload = rec ? toPayload(rec) : { found: false, source: 'lrclib' }
      cacheSet(key, payload)
      res.setHeader('Cache-Control', 'public, max-age=3600')
      res.json(payload)
    } catch (err) {
      res.status(502).json({ found: false, error: '歌词服务暂时不可用', detail: String(err.message) })
    }
  })
}