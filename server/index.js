/**
 * API 服务
 * ---------------------------------------------------------------
 * 职责：曲库分发（带缓存与压缩）、实时曲目搜索、静态资源托管。
 * 单端口同时服务前端与接口，便于云托管部署。
 */

import express from 'express'
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import crypto from 'node:crypto'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { deriveMood } from './taxonomy.js'
import { mountLyrics } from './lyrics.js'
import { mountAppleMusic } from './applemusic.js'
import { mountNLParse } from './nlparse.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const LIB_PATH = path.join(ROOT, 'data', 'library.json')
const DIST = path.join(ROOT, 'webroot')
const PORT = process.env.PORT || 3000

const app = express()
app.disable('x-powered-by')
// 自然语言解析只上传查询文本，限制请求体大小，避免被当作上传通道
app.use(express.json({ limit: '32kb' }))

// ── 曲库缓存 ────────────────────────────────────────────────────────
let cache = { raw: null, mtime: 0, etag: '', gz: null }

function loadLibrary() {
  if (!fs.existsSync(LIB_PATH)) return null
  const stat = fs.statSync(LIB_PATH)
  if (cache.raw && cache.mtime === stat.mtimeMs) return cache

  const text = fs.readFileSync(LIB_PATH, 'utf8')
  const meta = JSON.parse(text)
  meta.__mtime = stat.mtimeMs
  cache = {
    raw: text,
    parsed: meta,
    mtime: stat.mtimeMs,
    etag: '"' + crypto.createHash('md5').update(text).digest('hex').slice(0, 16) + '"',
    gz: zlib.gzipSync(Buffer.from(text), { level: 6 }),
    count: meta.count,
    builtAt: meta.builtAt,
  }
  return cache
}

app.get('/api/library', (req, res) => {
  const lib = loadLibrary()
  if (!lib) {
    return res.status(503).json({ error: '曲库尚未生成，请先运行 npm run collect' })
  }
  if (req.headers['if-none-match'] === lib.etag) {
    return res.status(304).end()
  }
  const acceptsGzip = /\bgzip\b/.test(req.headers['accept-encoding'] || '')
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'public, max-age=600, must-revalidate')
  res.setHeader('ETag', lib.etag)
  res.setHeader('Vary', 'Accept-Encoding')
  if (acceptsGzip) {
    res.setHeader('Content-Encoding', 'gzip')
    return res.end(lib.gz)
  }
  res.end(lib.raw)
})

// ── 实时搜索（曲库之外的补充能力）────────────────────────────────
app.get('/api/search', async (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 80)
  if (!q) return res.json({ results: [] })
  const limit = Math.min(50, Math.max(5, Number(req.query.limit) || 24))

  try {
    const url = new URL('https://itunes.apple.com/search')
    url.searchParams.set('term', q)
    url.searchParams.set('entity', 'song')
    url.searchParams.set('limit', String(limit))
    url.searchParams.set('country', String(req.query.country || 'us'))
    url.searchParams.set('explicit', 'No')

    const r = await fetch(url, {
      headers: { 'User-Agent': 'EchoTaste/1.0' },
      signal: AbortSignal.timeout(12000),
    })
    if (!r.ok) return res.status(502).json({ error: `上游返回 ${r.status}` })
    const json = await r.json()

    const seen = new Set()
    const results = []
    for (const raw of json.results || []) {
      if (!raw.previewUrl || !raw.artworkUrl100 || !raw.trackName) continue
      if (seen.has(raw.trackId)) continue
      seen.add(raw.trackId)
      const mood = deriveMood(raw.primaryGenreName, [q], Number(String(raw.releaseDate || '').slice(0, 4)) || 0)
      results.push({
        id: raw.trackId,
        t: String(raw.trackName).slice(0, 120),
        ar: String(raw.artistName).slice(0, 90),
        al: String(raw.collectionName || '').slice(0, 120),
        g: raw.primaryGenreName || '',
        y: Number(String(raw.releaseDate || '').slice(0, 4)) || 0,
        ms: Number(raw.trackTimeMillis) || 0,
        art: raw.artworkUrl100.replace(/\/\d+x\d+bb\.(jpg|png)$/, '/400x400bb.$1'),
        p: raw.previewUrl,
        r: 'web',
        e: mood.e,
        v: mood.v,
        a: mood.a,
        d: mood.d,
        pop: 0.5,
        tags: mood.tags,
        ex: raw.trackExplicitness === 'explicit' ? 1 : 0,
      })
    }
    res.setHeader('Cache-Control', 'public, max-age=300')
    res.json({ results })
  } catch (err) {
    res.status(502).json({ error: '搜索失败', detail: String(err.message) })
  }
})

app.get('/api/health', (_req, res) => {
  const lib = loadLibrary()
  res.json({
    ok: true,
    library: lib ? lib.count : 0,
    builtAt: lib ? lib.builtAt : null,
    uptime: Math.round(process.uptime()),
  })
})

// ── 歌词 / Apple Music / 自然语言解析 ─────────────────────────────
mountLyrics(app)
mountNLParse(app)
mountAppleMusic(app, () => {
  const lib = loadLibrary()
  return lib ? lib.parsed : null
})

// ── 曲库自动保鲜：超过 24 小时后台重采（含实时榜单）─────────────────
let collecting = false
function maybeAutoCollect() {
  if (process.env.ECHO_AUTO_COLLECT === '0' || collecting) return
  const lib = loadLibrary()
  const age = lib && lib.builtAt ? Date.now() - Date.parse(lib.builtAt) : Infinity
  if (age < 24 * 3600 * 1000) return
  collecting = true
  console.log('⟳ 曲库超过 24 小时，后台自动更新中…')
  const run = (args) =>
    new Promise((resolve, reject) => {
      const p = spawn(process.execPath, args, { cwd: ROOT })
      p.stdout.on('data', (d) => process.stdout.write('[collect] ' + d))
      p.stderr.on('data', (d) => process.stderr.write('[collect] ' + d))
      p.on('exit', (code) => (code === 0 ? resolve() : reject(new Error('exit ' + code))))
      p.on('error', reject)
    })
  run(['server/build-library.js', '--fast'])
    .then(() => run(['server/refine.js']))
    .then(() => console.log('⟳ 曲库自动更新完成'))
    .catch((e) => console.error('曲库自动更新失败:', e.message))
    .finally(() => {
      collecting = false
    })
}
setTimeout(maybeAutoCollect, 8000)
setInterval(maybeAutoCollect, 6 * 3600 * 1000)

// ── 静态资源 ────────────────────────────────────────────────────────
if (fs.existsSync(DIST)) {
  app.use(
    express.static(DIST, {
      index: 'index.html',
      maxAge: '7d',
      setHeaders: (res, filePath) => {
        if (filePath.endsWith('index.html')) res.setHeader('Cache-Control', 'no-cache')
      },
    })
  )
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) return next()
    res.sendFile(path.join(DIST, 'index.html'))
  })
} else {
  app.get('/', (_req, res) => {
    res.type('text/plain').send('前端尚未构建，请先运行 npm run build')
  })
}

app.listen(PORT, '0.0.0.0', () => {
  const lib = loadLibrary()
  const count = lib ? JSON.parse(lib.raw).count : 0
  console.log(`▶ Echo 已启动  http://0.0.0.0:${PORT}  曲库 ${count} 首`)
})
