/**
 * Apple Music（本机「音乐」App）链接
 * ---------------------------------------------------------------
 * 通过 AppleScript 读取本机音乐 App 的用户歌单与曲目元数据，
 * 再把曲目匹配到 Echo 曲库（本地优先，iTunes 搜索兜底），
 * 供前端生成歌单并参与个性化推荐。
 *
 * 安全：仅允许本机回环地址访问（服务端能读到本机资料库，
 * 不能暴露给局域网 / 公网的其他访问者）。
 */

import { execFile } from 'node:child_process'
import express from 'express'
import * as OpenCC from 'opencc-js/t2cn'

const runOSA = (script, timeout = 45000) =>
  new Promise((resolve, reject) => {
    execFile(
      'osascript',
      ['-e', script],
      { timeout, maxBuffer: 64 * 1024 * 1024 },
      (err, stdout, stderr) => {
        if (err) reject(new Error(String(stderr || err.message).trim().slice(0, 300)))
        else resolve(stdout)
      }
    )
  })

const esc = (s) => String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"')

const localOnly = (req, res, next) => {
  const ip = req.ip || ''
  if (ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1') return next()
  res.status(403).json({ error: 'Apple Music 链接仅在本机访问 Echo 时可用' })
}

// ── 曲目匹配 ────────────────────────────────────────────────────────

// 繁体 → 简体：本机「音乐」App 的曲名多为简体，而 iTunes 的 tw / hk 商店返回繁体，
// 不归一就永远匹配不上（「浮誇 / 陳奕迅」对「浮夸 / 陈奕迅」）。
const t2s = OpenCC.Converter({ from: 't', to: 'cn' })

/**
 * OpenCC 之外的异体 / 一词两写折算。
 * 实测 t2cn 会把「著」原样保留（它本身也是简体常用字，如「著名」），
 * 「祇」也只转成「祇」，于是「想著你 / 想着你」「祇願一生愛一人 / 只愿一生爱一人」
 * 这类同曲异写永远对不上；「座標」转出「座标」而非标准的「坐标」同理。
 * 折算对两侧（查询与本机曲库 / iTunes 结果）一致生效，因此不会造成误配。
 */
const FOLD_PHRASE = [[/座标/g, '坐标']]
const FOLD_CHAR = { 著: '着', 祇: '只', 祗: '只', 衹: '只' }

const fold = (s) => {
  let v = s
  for (const [re, to] of FOLD_PHRASE) v = v.replace(re, to)
  if (/[著祇祗衹]/.test(v)) v = v.replace(/[著祇祗衹]/g, (c) => FOLD_CHAR[c] || c)
  return v
}

const simpCache = new Map()
const simp = (s) => {
  const raw = String(s || '')
  if (!/[\u3400-\u9fff\uf900-\ufaff]/.test(raw)) return raw
  let v = simpCache.get(raw)
  if (v === undefined) {
    v = fold(t2s(raw))
    if (simpCache.size > 8000) simpCache.clear()
    simpCache.set(raw, v)
  }
  return v
}

const norm = (s) =>
  String(s || '')
    .toLowerCase()
    .replace(/[\(\[（【][^)\]）】]*[\)\]）】]/g, '')
    .replace(/[^a-z0-9\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/g, '')

/** 繁简归一后的规范形：跨商店比对时用它，同时保留 norm() 原形以兼容日文汉字 */
const normS = (s) => norm(simp(s))

/**
 * 版本后缀判定词。
 * Apple 的 trackName 大量写成「曲名 - Remastered 2011」「曲名 - Live」，
 * 而本机「音乐」App 里往往只有曲名本身；不剥掉这段就永远对不上。
 * 只有命中这些词才剥，像「Song - Part 2」这类真名不受影响。
 */
const VERSION_TAIL =
  /^(\d{4}\b|\d{1,2}[-/]\d{1,2}[-/]\d{2,4}|live|remaster|version|mix|edit|acoustic|instrumental|stripped|demo|mono|stereo|deluxe|anniversary|expanded|bonus|single|reprise|soundtrack|ost\b|from\b|feat\b|ft\b|with\b|现场|演唱|伴奏|翻唱|原声|电影|主題曲|主题曲)/i

function stripVersionTail(name) {
  let s = String(name || '').trim()
  for (let i = 0; i < 3; i++) {
    const m = /^(.+?)\s+[-–—]\s+([^-–—]+)$/.exec(s)
    if (!m) break
    if (!VERSION_TAIL.test(m[2].trim())) break
    s = m[1].trim()
  }
  return s
}

/** 曲名专用归一：先剥「 - 版本」尾巴，再做通用归一 */
const normT = (s) => norm(stripVersionTail(s))
const normTS = (s) => normS(stripVersionTail(s))

/**
 * 按文字类型选择 iTunes 商店顺序（artist=艺人聚合检索，single=逐曲兜底）。
 * 假名→日区，谚文→韩区，汉字→台/港/美/日/中，其余美区。
 * 实测 cn 商店对中文检索基本返回 0 条，粤语曲目在 hk 商店，
 * 而 us 商店也收录大量简体华语曲目，因此汉字不再以 cn 优先。
 */
function countriesFor(q) {
  const s = `${q.t} ${q.ar}`
  if (/[\u3040-\u30ff]/.test(s)) return { artist: ['jp', 'us'], single: ['jp', 'us'] }
  if (/[\uac00-\ud7af]/.test(s)) return { artist: ['kr', 'jp', 'us'], single: ['kr', 'jp', 'us'] }
  if (/[\u4e00-\u9fff]/.test(s)) {
    return { artist: ['tw', 'hk', 'us', 'jp', 'cn'], single: ['tw', 'hk', 'us', 'jp'] }
  }
  return { artist: ['us'], single: ['us'] }
}

let libIndex = {
  mtime: 0,
  byKey: new Map(),
  byTitle: new Map(),
  byKeyS: new Map(),
  byTitleS: new Map(),
}

function putBest(map, key, t) {
  const cur = map.get(key)
  if (!cur || cur.pop < t.pop) map.set(key, t)
}

function buildIndex(lib) {
  const byKey = new Map()
  const byTitle = new Map()
  const byKeyS = new Map()
  const byTitleS = new Map()
  for (const t of lib.tracks) {
    const nt = normT(t.t)
    if (!nt) continue
    const na = norm(t.ar)
    const nts = normTS(t.t)
    const nas = normS(t.ar)
    putBest(byKey, nt + '|' + na, t)
    putBest(byKeyS, nts + '|' + nas, t)
    const a1 = byTitle.get(nt)
    if (a1) a1.push(t)
    else byTitle.set(nt, [t])
    const a2 = byTitleS.get(nts)
    if (a2) a2.push(t)
    else byTitleS.set(nts, [t])
  }
  return { byKey, byTitle, byKeyS, byTitleS }
}

function matchInLibrary(idx, q) {
  const nt = normT(q.t)
  if (!nt) return null
  const na = norm(q.ar)
  const nal = norm(q.al)
  const nts = normTS(q.t)
  const nas = normS(q.ar)
  const nals = normS(q.al)

  const exact = idx.byKey.get(nt + '|' + na) || idx.byKeyS.get(nts + '|' + nas)
  if (exact) return exact

  const cands = [...(idx.byTitle.get(nt) || []), ...(idx.byTitleS.get(nts) || [])]
  if (!cands.length) return null
  // 艺人名称可能繁简 / 中英文不同：标题一致时放宽艺人校验，用专辑佐证
  let best = null
  for (const t of cands) {
    const ta = norm(t.ar)
    const tas = normS(t.ar)
    const artistOk =
      ta === na ||
      tas === nas ||
      (ta && na && (ta.includes(na) || na.includes(ta))) ||
      (tas && nas && (tas.includes(nas) || nas.includes(tas)))
    const albumOk = nal && (norm(t.al) === nal || normS(t.al) === nals)
    // 查询带艺人时，艺人、专辑都对不上就不算同一首
    if (na && !artistOk && !albumOk) continue
    if (!best || t.pop > best.pop) best = t
  }
  return best
}

// iTunes 搜索：全局串行节流 + 退避重试 + 结果缓存
const MIN_GAP = 2200
const CACHE_TTL = 30 * 60 * 1000
let gate = Promise.resolve()
let lastITunesCall = 0
const artistCache = new Map()
const singleCache = new Map()
const resultCache = new Map()

/** 串行排队并保证最小间隔，避免并发触发 iTunes 限流 */
function waitTurn() {
  const turn = gate.then(async () => {
    const wait = lastITunesCall + MIN_GAP - Date.now()
    if (wait > 0) await new Promise((r) => setTimeout(r, wait))
    lastITunesCall = Date.now()
  })
  gate = turn.catch(() => {})
  return turn
}

async function iTunesSearch(params) {
  const url = new URL('https://itunes.apple.com/search')
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v))
  const delays = [0, 2000, 5000, 10000]
  let lastErr = null
  for (const delay of delays) {
    if (delay) await new Promise((r) => setTimeout(r, delay))
    await waitTurn()
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': 'EchoTaste/1.0 (personal music discovery)' },
        signal: AbortSignal.timeout(15000),
      })
      if (res.status === 429 || res.status === 403) {
        lastErr = 'rate_limited'
        continue
      }
      if (!res.ok) {
        lastErr = 'http_' + res.status
        continue
      }
      const json = await res.json()
      return { rows: Array.isArray(json.results) ? json.results : [], err: null }
    } catch {
      lastErr = 'network'
    }
  }
  return { rows: [], err: lastErr || 'network' }
}

function cacheGet(map, key) {
  const v = map.get(key)
  if (!v) return null
  if (Date.now() - v.at > CACHE_TTL) {
    map.delete(key)
    return null
  }
  return v
}

/** 艺人聚合：同一艺人同一商店只查一次（limit 200，覆盖高产艺人） */
const ARTIST_LIMIT = 200

async function artistRows(artist, country) {
  const key = normS(artist) + '|' + country
  const hit = cacheGet(artistCache, key)
  if (hit) return hit
  const { rows, err } = await iTunesSearch({
    term: artist,
    attribute: 'artistTerm',
    entity: 'song',
    limit: ARTIST_LIMIT,
    country,
    explicit: 'No',
  })
  const val = { rows, err, at: Date.now() }
  if (!err) {
    // 失败不缓存，便于后续重试
    if (artistCache.size > 500) artistCache.clear()
    artistCache.set(key, val)
  }
  return val
}

/** 逐曲兜底 */
async function singleRows(term, country, limit = 12) {
  const key = normS(term) + '|' + country + '|' + limit
  const hit = cacheGet(singleCache, key)
  if (hit) return hit
  const { rows, err } = await iTunesSearch({
    term,
    entity: 'song',
    limit,
    country,
    explicit: 'No',
  })
  const val = { rows, err, at: Date.now() }
  if (!err) {
    if (singleCache.size > 2000) singleCache.clear()
    singleCache.set(key, val)
  }
  return val
}

function rawToTrack(raw) {
  if (!raw.previewUrl || !raw.artworkUrl100 || !raw.trackName) return null
  return {
    id: raw.trackId,
    t: String(raw.trackName).slice(0, 120),
    ar: String(raw.artistName).slice(0, 90),
    al: String(raw.collectionName || '').slice(0, 120),
    g: raw.primaryGenreName || '',
    cg: '',
    y: Number(String(raw.releaseDate || '').slice(0, 4)) || 0,
    ms: Number(raw.trackTimeMillis) || 0,
    art: raw.artworkUrl100.replace(/\/\d+x\d+bb\.(jpg|png)$/, '/400x400bb.$1'),
    p: raw.previewUrl,
    r: 'am',
    e: 0.5, v: 0.55, a: 0.45, d: 0.55,
    pop: 0.55,
    tags: [],
    ex: raw.trackExplicitness === 'explicit' ? 1 : 0,
  }
}

const BRACKET_RE = /[\(\[（【]([^)\]）】]*)[\)\]）】]/g
const VERSION_HINT =
  /live|remaster|version|mix|edit|acoustic|instrumental|stripped|demo|explicit|clean|伴奏|现场|翻唱|演唱會|演唱会/i

function pickFromRows(rows, q, strict = false) {
  const nt = normT(q.t)
  const nts = normTS(q.t)
  if (!nt) return null
  const na = norm(q.ar)
  const nas = normS(q.ar)
  const nal = norm(q.al)
  const nals = normS(q.al)
  const qHasBracket = /[\(\[（【]/.test(String(q.t || ''))
  const qms = Number(q.ms) || 0

  let best = null
  let bestScore = -Infinity
  for (const raw of rows) {
    const name = raw.trackName
    if (!name || !raw.previewUrl || !raw.artworkUrl100) continue
    const rt = normT(name)
    const rts = normTS(name)
    let score
    if (rt === nt || rts === nts || rt === nts || rts === nt) {
      score = 4
    } else {
      if (strict) continue
      // 双向包含只在两者长度接近时采信：否则短标题（"Zzz"）会被长查询词吞掉，
      // 变成完全不相干的匹配。
      const shortLen = Math.min(rt.length, nt.length)
      const longLen = Math.max(rt.length, nt.length)
      const inclOk =
        shortLen >= 4 &&
        shortLen / longLen >= 0.5 &&
        (rt.includes(nt) || nt.includes(rt) || rts.includes(nts) || nts.includes(rts))
      if (!inclOk) continue
      score = 1.5
    }

    const ra = norm(raw.artistName)
    const ras = normS(raw.artistName)
    const artistOk =
      ra === na ||
      ras === nas ||
      (ra && na && (ra.includes(na) || na.includes(ra))) ||
      (ras && nas && (ras.includes(nas) || nas.includes(ras)))
    if (ra === na || ras === nas) score += 3
    else if (artistOk) score += 1.5

    const ral = norm(raw.collectionName)
    const rals = normS(raw.collectionName)
    const albumOk = !!nal && (ral === nal || rals === nals)
    if (albumOk) score += 1
    // 查询带艺人时，艺人、专辑都对不上就不是同一首（标题相同也不行）
    if (na && !artistOk && !albumOk) continue

    // 原曲没有括号版本标记时，优先非 Live / Remix / Remaster 版本
    if (!qHasBracket) {
      const segs = String(name).match(BRACKET_RE)
      if (segs && segs.some((seg) => VERSION_HINT.test(seg))) score -= 0.8
    }

    // 时长接近加分，避免选到明显不同的版本
    const rms = Number(raw.trackTimeMillis) || 0
    if (qms && rms) {
      const diff = Math.abs(qms - rms)
      if (diff <= 4000) score += 1
      else if (diff > 15000) score -= 0.5
    }

    if (score > bestScore) {
      bestScore = score
      best = raw
    }
  }
  return best ? rawToTrack(best) : null
}

/** 返回 { track, reason }；reason 为 ok / not_found / no_result / rate_limited / network / http_xxx */
async function matchOne(q, idx) {
  const local = matchInLibrary(idx, q)
  if (local) return { track: local, reason: 'ok' }

  const { artist: artistCountries, single: singleCountries } = countriesFor(q)
  let lastErr = null
  // 商店是否返回过任何结果：区分「商店里压根没有」与「有结果但都对不上」
  let sawRows = false
  // 艺人曲目表是否已完整枚举（返回条数未打满上限）：此时仍无曲名命中，
  // 说明该商店确实没有这首歌，应报「商店无此曲目」而非「曲名差异过大」
  let artistComplete = false

  // 艺人聚合搜索：同一艺人同一商店只查一次；依次尝试候选商店
  if (q.ar) {
    for (const country of artistCountries) {
      const { rows, err } = await artistRows(q.ar, country)
      if (err) {
        lastErr = err
        continue
      }
      if (rows.length) {
        sawRows = true
        if (rows.length < ARTIST_LIMIT && rows.length >= 5) artistComplete = true
      }
      const hit = pickFromRows(rows, q)
      if (hit) return { track: hit, reason: 'ok' }
    }
  }

  // 逐曲兜底
  const term = `${q.t} ${q.ar}`.trim()
  for (const country of singleCountries) {
    const { rows, err } = await singleRows(term, country)
    if (err) {
      lastErr = err
      continue
    }
    if (rows.length) sawRows = true
    const hit = pickFromRows(rows, q)
    if (hit) return { track: hit, reason: 'ok' }
  }

  // 标题兜底：合作署名、译名差异较大时「曲名 艺人」搜不到，
  // 用纯曲名再搜一轮，但要求标题严格相等且有艺人/专辑佐证
  const bareTitle = stripVersionTail(q.t).trim()
  if (q.ar && bareTitle) {
    for (const country of singleCountries) {
      const { rows, err } = await singleRows(bareTitle, country, 25)
      if (err) {
        lastErr = err
        continue
      }
      if (rows.length) sawRows = true
      const hit = pickFromRows(rows, q, true)
      if (hit) return { track: hit, reason: 'ok' }
    }
  }

  // 检索本身失败时不能断定曲目不存在，留给前端重试
  if (lastErr) return { track: null, reason: lastErr }
  if (artistComplete) return { track: null, reason: 'no_result' }
  return { track: null, reason: sawRows ? 'not_found' : 'no_result' }
}

// ── 写入：把曲目加入本机「音乐」App 的真实歌单 ────────────────────────
// 云资料库（library playlist 1）无法批量枚举 / search，
// 但用户歌单可枚举且可按序号 duplicate，因此以「全部非智能用户歌单」
// 的并集作为本机曲目索引；找不到的曲目回退为在 Music 中打开。

let localIdx = { at: 0, rows: [] }

async function getLocalIndex() {
  if (Date.now() - localIdx.at < 60000 && localIdx.rows.length) return localIdx.rows
  const out = await runOSA(
    `with timeout of 120 seconds
tell application "Music"
  set out to ""
  repeat with p in (every user playlist)
    if smart of p is false then
      set k to count of every track of p
      if k > 0 then
        set pn to name of p
        set nm to get name of every track of p
        set ar to get artist of every track of p
        set al to get album of every track of p
        repeat with i from 1 to k
          set out to out & pn & tab & (i as text) & tab & item i of nm & tab & item i of ar & tab & item i of al & linefeed
        end repeat
      end if
    end if
  end repeat
  return out
end tell
end timeout`,
    150000
  )
  const rows = []
  for (const line of out.split('\n')) {
    if (!line.trim()) continue
    const [pl, i, t, ar, al] = line.split('\t')
    if (!pl || !t) continue
    rows.push({
      pl,
      i: Number(i),
      nt: normT(t),
      na: norm(ar),
      nal: norm(al),
      nts: normTS(t),
      nas: normS(ar),
      nals: normS(al),
      t,
      ar,
    })
  }
  localIdx = { at: Date.now(), rows }
  return rows
}

function findLocal(rows, q) {
  const nt = normT(q.t)
  const nts = normTS(q.t)
  if (!nt) return null
  const na = norm(q.ar)
  const nas = normS(q.ar)
  const nal = norm(q.al)
  const nals = normS(q.al)
  const cands = rows.filter(
    (r) => r.nt === nt || r.nts === nts || r.nt === nts || r.nts === nt
  )
  if (!cands.length) return null
  // 优先艺人 / 专辑佐证（兼容繁简差异时退而求其次）
  for (const r of cands) {
    if (
      r.na === na ||
      r.nas === nas ||
      (r.na && na && (r.na.includes(na) || na.includes(r.na))) ||
      (r.nas && nas && (r.nas.includes(nas) || nas.includes(r.nas)))
    ) {
      return r
    }
  }
  for (const r of cands) {
    if ((nal && r.nal === nal) || (nals && r.nals === nals)) return r
  }
  // 标题在本机唯一时直接接受（如《晴天》），避免繁简艺人名阻断
  if (cands.length === 1) return cands[0]
  return null
}

// ── 路由 ────────────────────────────────────────────────────────────

/**
 * 挂载 Apple Music 路由。
 * 默认（同源服务）只放行回环地址；桥接服务会传入 options.guard，
 * 改为令牌校验后即可被隧道转发的外部请求访问。
 */
export function mountAppleMusic(app, getLibrary, options = {}) {
  const json = express.json({ limit: '2mb' })
  const auth = options.guard || localOnly

  app.get('/api/applemusic/status', auth, async (_req, res) => {
    if (process.platform !== 'darwin') {
      return res.json({ available: false, reason: '需要在 macOS 上运行 Echo 服务端' })
    }
    try {
      const running = (await runOSA('tell application "Music" to get running', 10000)).trim()
      res.json({ available: true, running: running === 'true' })
    } catch (err) {
      res.json({ available: false, reason: '未检测到「音乐」App：' + err.message })
    }
  })

  app.get('/api/applemusic/playlists', auth, async (req, res) => {
    if (process.platform !== 'darwin') {
      return res.status(400).json({ error: '需要在 macOS 上运行 Echo 服务端' })
    }
    try {
      if (req.query.launch === '1') {
        const running = (await runOSA('tell application "Music" to get running', 10000)).trim()
        if (running !== 'true') {
          await runOSA('tell application "Music" to launch', 20000)
          await new Promise((r) => setTimeout(r, 2500))
        }
      }
      const out = await runOSA(
        `with timeout of 30 seconds
tell application "Music"
  set out to ""
  repeat with p in (every user playlist)
    set out to out & (name of p) & tab & (count of tracks of p) & tab & (smart of p) & linefeed
  end repeat
  return out
end tell
end timeout`,
        40000
      )
      const playlists = []
      for (const line of out.split('\n')) {
        if (!line.trim()) continue
        const [name, count, smart] = line.split('\t')
        if (!name || count === undefined) continue
        playlists.push({ name, count: Number(count) || 0, smart: smart === 'true' })
      }
      res.json({ playlists })
    } catch (err) {
      res.status(502).json({ error: '读取音乐 App 失败', detail: err.message })
    }
  })

  app.post('/api/applemusic/tracks', auth, json, async (req, res) => {
    const name = String(req.body?.name || '').slice(0, 200)
    if (!name || /[\t\n\r]/.test(name)) {
      return res.status(400).json({ error: '歌单名称不正确' })
    }
    try {
      const out = await runOSA(
        `with timeout of 120 seconds
tell application "Music"
  tell user playlist "${esc(name)}"
    set nm to get name of every track
    set ar to get artist of every track
    set al to get album of every track
    set yr to get year of every track
    set du to get duration of every track
  end tell
  set out to ""
  set k to count of nm
  if k > 1500 then set k to 1500
  repeat with i from 1 to k
    set out to out & item i of nm & tab & item i of ar & tab & item i of al & tab & (item i of yr as text) & tab & (item i of du as text) & linefeed
  end repeat
  return out
end tell
end timeout`,
        150000
      )
      const tracks = []
      for (const line of out.split('\n')) {
        if (!line.trim()) continue
        const [t, ar, al, y, du] = line.split('\t')
        if (!t) continue
        tracks.push({
          t: t.slice(0, 160),
          ar: (ar || '').slice(0, 120),
          al: (al || '').slice(0, 160),
          y: Number(y) || 0,
          ms: Math.round((Number(du) || 0) * 1000),
        })
      }
      res.json({ tracks, capped: tracks.length >= 1500 })
    } catch (err) {
      res.status(502).json({ error: '读取歌单曲目失败', detail: err.message })
    }
  })

  app.post('/api/applemusic/match', auth, json, async (req, res) => {
    const input = Array.isArray(req.body?.tracks) ? req.body.tracks.slice(0, 30) : []
    if (!input.length) return res.status(400).json({ error: '缺少 tracks' })
    const lib = getLibrary()
    if (!lib) return res.status(503).json({ error: '曲库尚未生成' })
    if (libIndex.mtime !== lib.__mtime) {
      libIndex = { mtime: lib.__mtime, ...buildIndex(lib) }
    }
    const results = []
    let matched = 0
    for (const q of input) {
      const query = {
        t: String(q?.t || '').slice(0, 160),
        ar: String(q?.ar || '').slice(0, 120),
        al: String(q?.al || '').slice(0, 160),
        ms: Math.max(0, Math.min(3600000, Number(q?.ms) || 0)),
      }
      if (!query.t) {
        results.push({ t: query.t, ar: query.ar, track: null, reason: 'not_found' })
        continue
      }

      const ckey = normTS(query.t) + '|' + normS(query.ar) + '|' + normS(query.al)
      const cached = cacheGet(resultCache, ckey)
      let track = null
      let reason = 'not_found'
      if (cached) {
        track = cached.track
        reason = cached.reason
      } else {
        try {
          const r = await matchOne(query, libIndex)
          track = r.track
          reason = r.reason
        } catch {
          track = null
          reason = 'network'
        }
        // 仅缓存确定结果；限流 / 网络失败留给前端重试
        if (reason === 'ok' || reason === 'not_found' || reason === 'no_result') {
          if (resultCache.size > 4000) resultCache.clear()
          resultCache.set(ckey, { track, reason, at: Date.now() })
        }
      }

      if (track) matched++
      results.push({ t: query.t, ar: query.ar, track, reason })
    }
    res.json({ results, matched, total: input.length })
  })

  // 把 Echo 曲目写入本机真实歌单
  app.post('/api/applemusic/add', auth, json, async (req, res) => {
    if (process.platform !== 'darwin') {
      return res.status(400).json({ error: '需要在 macOS 上运行 Echo 服务端' })
    }
    const target = String(req.body?.playlist || '').slice(0, 200)
    const input = Array.isArray(req.body?.tracks) ? req.body.tracks.slice(0, 20) : []
    if (!target || /[\t\n\r"]/.test(target)) return res.status(400).json({ error: '歌单名称不正确' })
    if (!input.length) return res.status(400).json({ error: '缺少 tracks' })
    try {
      // 目标歌单必须存在且非智能
      const meta = (
        await runOSA(
          `tell application "Music" to return (smart of user playlist "${esc(target)}") as text`,
          15000
        )
      ).trim()
      if (meta === 'true') return res.status(400).json({ error: '智能歌单不能手动添加歌曲' })

      const rows = await getLocalIndex()
      // 目标歌单现有成员，用于去重
      const memberOut = await runOSA(
        `with timeout of 60 seconds
tell application "Music"
  set out to ""
  set k to count of every track of user playlist "${esc(target)}"
  if k > 0 then
    tell user playlist "${esc(target)}"
      set nm to get name of every track
      set ar to get artist of every track
    end tell
    repeat with i from 1 to k
      set out to out & item i of nm & tab & item i of ar & linefeed
    end repeat
  end if
  return out
end tell
end timeout`,
        80000
      )
      const members = new Set()
      for (const line of memberOut.split('\n')) {
        if (!line.trim()) continue
        const [t, ar] = line.split('\t')
        members.add(normTS(t) + '|' + normS(ar))
      }

      const results = []
      const dupCmds = []
      for (const q of input) {
        const query = {
          t: String(q?.t || '').slice(0, 160),
          ar: String(q?.ar || '').slice(0, 120),
          al: String(q?.al || '').slice(0, 160),
        }
        const key = normTS(query.t) + '|' + normS(query.ar)
        if (members.has(key)) {
          results.push({ t: query.t, ar: query.ar, status: 'exists' })
          continue
        }
        const hit = findLocal(rows, query)
        if (!hit) {
          results.push({ t: query.t, ar: query.ar, status: 'missing' })
          continue
        }
        if (hit.pl === target) {
          results.push({ t: query.t, ar: query.ar, status: 'exists' })
          continue
        }
        dupCmds.push(
          `duplicate track ${hit.i} of user playlist "${esc(hit.pl)}" to user playlist "${esc(target)}"`
        )
        members.add(key)
        results.push({ t: query.t, ar: query.ar, status: 'added' })
      }
      if (dupCmds.length) {
        await runOSA(
          `with timeout of 120 seconds
tell application "Music"
  ${dupCmds.join('\n  ')}
end tell
end timeout`,
          150000
        )
        localIdx = { at: 0, rows: [] } // 写入后使索引失效
      }
      res.json({ results })
    } catch (err) {
      res.status(502).json({ error: '写入音乐 App 失败', detail: err.message })
    }
  })

  // 本机资料库没有的曲目：在 Music 中打开其 Apple Music 页面，便于手动添加
  app.post('/api/applemusic/open', auth, json, async (req, res) => {
    const id = String(req.body?.id || '')
    if (!/^\d{3,20}$/.test(id)) return res.status(400).json({ error: '曲目 ID 不正确' })
    try {
      await new Promise((resolve, reject) => {
        execFile('open', [`https://music.apple.com/us/song/${id}`], { timeout: 10000 }, (err) =>
          err ? reject(err) : resolve()
        )
      })
      res.json({ ok: true })
    } catch (err) {
      res.status(502).json({ error: '打开 Music 失败', detail: String(err.message).slice(0, 200) })
    }
  })
}