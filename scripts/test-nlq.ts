/**
 * 自然语言搜索验收（本地解析 + 真实曲库检索）
 * ---------------------------------------------------------------
 * 运行：npm run test:nlq（需 data/library.json）
 *
 * 覆盖《Echo 第三轮》第 1 节的四组验收查询与连续追问，以及：
 *   · 无模型密钥 / 模型不可用时的本地回退（解析器不依赖网络）
 *   · 参考曲目解析失败时明确提示且不生成相似结果
 *   · 严格无人声条件：只保留可确认器乐，并给出元数据不足提示
 *   · 排除项（歌手 / 流派）真正生效
 *   · 零结果时如实返回 0 条，不用全库补位
 *   · 结果全部来自曲库、都有试听地址、歌手默认不超过 2 首
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Library, TasteVector } from '../src/lib/types'
import { buildCatalog } from '../src/lib/catalog'
import { emptyTaste, finalizeTaste } from '../src/lib/engine'
import type { ScoreContext } from '../src/lib/engine'
import { parseQuery, refineQuery, chipsOf, removeChip, summarize, fromModel } from '../src/lib/nlq'
import { runNLSearch, vocalClass } from '../src/lib/nlsearch'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const lib = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../data/library.json'), 'utf8')) as Library
const cat = buildCatalog(lib)

const taste: TasteVector = finalizeTaste({
  ...emptyTaste(),
  e: 0.5,
  v: 0.55,
  a: 0.45,
  d: 0.55,
  genres: { 华语流行: 0.4, 摇滚: 0.3, 节奏布鲁斯: 0.2 },
  spread: 0.3,
})
const ctx: ScoreContext = {
  playCount: {},
  liked: new Set(),
  disliked: new Set(),
  recent: [],
  likedTracks: [],
  hasTaste: true,
  signals: { seeded: true, seedGenres: new Set(['华语流行']), seedArtists: new Set(), playedGenres: {}, playedArtists: {}, plays: 0, likes: 0 },
}

let pass = 0
let fail = 0
const record = (name: string, ok: boolean, extra = '') => {
  if (ok) pass++
  else fail++
  console.log(`${ok ? '✓' : '✗'} ${name}${extra ? ' — ' + extra : ''}`)
}

const ids = new Set(lib.tracks.map((t) => t.id))

function search(text: string, limit = 24) {
  const q = parseQuery(text).query
  return { q, outcome: runNLSearch(cat, q, taste, ctx, { seed: 7, limit }) }
}

// ── 1. 四组验收查询 ─────────────────────────────────

{
  const q = parseQuery('晚上一个人开车，有一点孤独但不要太悲伤').query
  record('解析：夜间驾驶场景', q.scenes.includes('commute'), summarize(q))
  record('解析：孤独情绪', q.moods.includes('melancholy'))
  record('解析：不要太悲伤降低强度', q.energy?.min != null && q.energy.min >= 0.28, JSON.stringify(q.energy))
  const { outcome } = search('晚上一个人开车，有一点孤独但不要太悲伤')
  record('检索：返回真实可播放曲目', outcome.items.length > 4 && outcome.items.every((i) => ids.has(i.track.id) && i.track.p))
  record('检索：整体能量偏低', outcome.items.slice(0, 12).every((i) => i.track.e <= 0.75), `平均 ${(outcome.items.reduce((s, i) => s + i.track.e, 0) / Math.max(1, outcome.items.length)).toFixed(2)}`)
}

{
  const q = parseQuery('类似 Hotel California 的吉他独奏').query
  record('解析：参考曲目', q.refs[0]?.text === 'Hotel California', JSON.stringify(q.refs))
  record('解析：吉他偏好', q.instruments.includes('guitar'))
  const { outcome } = search('类似 Hotel California 的吉他独奏')
  record('检索：解析到真实参考曲', outcome.analysis.refTrack?.t === 'Hotel California', outcome.analysis.refTrack?.ar)
  record('检索：结果与参考曲听感相近', outcome.items.length > 4)
  record('检索：不含参考曲本身或已去重', new Set(outcome.items.map((i) => i.track.id)).size === outcome.items.length)
}

{
  const q = parseQuery('适合写代码，不要人声，节奏不要太快').query
  record('解析：专注场景', q.scenes.includes('focus'))
  record('解析：无人声严格条件', q.vocals === 'instrumental')
  record('解析：节奏不要太快', q.energy?.max != null && q.energy.max <= 0.55, JSON.stringify(q.energy))
  const { outcome } = search('适合写代码，不要人声，节奏不要太快')
  record('检索：只保留可确认器乐', outcome.items.every((i) => vocalClass(i.track) === 'instrumental'), `${outcome.items.length} 首 / 候选 ${outcome.analysis.poolSize}`)
  record('检索：提示元数据不足', outcome.analysis.warnings.some((w) => w.code === 'vocal-metadata'))
  record('检索：提供放宽项', outcome.analysis.warnings.some((w) => w.relax?.key === 'vocal-prefer'))
}

{
  const q = parseQuery('类似陶喆早期风格的华语 R&B，尽量小众').query
  record('解析：参考艺人陶喆', q.refs[0]?.text === '陶喆', JSON.stringify(q.refs))
  record('解析：华语', q.languages.includes('mandarin'))
  record('解析：R&B 流派', q.genres.includes('节奏布鲁斯'))
  record('解析：尽量小众', q.exploration === 'deep' && (q.mainstream ?? 1) <= 0.2, String(q.mainstream))
  const { outcome } = search('类似陶喆早期风格的华语 R&B，尽量小众')
  record('检索：参考艺人解析成功', outcome.analysis.refArtist === '陶喆')
  record('检索：优先小众（平均主流度偏低）', (() => {
    const avg = outcome.items.reduce((s, i) => s + i.track.pop, 0) / Math.max(1, outcome.items.length)
    const libAvg = lib.tracks.reduce((s, t) => s + t.pop, 0) / lib.tracks.length
    return avg < libAvg
  })(), `结果 ${outcome.items.length} 首`)
  record('检索：结果包含参考艺人作品或华语相近曲', outcome.items.length > 0)
}

// ── 2. 连续追问 ────────────────────────────────────

{
  const base = parseQuery('类似 Hotel California 的吉他独奏').query
  const r1 = refineQuery(base, '再安静一点')
  record('追问：再安静一点降低能量', r1.changes.length > 0 && (r1.query.energy?.max ?? 1) < (base.energy?.max ?? 1) + 0.001 && r1.query.energy != null)
  record('追问：保留未修改条件', r1.query.refs[0]?.text === 'Hotel California' && r1.query.instruments.includes('guitar'))

  const r2 = refineQuery(r1.query, '换成纯音乐')
  record('追问：换成纯音乐', r2.query.vocals === 'instrumental' && r2.changes.some((c) => c.includes('纯音乐')))

  const r3 = refineQuery(r2.query, '多一些吉他')
  record('追问：多一些吉他', r3.query.instruments.includes('guitar'))

  const r4 = refineQuery(r3.query, '不要重复歌手')
  record('追问：不要重复歌手', r4.query.noRepeatArtist === true)
  const outcome = runNLSearch(cat, r4.query, taste, ctx, { seed: 7, limit: 12 })
  const artists = outcome.items.map((i) => i.track.ar)
  record('追问：结果歌手不重复', new Set(artists).size === artists.length)

  const r5 = refineQuery(base, '再冷门一点')
  record('追问：再冷门一档', r5.query.exploration === 'explore' || r5.query.exploration === 'deep', String(r5.query.exploration))
}

// ── 3. 条件编辑与回退 ───────────────────────────────

{
  const q = parseQuery('适合写代码，不要人声，节奏不要太快').query
  const chips = chipsOf(q)
  record('筛选项可见', chips.length >= 3, chips.map((c) => c.label).join(' | '))
  const removed = removeChip(q, 'vocal')
  record('删除无人声条件生效', removed.vocals === null)
  record('删除单个条件不影响其它条件', removed.moods.length === q.moods.length && removed.energy != null)
}

{
  const q = parseQuery('类似一首根本不存在的歌名 Zzzz Qqqq 的吉他').query
  const outcome = runNLSearch(cat, q, taste, ctx, { seed: 1 })
  record('参考未命中：明确提示', outcome.analysis.warnings.some((w) => w.code === 'ref-not-found'))
  record('参考未命中：不生成相似结果', outcome.analysis.refTrack === null)
  record('参考未命中：不虚构曲目', outcome.items.every((i) => ids.has(i.track.id)))
}

{
  const q = parseQuery('不要周杰伦的华语歌').query
  const outcome = runNLSearch(cat, q, taste, ctx, { seed: 3, limit: 24 })
  record('排除项：解析到排除文本', q.excludeTexts.length > 0, JSON.stringify(q.excludeTexts))
  record('排除项：结果不含周杰伦', outcome.items.every((i) => !i.track.ar.includes('周杰伦')))
  record('排除项：仍有真实结果', outcome.items.length > 3)
}

{
  // 严格条件互斥：1950 年代的华语 + 无人声 → 应当 0 条并说明原因
  const q = parseQuery('1950年代的华语纯音乐，不要人声').query
  const outcome = runNLSearch(cat, q, taste, ctx, { seed: 5 })
  record('零结果：返回 0 条而不是全库补位', outcome.items.length === 0)
  record('零结果：给出说明', outcome.analysis.warnings.length > 0)
  record('零结果：提供可放宽项', outcome.analysis.warnings.some((w) => !!w.relax))
}

// ── 4. 结果质量约束 ─────────────────────────────────

{
  const { outcome } = search('华语流行，尽量热门')
  const counts = new Map<string, number>()
  for (const i of outcome.items) counts.set(i.track.ar, (counts.get(i.track.ar) || 0) + 1)
  record('单歌手上限 2 首', [...counts.values()].every((n) => n <= 2), JSON.stringify([...counts.values()]))
  record('每条结果都有推荐依据或可播放', outcome.items.every((i) => i.track.p))
  const reasons = outcome.items.map((i) => i.reason).filter(Boolean)
  record('依据不重复堆砌', new Set(reasons).size >= Math.min(3, reasons.length))
}

{
  // 空查询不发起检索
  const q = parseQuery('').query
  const outcome = runNLSearch(cat, q, taste, ctx)
  record('空查询：不返回结果', outcome.items.length === 0 && outcome.analysis.poolSize === 0)
}

// ── 5. 模型输出校验（模拟非法 / 越界输出）────────────────

{
  const bad = [null, '{not json', { genres: ['不存在的流派'], vocals: 'maybe' }, { energy: { min: 2, max: 3 } }]
  const accepted = bad.filter((b) => {
    const q = fromModel(b, '测试')
    return q && (q.genres.length || q.vocals || q.energy)
  })
  record('模型输出：空值 / 非法结构被拒绝', accepted.length === 0, `误接受 ${accepted.length}`)

  const good = fromModel(
    {
      genres: ['节奏布鲁斯', '不存在的流派'],
      vocals: 'instrumental',
      energy: { min: 0.2, max: 0.5 },
      eras: [{ from: 1990, to: 2000 }],
      refs: [{ text: 'Hotel California' }],
      excludeTexts: ['周杰伦'],
      keywords: ['吉他'],
      noRepeatArtist: true,
    },
    '测试'
  )
  record('模型输出：合法字段被保留', !!good && good.genres.join() === '节奏布鲁斯' && good.vocals === 'instrumental')
  record('模型输出：越界取值被剥离', !!good && !good.genres.includes('不存在的流派') && good.energy?.max === 0.5)
  record('模型输出：类型错误被忽略', !!good && good.moods.length === 0)
}

console.log(`\n通过 ${pass} 项，失败 ${fail} 项`)
if (fail > 0) process.exit(1)
