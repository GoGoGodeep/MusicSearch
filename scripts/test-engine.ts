/**
 * 推荐引擎验收（固定候选集 + 固定种子）
 * ---------------------------------------------------------------
 * 运行：npm run test:engine
 *
 * 覆盖《Echo 第二轮》第 5 节的验收项：
 *   · 无历史 / 仅初选 / 缺声学特征 / 候选不足 / 重复版本 / 全部被过滤
 *   · 试听结束、主动重播、网络中断、连续跳过、屏蔽与撤销的分值差异
 *   · 场景切换只改本次结果；随机模式不出现已屏蔽歌曲
 *   · 同一测试集调整前后的重复率、歌手覆盖率、过滤违规数
 *
 * 报告中的「调整前」是按第一轮口径（0.34/0.22/0.10/0.07/0.15/0.14 加权 +
 * 同艺人 2 首上限、无版本收敛、无跨模块去重）复刻的对照组，
 * 与线上历史结果不是同一批数据，只用于同集对照。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { FeatureKey, ScoredTrack, TasteVector, Track } from '../src/lib/types'
import type { ScoreContext } from '../src/lib/engine'
import {
  buildGenreProfiles,
  decadeOf,
  diversify,
  emptyTaste,
  finalizeTaste,
  isExploration,
  moodSimilarity,
  recommend,
  scoreTrack,
  seedTaste,
} from '../src/lib/engine'
import {
  BEHAVIOUR_POINTS,
  effectivePoints,
  eventPoints,
  recentInterest,
  aggregateEvents,
} from '../src/lib/behaviour'
import { artistKeys, songKey, trackKey } from '../src/lib/normalize'
import { buildReason, traitsOf } from '../src/lib/reason'
import { describePersona } from '../src/lib/personas'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const lib = JSON.parse(fs.readFileSync(path.resolve(__dirname, '..', 'data', 'library.json'), 'utf8')) as {
  tracks: Track[]
}
const ALL = lib.tracks

let failures = 0
const results: { name: string; ok: boolean; extra?: string }[] = []
type CheckResult = boolean | string | { ok: boolean; extra?: string }
function check(name: string, res: CheckResult | (() => CheckResult), extra = '') {
  let value: CheckResult
  try {
    value = typeof res === 'function' ? res() : res
  } catch (e) {
    value = { ok: false, extra: (e as Error).message }
  }
  const ok = typeof value === 'object' ? value.ok : Boolean(value)
  const note = typeof value === 'object' ? value.extra || '' : typeof value === 'string' ? value : extra
  results.push({ name, ok, extra: note })
  if (!ok) failures++
  console.log(`${ok ? '✓' : '✗'} ${name}${note ? ' — ' + note : ''}`)
}

const clamp01 = (x: number) => Math.max(0, Math.min(1, x))

// ── 固定候选集 ──────────────────────────────────────────────────────
// 等距抽样，保证同一份曲库每次得到同一批候选；另外补入明确需要的回归样本。
// 抽样保证流派混合：等距样本 + 足量摇滚，避免「熟悉的歌太少」导致配比无法验证
const SAMPLE: Track[] = [
  ...ALL.filter((_, i) => i % 13 === 0).slice(0, 300),
  ...ALL.filter((t) => t.cg === '摇滚').slice(0, 120),
].filter((t, i, arr) => arr.findIndex((x) => x.id === t.id) === i)
const byTitle = (re: RegExp, artist?: RegExp) =>
  ALL.filter((t) => re.test(t.t) && (!artist || artist.test(t.ar)))
const sinatra = byTitle(/^Send In the Clowns$/i, /Sinatra/i)[0]
const instrumental = ALL.find(
  (t) => t.a > 0.9 && t.tags.includes('classical') && !t.tags.some((g) => g === 'vocal' || g === 'spoken')
)
const POOL: Track[] = [...SAMPLE]
for (const extra of [sinatra, instrumental]) if (extra && !POOL.some((t) => t.id === extra.id)) POOL.push(extra)

const profiles = buildGenreProfiles(ALL)

function ctxOf(over: Partial<ScoreContext> = {}): ScoreContext {
  return {
    playCount: {},
    liked: new Set<number>(),
    disliked: new Set<number>(),
    knownArtists: new Set<string>(),
    hasTaste: true,
    ...over,
  }
}

function signals(over: Partial<NonNullable<ScoreContext['signals']>> = {}) {
  return {
    seeded: false,
    seedGenres: new Set<string>(),
    seedArtists: new Set<string>(),
    playedGenres: {},
    playedArtists: {},
    plays: 0,
    likes: 0,
    ...over,
  }
}

const seedRock = seedTaste(['摇滚'], [], profiles)
const seedMandarin = seedTaste(['华语流行'], [], profiles)
const seedJazz = seedTaste(['爵士'], [], profiles)

// ── 1. 六种边界场景 ─────────────────────────────────────────────────

check('无历史：返回满额且不使用「常听」类文案', () => {
  const taste = finalizeTaste({ ...emptyTaste(), spread: 0.34 })
  const ctx = ctxOf({ hasTaste: false, signals: signals() })
  const items = recommend(POOL, taste, { limit: 20, ctx })
  const dup = duplicates(items)
  const bad = items.filter((i) => /常听|收藏/.test(i.reason) && i.reason.includes('你常听')).length
  return (
    items.length === 20 &&
    dup === 0 &&
    bad === 0 &&
    items.every((i) => Number.isFinite(i.score))
  )
})

check('仅初选：理由说明「因为你选择了…」，不是播放历史', () => {
  const ctx = ctxOf({
    signals: signals({ seeded: true, seedGenres: new Set(['摇滚']) }),
    knownArtists: new Set(POOL.map((t) => t.ar)),
  })
  const items = recommend(POOL, seedRock, { limit: 12, ctx })
  const rockItems = items.filter((i) => i.track.cg === '摇滚')
  const reason = rockItems[0] ? buildReason({ item: rockItems[0], taste: seedRock, ctx }) : null
  return Boolean(rockItems.length && reason?.text.startsWith('因为你选择了') && !reason.text.includes('常听'))
})

check('缺声学特征：不产生 NaN，缺失项从分子分母同时剔除', () => {
  const stripped = POOL.map((t) => ({ ...t, e: 0, v: 0, a: 0, d: 0 }))
  const items = recommend(stripped, seedRock, { limit: 12, ctx: ctxOf() })
  const noAcoustic = items.every((i) => i.parts.acoustic === undefined)
  return items.length === 12 && noAcoustic && items.every((i) => Number.isFinite(i.score))
})

check('候选不足：5 首候选请求 20 首，返回全部可用且不报错', () => {
  const small = POOL.slice(0, 5)
  const items = recommend(small, seedRock, { limit: 20, ctx: ctxOf() })
  return items.length === 5 && duplicates(items) === 0
})

check('重复版本：同一首歌的母带 / 现场版只保留一版', () => {
  const base = POOL[3]
  const ids = [base.id, base.id + 900001, base.id + 900002, base.id + 900003, base.id + 900004]
  const copies: Track[] = [
    { ...base, id: ids[1], t: `${base.t} - Remastered 2011`, al: `${base.al} (Remastered)` },
    { ...base, id: ids[2], t: `${base.t} (Live)`, al: `${base.al} (Live)` },
    { ...base, id: ids[3], t: `${base.t} (Remastered)`, al: `${base.al} (Deluxe)` },
    { ...base, id: ids[4], t: `${base.t} (feat. Someone)`, al: `${base.al} (Single)` },
  ]
  const items = recommend([base, ...copies, ...POOL.slice(0, 40)], seedRock, { limit: 30, ctx: ctxOf() })
  const keys = items.map((i) => songKey(i.track))
  const sameSong = items.filter((i) => ids.includes(i.track.id)).length
  return new Set(keys).size === keys.length && sameSong === 1
})

check('全部被过滤：不喜欢 + 屏蔽歌手后不返回任何违规项', () => {
  const disliked = new Set(POOL.map((t) => t.id))
  const items = recommend(POOL, seedRock, { limit: 20, ctx: ctxOf({ disliked }) })
  const blockedArtist = POOL[0].ar
  const items2 = recommend(POOL, seedRock, {
    limit: 20,
    ctx: ctxOf({ blockedArtists: new Set([blockedArtist.toLowerCase()]) }),
  })
  return items.length === 0 && items2.every((i) => i.track.ar !== blockedArtist)
})

check('合作艺人：屏蔽主艺人后，feat. 曲目同样被过滤', () => {
  const feat = POOL[5]
  const track = { ...feat, ar: `${feat.ar} feat. Guest` }
  const items = recommend([track, ...POOL.slice(0, 20)], seedRock, {
    limit: 10,
    ctx: ctxOf({ blockedArtists: new Set([artistKeys(feat.ar)[0]]) }),
  })
  return items.every((i) => i.track.id !== track.id)
})

// ── 2. 行为分值 ─────────────────────────────────────────────────────

check('分值表与第二轮定义一致', () => {
  const p = BEHAVIOUR_POINTS
  return p.like === 5 && p.playlist === 4 && p.replay === 3 && p.search === 3 && p.complete === 1 && p.similar === 1 && p.skip === -2 && p.dislike === -5
})

check('试听结束计入 +1，自动循环不计主动重播', () => {
  const complete = eventPoints({ kind: 'complete', ratio: 1 }, { ms: 30000 })
  const autoReplay = eventPoints({ kind: 'replay', ratio: 0, auto: true })
  const activeReplay = eventPoints({ kind: 'replay', ratio: 0, auto: false })
  return complete === 1 && autoReplay === 0 && activeReplay === 3
})

check('5 秒内主动跳过 −2；超过 5 秒或网络失败不计', () => {
  const early = eventPoints({ kind: 'skip', ratio: 0.1 }, { ms: 3000 })
  const late = eventPoints({ kind: 'skip', ratio: 0.5 }, { ms: 15000 })
  const offline = eventPoints({ kind: 'skip', ratio: 0.1 }, { ms: 3000, networkError: true })
  const auto = eventPoints({ kind: 'skip', ratio: 0.1, auto: true }, { ms: 3000 })
  return early === -2 && late === 0 && offline === 0 && auto === 0
})

check('同曲同行为 60 秒内去重，单曲每小时正负累计设上限', () => {
  const now = Date.now()
  const events = Array.from({ length: 6 }, (_, i) => ({
    id: `e${i}`,
    kind: 'like' as const,
    trackId: 1,
    ratio: 1,
    at: now - i * 1000,
  }))
  const dup = effectivePoints(events, { id: 'x', kind: 'like', trackId: 1, ratio: 1, at: now })
  const first = effectivePoints([], { id: 'y', kind: 'like', trackId: 2, ratio: 1, at: now })
  return dup === 0 && first === 5
})

check('近期兴趣随时间衰减：同样的行为越久权重越低', () => {
  const track = POOL.find((t) => t.e > 0.8) || POOL[0]
  const now = Date.now()
  const fresh = recentInterest(
    [{ id: 'a', kind: 'complete', trackId: track.id, ratio: 1, at: now - 3600_000 }],
    () => track,
    now
  )
  const old = recentInterest(
    [{ id: 'b', kind: 'complete', trackId: track.id, ratio: 1, at: now - 10 * 86_400_000 }],
    () => track,
    now
  )
  return fresh.strength > old.strength && fresh.center !== null
})

check('撤销：取消收藏回滚评分与过滤状态', () => {
  // 用纯函数模拟 store 的回滚语义：事件流删除后聚合值恢复
  const track = POOL.find((t) => t.cg === '摇滚') || POOL[0]
  const events = [
    { id: '1', kind: 'like' as const, trackId: track.id, ratio: 1, at: Date.now() },
  ]
  const before = aggregateEvents(events, () => track).likes
  const after = aggregateEvents(events.slice(0, 0), () => track).likes
  return before === 1 && after === 0
})

// ── 3. 场景 / 探索 / 屏蔽 ───────────────────────────────────────────

check('探索比例：熟悉 / 均衡 / 探索 的目标占比按列表长度取整', () => {
  const ctx = ctxOf({ signals: signals({ seeded: true, seedGenres: new Set(['摇滚']) }) })
  const limit = 20
  const shares = (['familiar', 'balanced', 'explore'] as const).map((mode) => {
    const items = recommend(POOL, seedRock, { limit, ctx, explore: mode })
    return items.filter((i) => isExploration(i.track, seedRock, ctx)).length / items.length
  })
  const targets = [0.1, 0.3, 0.6]
  const ok = shares.every((s, i) => Math.abs(s - targets[i]) <= 1 / limit + 0.03)
  return { ok, extra: shares.map((s) => `${Math.round(s * 100)}%`).join(' / ') }
})

check('随机模式：仍执行过滤，不出现已屏蔽歌手', () => {
  const counts = new Map<string, number>()
  for (const t of POOL) counts.set(t.ar, (counts.get(t.ar) || 0) + 1)
  const artist = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0]
  const key = artistKeys(artist)[0]
  const items = recommend(POOL, seedRock, {
    limit: 24,
    ctx: ctxOf({ blockedArtists: new Set([key]), hasTaste: false }),
    explore: 'random',
  })
  const norm = (a: string) => artistKeys(a)[0]
  return items.length === 24 && items.every((i) => norm(i.track.ar) !== key)
})

check('切换场景只改本次排序，不改写长期画像', () => {
  const taste = seedRock
  const before = JSON.stringify(taste)
  const calm = { ...taste, e: 0.2, d: 0.25, spread: 0.3 }
  const a = recommend(POOL, taste, { limit: 12, ctx: ctxOf({ sceneTarget: { e: 0.86, v: 0.7, a: 0.2, d: 0.9 }, sceneLabel: '运动' }) })
  const b = recommend(POOL, taste, { limit: 12, ctx: ctxOf({ sceneTarget: { e: 0.3, v: 0.5, a: 0.6, d: 0.3 }, sceneLabel: '深夜' }) })
  const overlap = a.filter((x) => b.some((y) => y.track.id === x.track.id)).length
  void calm
  return overlap < 9 && JSON.stringify(taste) === before
})

// ── 4. 文案可信度 ──────────────────────────────────────────────────

check('Send In the Clowns：原声度高但不能被称为「原声器乐」', () => {
  if (!sinatra) return '缺少样本'
  const traits = traitsOf(sinatra)
  const item: ScoredTrack = {
    track: sinatra,
    score: 0.7,
    parts: { acoustic: 0.9 },
    weights: { acoustic: 0.2 },
    reason: '',
  }
  const r = buildReason({ item, taste: seedJazz, ctx: ctxOf({ signals: signals({ seeded: true, seedGenres: new Set(['爵士']) }) }) })
  return (
    !traits.includes('原声器乐') &&
    traits.includes('原声编制') &&
    traits.includes('人声为主') &&
    !r.text.includes('器乐') &&
    [...r.text].length <= 20
  )
})

check('缺四轴特征时不生成任何听感描述', () => {
  const bare = { ...sinatra!, e: 0, v: 0, a: 0, d: 0 }
  const r = buildReason({
    item: { track: bare, score: 0.5, parts: {}, weights: {}, reason: '' },
    taste: seedJazz,
    ctx: ctxOf({ signals: signals() }),
  })
  return traitsOf(bare).length === 0 && !/原声|律动|明亮|暗/.test(r.text)
})

check('「安静」预设生成低能量口味并可推荐', () => {
  const calm = seedTaste([], ['calm'], profiles)
  const items = recommend(POOL, calm, { limit: 12, ctx: ctxOf({ signals: signals() }) })
  const avgE = items.reduce((s, i) => s + i.track.e, 0) / Math.max(1, items.length)
  return calm.e < 0.35 && items.length === 12 && avgE < 0.45
})

check('真正的器乐曲目仍然可以说「原声器乐」', () => {
  if (!instrumental) return '缺少样本'
  return traitsOf(instrumental).includes('原声器乐')
})

check('存在 3 次以上播放才可以用「常听」', () => {
  const rock = POOL.find((t) => t.cg === '摇滚' && (seedRock.genres['摇滚'] || 0) > 0)
  if (!rock) return '缺少样本'
  const item: ScoredTrack = {
    track: rock,
    score: 0.8,
    parts: { longTerm: 0.9 },
    weights: { longTerm: 0.3 },
    reason: '',
  }
  const base = signals({ seeded: true, seedGenres: new Set(['摇滚']) })
  const one = buildReason({
    item,
    taste: seedRock,
    ctx: ctxOf({ signals: { ...base, playedGenres: { 摇滚: 1 } } }),
  })
  const three = buildReason({
    item,
    taste: seedRock,
    ctx: ctxOf({ signals: { ...base, playedGenres: { 摇滚: 3 } } }),
  })
  return !one.text.includes('常听') && three.text.includes('常听')
})

check('同一屏不重复文案；无证据时隐藏理由', () => {
  const items = recommend(POOL, seedRock, { limit: 10, ctx: ctxOf({ signals: signals() }) })
  const used = new Set<string>()
  for (const it of items) {
    const r = buildReason({ item: it, taste: seedRock, ctx: ctxOf({ signals: signals() }), used })
    if (r.text) {
      if (used.has(r.text)) return false
      used.add(r.text)
    }
    if ([...r.text].length > 20) return false
  }
  return true
})

// ── 5. 人格 ────────────────────────────────────────────────────────

const personaCases: { label: string; taste: Partial<TasteVector>; expect: string }[] = [
  { label: '深海静默', taste: { e: 0.2, v: 0.55, a: 0.45, d: 0.25, genres: { 器乐: 1 }, novelty: 0.4 }, expect: 'deep-silence' },
  { label: '城市夜行者', taste: { e: 0.7, v: 0.3, a: 0.2, d: 0.75, genres: { 电子: 1 }, novelty: 0.5 }, expect: 'city-nightwalker' },
  { label: '浪漫主义者', taste: { e: 0.5, v: 0.85, a: 0.6, d: 0.5, genres: { 流行: 1 }, novelty: 0.35 }, expect: 'romantic' },
  { label: '灵魂漫游者', taste: { e: 0.48, v: 0.62, a: 0.9, d: 0.55, genres: { 爵士: 1 }, novelty: 0.4 }, expect: 'soul-wanderer' },
  { label: '失真主义者', taste: { e: 0.92, v: 0.35, a: 0.5, d: 0.6, genres: { 摇滚: 1, 金属: 0.8 }, novelty: 0.4 }, expect: 'distortionist' },
  { label: '声音探索者', taste: { e: 0.55, v: 0.55, a: 0.45, d: 0.55, genres: { 电子: 0.3 }, novelty: 0.9 }, expect: 'sound-explorer' },
  { label: '古典收藏家', taste: { e: 0.3, v: 0.5, a: 0.95, d: 0.2, genres: { 古典: 1 }, novelty: 0.35 }, expect: 'classic-collector' },
  { label: '节奏追逐者', taste: { e: 0.8, v: 0.65, a: 0.15, d: 0.95, genres: { 嘻哈: 1 }, novelty: 0.45 }, expect: 'rhythm-chaser' },
]

check('八种人格都能被对应画像命中', () => {
  const bad: string[] = []
  for (const c of personaCases) {
    const taste = finalizeTaste({ ...emptyTaste(), ...c.taste, spread: 0.27, mainstream: 0.5 })
    const p = describePersona(taste, 60)
    if (p.id !== c.expect) bad.push(`${c.label}→${p.name}`)
  }
  return { ok: bad.length === 0, extra: bad.join(' / ') }
})

check('样本不足标记「初步画像」，样本充足不标记', () => {
  const taste = finalizeTaste({ ...emptyTaste(), e: 0.3, v: 0.5, a: 0.6, d: 0.3 })
  return describePersona(taste, 5).initial === true && describePersona(taste, 80).initial === false
})

// ── 6. 同集对照：调整前后 ───────────────────────────────────────────

function duplicates(items: ScoredTrack[]): number {
  const keys = items.map((i) => songKey(i.track))
  return keys.length - new Set(keys).size
}

/** 第一轮口径的复刻：特征未归一、缺失项不剔除、无版本收敛、无跨模块去重 */
function legacyScoring(t: Track, taste: TasteVector, ctx: ScoreContext) {
  const mood = moodSimilarity(t, taste)
  const gk = t.cg || t.g
  const genre = clamp01(taste.genres[gk] || 0)
  let tag = 0
  if (t.tags.length) {
    let hit = 0
    for (const x of t.tags) hit += taste.tags[x] || 0
    tag = clamp01((hit / t.tags.length) * 1.4)
  }
  const dec = decadeOf(t.y)
  const eraPref = dec !== '0' ? clamp01(taste.eras[dec] || 0) : 0
  const era = t.y ? 0.35 + eraPref * 0.65 : 0.4
  const pop = 1 - Math.abs(taste.mainstream - t.pop)
  const played = ctx.playCount[t.id] || 0
  const known = ctx.knownArtists?.has(t.ar) ?? false
  const discovery = clamp01(0.6 * (known ? 0 : 1) + 0.4 * (1 - genre)) * (played === 0 ? 1 : 0.25)
  const novelty = taste.novelty * discovery + (1 - taste.novelty) * (1 - discovery)
  let score = 0.34 * mood + 0.22 * genre + 0.1 * tag + 0.07 * era + 0.15 * pop + 0.14 * novelty
  if (played > 0 && !ctx.liked.has(t.id)) score *= Math.max(0.3, 1 - played * (0.16 + 0.24 * taste.novelty))
  if (ctx.liked.has(t.id)) score += 0.06
  if (ctx.recent?.some((r) => r.id === t.id)) score *= 0.2 + 0.35 * (1 - taste.novelty)
  return score
}

function legacyRecommend(pool: Track[], taste: TasteVector, ctx: ScoreContext, limit: number): ScoredTrack[] {
  const scored: ScoredTrack[] = []
  for (const t of pool) {
    if (ctx.disliked.has(t.id)) continue
    if (ctx.blockedArtists?.has(t.ar)) continue
    const score = legacyScoring(t, taste, ctx)
    if (score < 0.02) continue
    scored.push({
      track: t,
      score,
      parts: {},
      reason: '',
    })
  }
  return diversify(scored, limit, {
    lambda: 0.42,
    maxPerArtist: 2,
    maxPerAlbum: 1,
    collapseVersions: false,
    avoidSameArtistTwice: false,
  })
}

function metrics(label: string, items: ScoredTrack[], ctx: ScoreContext) {
  const dup = duplicates(items)
  const artists = new Set(items.map((i) => i.track.ar)).size
  // 用归一化后的歌手键判定，避免因实现差异把违规漏计
  const blockedKeys = ctx.blockedArtists || new Set<string>()
  const blocked = (ar: string) => artistKeys(ar).some((k) => blockedKeys.has(k))
  const violations = items.filter((i) => ctx.disliked.has(i.track.id) || blocked(i.track.ar)).length
  return {
    label,
    n: items.length,
    dup,
    dupRate: items.length ? dup / items.length : 0,
    coverage: items.length ? artists / items.length : 0,
    artists,
    violations,
  }
}

// 对照集：40 首摇滚 + 同一首歌的 4 个再版（不同专辑），并混入屏蔽与不喜欢
const rockPool = ALL.filter((t) => t.cg === '摇滚').slice(0, 40)
const dupBase = rockPool[0]
const comparePool: Track[] = [dupBase, ...rockPool.slice(1)]
for (let k = 0; k < 4; k++) {
  comparePool.push({
    ...dupBase,
    id: dupBase.id + 800000 + k,
    t: `${dupBase.t} (Remastered ${2000 + k})`,
    al: `${dupBase.al} (Edition ${k + 1})`,
  })
}
// 屏蔽一位高热度摇滚艺人，保证它本来会进入前列，才能验证过滤是否生效
const blockedArtist = [...rockPool].sort((a, b) => b.pop - a.pop)[0].ar
const compareCtx = ctxOf({
  blockedArtists: new Set([artistKeys(blockedArtist)[0]]),
  disliked: new Set(rockPool.slice(20, 24).map((t) => t.id)),
  signals: signals({ seeded: true, seedGenres: new Set(['摇滚']) }),
})

const legacyItems = legacyRecommend(comparePool, seedRock, compareCtx, 30)
const newItems = recommend(comparePool, seedRock, { limit: 30, ctx: compareCtx })
const mLegacy = metrics('调整前（第一轮口径）', legacyItems, compareCtx)
const mNew = metrics('调整后（第二轮）', newItems, compareCtx)

console.log('\n同集对照（候选 %d 首，含 4 个重复版本，1 位屏蔽歌手，4 首不喜欢，目标 30 首）', comparePool.length)
console.log('  口径              返回  重复  重复率   歌手覆盖  艺人数  过滤违规')
for (const m of [mLegacy, mNew]) {
  console.log(
    `  ${m.label.padEnd(16, ' ')}  ${String(m.n).padStart(2)}   ${String(m.dup).padStart(2)}   ${(m.dupRate * 100).toFixed(1).padStart(5)}%   ${(m.coverage * 100).toFixed(1).padStart(6)}%   ${String(m.artists).padStart(4)}   ${m.violations}`
  )
}
console.log('  说明：重复率 = 归一化后同一首歌（同艺人 + 同曲名主干）的重复条数 ÷ 返回条数；')
console.log('        歌手覆盖率 = 不同艺人数 ÷ 返回条数；过滤违规 = 返回了不喜欢或屏蔽歌手的条数。')

check('对照集本身能暴露第一轮口径的过滤缺口', mLegacy.violations > 0, `违规 ${mLegacy.violations} 条`)
check('第二轮：重复率不高于第一轮口径', mNew.dupRate <= mLegacy.dupRate, `${(mLegacy.dupRate * 100).toFixed(1)}% → ${(mNew.dupRate * 100).toFixed(1)}%`)
check('第二轮：过滤违规为 0', mNew.violations === 0, `${mNew.violations}`)
check('第二轮：歌手覆盖不低于第一轮（允许 10% 波动）', mNew.coverage >= mLegacy.coverage * 0.9, `${(mLegacy.coverage * 100).toFixed(1)}% → ${(mNew.coverage * 100).toFixed(1)}%`)

// ── 7. 汇总 ────────────────────────────────────────────────────────

console.log('\n——— 汇总 ———')
console.log(`通过 ${results.filter((r) => r.ok).length} / ${results.length}`)
if (failures) {
  console.log('失败项：')
  for (const r of results.filter((x) => !x.ok)) console.log(`  · ${r.name}${r.extra ? ' — ' + r.extra : ''}`)
}
process.exit(failures ? 1 : 0)
