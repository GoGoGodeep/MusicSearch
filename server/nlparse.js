/**
 * 自然语言解析（可选模型能力）
 * ---------------------------------------------------------------
 * 约束：
 *   1. 密钥只存在服务端环境变量，绝不下发浏览器。
 *   2. 只接收用户的查询文本（以及可选的上一轮条件），不接收画像、播放历史或曲库。
 *   3. 模型只能返回受校验的结构化条件；任何越界字段一律丢弃。
 *   4. 未配置模型、超时、上游报错、输出非法 → 返回明确错误码，
 *      客户端据此回退本地规则解析（本地解析始终可用）。
 *
 * 环境变量：
 *   ECHO_LLM_KEY    必填，缺失即视为未启用
 *   ECHO_LLM_BASE   默认 https://api.openai.com/v1
 *   ECHO_LLM_MODEL  默认 gpt-4o-mini
 *   ECHO_LLM_TIMEOUT 默认 6000ms
 */

const GENRES = [
  '华语流行','粤语流行','日本流行','韩国流行','流行','摇滚','另类独立','电子','嘻哈','节奏布鲁斯','灵魂放克',
  '爵士','蓝调','古典','器乐','民谣','乡村','原声带','动漫游戏','雷鬼','拉丁','非洲音乐','世界音乐','金属','朋克',
]
const MOODS = ['calm', 'focus', 'warm', 'melancholy', 'energetic', 'dark', 'dreamy', 'groove']
const SCENES = ['commute', 'night', 'focus', 'workout', 'relax', 'shuffle']
const LANGUAGES = ['mandarin', 'cantonese', 'japanese', 'korean', 'english', 'latin', 'french', 'german', 'southasian']
const INSTRUMENTS = ['guitar', 'piano', 'strings', 'sax', 'synth', 'drums', 'bass', 'harmonica', 'chinese']
const EXPLORATION = ['familiar', 'balanced', 'explore', 'deep']

const SYSTEM = `你是音乐检索意图解析器。把用户的一句话转换成结构化条件，只输出 JSON，不要解释。
字段（全部可选）：
- genres: 取值必须在 ${GENRES.join(' / ')} 中
- genreMode: "prefer" | "must"
- moods: 取值在 ${MOODS.join(' / ')} 中
- scenes: 取值在 ${SCENES.join(' / ')} 中
- languages: 取值在 ${LANGUAGES.join(' / ')} 中
- eras: [{from: 年份, to: 年份}]，十年段如 1990-2000
- instruments: 取值在 ${INSTRUMENTS.join(' / ')} 中
- vocals: "instrumental" | "vocal" | null
- energy: {min: 0..1, max: 0..1}，由「安静 / 不要太快 / 嗨」推导
- refs: [{text: "参考歌曲或艺人原文", hint: "早期/最近 等"}]，只抄写原文，不要编造歌名
- refArtists: string[]
- exploration: ${EXPLORATION.join(' / ')}
- mainstream: 0..1
- excludeTexts: 用户明确不要的内容原文
- excludeArtists: string[]
- excludeGenres: 同上流派白名单
- noRepeatArtist: boolean
- keywords: 其余可用于歌名/艺人模糊匹配的实词
绝对不要输出曲目 ID、曲名列表或任何曲库内容。无法判断的字段直接省略。`

function sanitize(raw) {
  if (!raw || typeof raw !== 'object') return null
  const o = raw
  const arr = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(0, 12) : [])
  const within = (v, allow) => arr(v).filter((x) => allow.includes(x))
  const out = {}
  const g = within(o.genres, GENRES)
  if (g.length) out.genres = g
  if (o.genreMode === 'must' || o.genreMode === 'prefer') out.genreMode = o.genreMode
  const m = within(o.moods, MOODS)
  if (m.length) out.moods = m
  const s = within(o.scenes, SCENES)
  if (s.length) out.scenes = s
  const l = within(o.languages, LANGUAGES)
  if (l.length) out.languages = l
  if (Array.isArray(o.eras)) {
    const eras = []
    for (const e of o.eras.slice(0, 4)) {
      const from = Number(e && e.from)
      const to = Number(e && e.to)
      if (Number.isFinite(from) && Number.isFinite(to) && from >= 1900 && to <= 2100 && from < to) eras.push({ from, to })
    }
    if (eras.length) out.eras = eras
  }
  const i = within(o.instruments, INSTRUMENTS)
  if (i.length) out.instruments = i
  if (o.vocals === 'instrumental' || o.vocals === 'vocal') out.vocals = o.vocals
  if (o.energy && typeof o.energy === 'object') {
    const min = Number(o.energy.min)
    const max = Number(o.energy.max)
    if (Number.isFinite(min) && Number.isFinite(max) && min >= 0 && max <= 1 && min < max) out.energy = { min, max }
  }
  if (Array.isArray(o.refs)) {
    const refs = []
    for (const r of o.refs.slice(0, 3)) {
      const text = String(r && r.text ? r.text : '').trim().slice(0, 60)
      if (text.length >= 2) refs.push({ text, hint: r.hint ? String(r.hint).slice(0, 12) : undefined })
    }
    if (refs.length) out.refs = refs
  }
  const ra = arr(o.refArtists).slice(0, 3)
  if (ra.length) out.refArtists = ra
  if (EXPLORATION.includes(o.exploration)) out.exploration = o.exploration
  if (typeof o.mainstream === 'number' && o.mainstream >= 0 && o.mainstream <= 1) out.mainstream = o.mainstream
  const ex = arr(o.excludeTexts).slice(0, 6)
  if (ex.length) out.excludeTexts = ex
  const ea = arr(o.excludeArtists).slice(0, 6)
  if (ea.length) out.excludeArtists = ea
  const eg = within(o.excludeGenres, GENRES)
  if (eg.length) out.excludeGenres = eg
  if (o.noRepeatArtist === true) out.noRepeatArtist = true
  const kw = arr(o.keywords).slice(0, 6)
  if (kw.length) out.keywords = kw
  return Object.keys(out).length ? out : null
}

function capability() {
  return {
    available: Boolean(process.env.ECHO_LLM_KEY),
    model: process.env.ECHO_LLM_MODEL || 'gpt-4o-mini',
    base: (process.env.ECHO_LLM_BASE || 'https://api.openai.com/v1').replace(/\/+$/, ''),
    /** 明确告知前端：只发送查询文本 */
    sendsProfile: false,
    timeoutMs: Number(process.env.ECHO_LLM_TIMEOUT || 6000),
  }
}

// 简易限流：单 IP 每 10 分钟 30 次，避免误用与费用失控
const hits = new Map()
function rateLimited(ip) {
  const now = Date.now()
  const list = (hits.get(ip) || []).filter((t) => now - t < 600_000)
  if (list.length >= 30) return true
  list.push(now)
  hits.set(ip, list)
  if (hits.size > 5000) hits.clear()
  return false
}

export function mountNLParse(app) {
  app.get('/api/nlparse', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.json(capability())
  })

  app.post('/api/nlparse', async (req, res) => {
    const cap = capability()
    if (!cap.available) {
      return res.status(503).json({ error: '未配置模型密钥，使用本地解析', code: 'no_key' })
    }
    if (rateLimited(req.ip || 'unknown')) {
      return res.status(429).json({ error: '解析请求过于频繁，请稍后再试', code: 'rate_limited' })
    }
    const text = String((req.body && req.body.text) || '').trim().slice(0, 240)
    if (!text) return res.status(400).json({ error: '缺少查询文本', code: 'bad_request' })

    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), cap.timeoutMs)
    try {
      const r = await fetch(`${cap.base}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.ECHO_LLM_KEY}` },
        body: JSON.stringify({
          model: cap.model,
          temperature: 0.1,
          max_tokens: 500,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: SYSTEM },
            { role: 'user', content: text },
          ],
        }),
        signal: controller.signal,
      })
      if (!r.ok) {
        const detail = await r.text().catch(() => '')
        return res.status(502).json({ error: `模型服务返回 ${r.status}`, code: 'upstream', detail: detail.slice(0, 200) })
      }
      const json = await r.json()
      const content = json?.choices?.[0]?.message?.content
      let parsed = null
      try {
        parsed = JSON.parse(content)
      } catch {
        return res.status(502).json({ error: '模型输出不是合法 JSON', code: 'bad_output' })
      }
      const clean = sanitize(parsed)
      if (!clean) return res.status(502).json({ error: '模型输出没有可用的结构化条件', code: 'bad_output' })
      res.setHeader('Cache-Control', 'no-store')
      res.json({ query: clean, model: cap.model })
    } catch (err) {
      const aborted = err?.name === 'AbortError'
      res.status(aborted ? 504 : 502).json({
        error: aborted ? '模型解析超时' : '模型解析失败',
        code: aborted ? 'timeout' : 'upstream',
      })
    } finally {
      clearTimeout(timer)
    }
  })

  // 能力清单：让前端清楚哪些能力真的可用
  app.get('/api/capabilities', (_req, res) => {
    const cap = capability()
    res.setHeader('Cache-Control', 'no-store')
    res.json({
      llm: cap.available ? { available: true, model: cap.model, sendsProfile: false } : { available: false },
      lyrics: true,
      applemusic: process.platform === 'darwin' ? 'loopback-only' : 'unsupported',
    })
  })
}
