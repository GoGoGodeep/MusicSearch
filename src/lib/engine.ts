/**
 * 推荐引擎（第二轮）
 * ---------------------------------------------------------------
 * 排序由六项归一化到 0–1 的特征加权：
 *
 *   长期兴趣 0.30 · 声学相似 0.20 · 当前场景 0.15
 *   近期兴趣 0.15 · 新鲜度 0.10 · 探索价值 0.10
 *
 * 关键约束：
 *   · 特征缺失时从分子与分母同时剔除，权重重新归一；六项全缺时回退到多样化推荐
 *   · 先做硬过滤（不喜欢 / 屏蔽歌手 / 减少此类推荐），再做多样性重排
 *   · 同一首歌的不同版本按 songKey 收敛，同一艺人 / 专辑设上限
 *   · 候选不足时逐级放宽多样性限制，但屏蔽名单永不放开
 *
 * 这里只做数学计算，文案由 lib/reason.ts 依据「对本次排序贡献最大的可验证信息」生成。
 */

import type {
  FeatureKey,
  MusicPersona,
  RecallSource,
  ScoredTrack,
  TasteVector,
  Track,
} from './types'
import { BEHAVIOUR_POINTS, hasAcoustics } from './behaviour'
import type { RecentInterest } from './behaviour'
import { artistKey, artistKeys, songKey, trackKey } from './normalize'

export type { MusicPersona }
export { describePersona } from './personas'

const clamp = (x: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, x))
const clamp01 = (x: number) => clamp(x, 0, 1)

export function decadeOf(year: number): string {
  if (!year) return '0'
  return String(Math.floor(year / 10) * 10)
}

export function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function hashSeed(str: string): number {
  let h = 2166136261
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

/** 归一化分布，保留相对强弱 */
function normalizeMap(map: Record<string, number>, floor = 0): Record<string, number> {
  const entries = Object.entries(map).filter(([, v]) => Number.isFinite(v))
  if (!entries.length) return {}
  const max = Math.max(...entries.map(([, v]) => Math.abs(v)))
  if (max <= 0) return {}
  const out: Record<string, number> = {}
  for (const [k, v] of entries) {
    const nv = v / max
    if (nv > floor) out[k] = Math.round(nv * 1000) / 1000
  }
  return out
}

/** 按可用性重新归一的加权平均；全不可用返回 null */
function weightedMean(items: { v: number | null | undefined; w: number }[]): number | null {
  let sw = 0
  let sv = 0
  for (const it of items) {
    if (it.v == null || !Number.isFinite(it.v)) continue
    sw += it.w
    sv += it.v * it.w
  }
  if (sw <= 0) return null
  return clamp01(sv / sw)
}

// ── 听感相似度 ──────────────────────────────────────────────────────

/** 四轴加权欧氏距离（0 = 完全相同，1 = 完全对立） */
export function moodDistance(
  a: Pick<Track, 'e' | 'v' | 'a' | 'd'>,
  b: Pick<Track, 'e' | 'v' | 'a' | 'd'>
): number {
  const de = a.e - b.e
  const dv = a.v - b.v
  const da = a.a - b.a
  const dd = a.d - b.d
  // 能量与律动更能定义听感，权重略高
  return Math.sqrt(0.34 * de * de + 0.24 * dv * dv + 0.18 * da * da + 0.24 * dd * dd)
}

/** 高斯核：dist=0 时为 1，随距离平滑衰减；spread 控制宽容度 */
export function moodSimilarity(
  track: Pick<Track, 'e' | 'v' | 'a' | 'd'>,
  taste: Pick<TasteVector, 'e' | 'v' | 'a' | 'd' | 'spread'>
): number {
  if (!hasAcoustics(track)) return 0
  const d = moodDistance(track, taste)
  const s = Math.max(0.1, Math.min(0.6, taste.spread))
  return Math.exp(-(d * d) / (2 * s * s))
}

/** 两首曲目之间的综合相似度，供电台与 MMR 使用 */
export function trackSimilarity(a: Track, b: Track): number {
  if (!hasAcoustics(a) || !hasAcoustics(b)) {
    // 缺声学特征时只按元数据判断，不假装有听感依据
    let meta = 0
    if (a.cg && b.cg && a.cg === b.cg) meta += 0.5
    if (artistKey(a.ar) === artistKey(b.ar)) meta += 0.3
    else if (a.al && b.al && a.al === b.al) meta += 0.15
    return clamp01(meta)
  }
  const mood = moodSimilarity(a, { ...b, spread: 0.26 })
  let sim = mood * 0.72
  if (a.cg && b.cg && a.cg === b.cg) sim += 0.14
  if (artistKey(a.ar) === artistKey(b.ar)) sim += 0.22
  else if (a.al && b.al && a.al === b.al) sim += 0.1
  const tagOverlap = a.tags.filter((t) => b.tags.includes(t)).length
  if (tagOverlap) sim += Math.min(0.12, tagOverlap * 0.06)
  if (a.y && b.y) sim += Math.max(0, 0.05 - Math.abs(a.y - b.y) * 0.004)
  return clamp01(sim)
}

// ── 冷启动 ──────────────────────────────────────────────────────────

export interface GenreProfile {
  genre: string
  e: number
  v: number
  a: number
  d: number
  count: number
  pop: number
  tags: string[]
  regions: Record<string, number>
  eras: Record<string, number>
}

/** 从曲库统计每个流派的代表听感坐标 */
export function buildGenreProfiles(tracks: Track[]): GenreProfile[] {
  const buckets = new Map<string, Track[]>()
  for (const t of tracks) {
    if (!hasAcoustics(t)) continue
    const key = t.cg || t.g
    if (!key) continue
    const arr = buckets.get(key)
    if (arr) arr.push(t)
    else buckets.set(key, [t])
  }

  const profiles: GenreProfile[] = []
  for (const [genre, list] of buckets) {
    if (list.length < 3) continue
    const n = list.length
    const avg = (key: 'e' | 'v' | 'a' | 'd' | 'pop') => list.reduce((s, t) => s + t[key], 0) / n
    const tagCount: Record<string, number> = {}
    const regions: Record<string, number> = {}
    const eras: Record<string, number> = {}
    for (const t of list) {
      for (const tag of t.tags) tagCount[tag] = (tagCount[tag] || 0) + 1
      regions[t.r] = (regions[t.r] || 0) + 1
      const dec = decadeOf(t.y)
      if (dec !== '0') eras[dec] = (eras[dec] || 0) + 1
    }
    profiles.push({
      genre,
      e: avg('e'),
      v: avg('v'),
      a: avg('a'),
      d: avg('d'),
      pop: avg('pop'),
      count: n,
      tags: Object.entries(tagCount).sort((x, y) => y[1] - x[1]).slice(0, 4).map(([k]) => k),
      regions,
      eras,
    })
  }
  return profiles.sort((a, b) => b.count - a.count)
}

/** 氛围预设：冷启动时让用户直接用感受来定位，而非流派名词 */
export const MOOD_PRESETS: {
  id: string
  label: string
  hint: string
  vec: { e: number; v: number; a: number; d: number }
}[] = [
  { id: 'calm', label: '安静', hint: '低刺激，适合独处', vec: { e: 0.2, v: 0.55, a: 0.7, d: 0.26 } },
  { id: 'focus', label: '专注', hint: '稳定节拍，不抢注意力', vec: { e: 0.32, v: 0.58, a: 0.45, d: 0.42 } },
  { id: 'warm', label: '温暖', hint: '明亮、舒展、有人情味', vec: { e: 0.46, v: 0.82, a: 0.72, d: 0.5 } },
  { id: 'melancholy', label: '忧郁', hint: '低明亮度，克制的伤感', vec: { e: 0.34, v: 0.2, a: 0.66, d: 0.4 } },
  { id: 'energetic', label: '亢奋', hint: '高能量，适合运动与夜晚', vec: { e: 0.88, v: 0.72, a: 0.2, d: 0.86 } },
  { id: 'dark', label: '暗黑', hint: '压迫感与张力', vec: { e: 0.74, v: 0.18, a: 0.24, d: 0.6 } },
  { id: 'dreamy', label: '梦幻', hint: '层叠混响，边界模糊', vec: { e: 0.34, v: 0.62, a: 0.35, d: 0.46 } },
  { id: 'groove', label: '律动', hint: '强节奏，跟着点头', vec: { e: 0.72, v: 0.7, a: 0.16, d: 0.94 } },
]

export function emptyTaste(): TasteVector {
  return {
    e: 0.5,
    v: 0.58,
    a: 0.42,
    d: 0.6,
    spread: 0.27,
    genres: {},
    tags: {},
    regions: {},
    languages: {},
    eras: {},
    artists: {},
    mainstream: 0.6,
    novelty: 0.55,
  }
}

/**
 * 由用户选择的流派与氛围生成初始口味向量
 * 流派贡献体积与坐标，氛围贡献方向与宽容度
 */
export function seedTaste(genres: string[], moods: string[], profiles: GenreProfile[]): TasteVector {
  const taste = emptyTaste()
  const picked = profiles.filter((p) => genres.includes(p.genre))

  if (picked.length) {
    const ws = picked.reduce((s, p) => s + Math.log10(p.count + 10), 0)
    taste.e = picked.reduce((s, p) => s + p.e * Math.log10(p.count + 10), 0) / ws
    taste.v = picked.reduce((s, p) => s + p.v * Math.log10(p.count + 10), 0) / ws
    taste.a = picked.reduce((s, p) => s + p.a * Math.log10(p.count + 10), 0) / ws
    taste.d = picked.reduce((s, p) => s + p.d * Math.log10(p.count + 10), 0) / ws
    taste.mainstream = clamp01(picked.reduce((s, p) => s + p.pop * Math.log10(p.count + 10), 0) / ws)
    for (const p of picked) taste.genres[p.genre] = 1
    for (const p of picked) {
      for (const tag of p.tags) taste.tags[tag] = clamp01((taste.tags[tag] || 0) + 0.6)
      for (const [region, n] of Object.entries(p.regions)) {
        taste.regions[region] = clamp01((taste.regions[region] || 0) + (n / p.count) * 0.7)
      }
    }
  }

  const diversity = picked.length
  taste.spread = clamp(0.2 + Math.min(0.2, diversity * 0.028), 0.16, 0.44)

  if (moods.length) {
    const presets = MOOD_PRESETS.filter((m) => moods.includes(m.id))
    if (presets.length) {
      const n = presets.length
      const blend = picked.length ? 0.5 : 1
      taste.e = taste.e * (1 - blend) + (presets.reduce((s, p) => s + p.vec.e, 0) / n) * blend
      taste.v = taste.v * (1 - blend) + (presets.reduce((s, p) => s + p.vec.v, 0) / n) * blend
      taste.a = taste.a * (1 - blend) + (presets.reduce((s, p) => s + p.vec.a, 0) / n) * blend
      taste.d = taste.d * (1 - blend) + (presets.reduce((s, p) => s + p.vec.d, 0) / n) * blend
      taste.spread = clamp(taste.spread + (n > 2 ? 0.04 : 0), 0.16, 0.46)
    }
  }

  if (!picked.length && !moods.length) taste.spread = 0.34

  return finalizeTaste(taste)
}

export function finalizeTaste(t: TasteVector): TasteVector {
  return {
    ...t,
    e: clamp01(t.e),
    v: clamp01(t.v),
    a: clamp01(t.a),
    d: clamp01(t.d),
    spread: clamp(t.spread, 0.14, 0.48),
    mainstream: clamp01(t.mainstream),
    novelty: clamp01(t.novelty),
    genres: normalizeMap(t.genres, 0.02),
    tags: normalizeMap(t.tags, 0.02),
    regions: normalizeMap(t.regions, 0.02),
    languages: normalizeMap(t.languages || {}, 0.02),
    eras: normalizeMap(t.eras, 0.02),
    artists: normalizeMap(t.artists || {}, 0.02),
  }
}

// ── 行为学习 ────────────────────────────────────────────────────────

/** 标签与地区/年代/语言/歌手的联动系数，相对行为分值的比例 */
const DERIVED_SHARE = { genre: 0.16, tag: 0.11, region: 0.08, era: 0.09, language: 0.09, artist: 0.2 }

/**
 * 用单次行为微调长期画像。
 * 分值来自 BEHAVIOUR_POINTS，学习率随累计反馈数量衰减，
 * 保证后期稳定但不过度僵化。
 */
export function applyFeedback(
  taste: TasteVector,
  track: Track,
  kind: keyof typeof BEHAVIOUR_POINTS,
  totalEvents: number,
  overridePoints?: number
): TasteVector {
  const points = overridePoints ?? BEHAVIOUR_POINTS[kind] ?? 0
  if (!points) return taste

  const next: TasteVector = {
    ...taste,
    genres: { ...taste.genres },
    tags: { ...taste.tags },
    regions: { ...taste.regions },
    languages: { ...(taste.languages || {}) },
    eras: { ...taste.eras },
    artists: { ...(taste.artists || {}) },
  }

  // 早期学得快，累计 150 次行为后趋于稳定
  const lr = clamp(0.04 + 0.1 * Math.exp(-totalEvents / 130), 0.04, 0.15)
  const strength = Math.min(1.4, Math.abs(points) / 4) * lr
  const up = points > 0

  // 负反馈不把中心「推得更远」，只做有限回避，避免一次误点导致画像翻转
  const move = (cur: number, target: number) =>
    up ? cur + (target - cur) * strength : cur + (cur - target) * strength * 0.55

  if (hasAcoustics(track)) {
    next.e = move(taste.e, track.e)
    next.v = move(taste.v, track.v)
    next.a = move(taste.a, track.a)
    next.d = move(taste.d, track.d)
  }

  const gDelta = (points / 5) * DERIVED_SHARE.genre
  const gk = track.cg || track.g
  if (gk) next.genres[gk] = clamp01((taste.genres[gk] || 0) + gDelta)
  for (const tag of track.tags) {
    next.tags[tag] = clamp01((taste.tags[tag] || 0) + (points / 5) * DERIVED_SHARE.tag)
  }
  if (track.r) next.regions[track.r] = clamp01((taste.regions[track.r] || 0) + (points / 5) * DERIVED_SHARE.region)
  const dec = decadeOf(track.y)
  if (dec !== '0') next.eras[dec] = clamp01((taste.eras[dec] || 0) + (points / 5) * DERIVED_SHARE.era)
  const ak = artistKey(track.ar)
  if (ak) next.artists[ak] = clamp01((next.artists[ak] || 0) + (points / 5) * DERIVED_SHARE.artist)

  // 主流倾向：反复喜欢冷门曲目 → 向小众漂移
  next.mainstream = clamp01(taste.mainstream + (track.pop - taste.mainstream) * strength * 0.5)

  // 宽容度自适应：负反馈收窄口味，正反馈且流派分散则放宽
  if (points < 0) next.spread = clamp(taste.spread * 0.985, 0.14, 0.48)
  else if (kind === 'like' || kind === 'replay') next.spread = clamp(taste.spread * 1.006, 0.14, 0.48)

  for (const map of [next.genres, next.tags, next.regions, next.languages, next.eras, next.artists]) {
    for (const k of Object.keys(map)) if (map[k] < 0.03) delete map[k]
  }

  return finalizeTaste(next)
}

// ── 打分 ────────────────────────────────────────────────────────────

/** 六项特征权重（缺失项会从分子分母同时剔除） */
export const FEATURE_WEIGHTS: Record<FeatureKey, number> = {
  longTerm: 0.3,
  acoustic: 0.2,
  scene: 0.15,
  recent: 0.15,
  freshness: 0.1,
  exploration: 0.1,
}

/** 文案可用的证据（由 makeCtx 从档案构建，引擎只读不写） */
export interface EvidenceSignals {
  /** 是否做过首次偏好勾选 */
  seeded: boolean
  seedGenres: Set<string>
  seedArtists: Set<string>
  /** 有真实播放的流派 / 歌手累计次数 */
  playedGenres: Record<string, number>
  playedArtists: Record<string, number>
  plays: number
  likes: number
}

export interface ScoreContext {
  /** 已播放次数 */
  playCount: Record<number, number>
  /** 已收藏 */
  liked: Set<number>
  /** 标记不喜欢 */
  disliked: Set<number>
  /** 已屏蔽的艺人：归一化后的键集（见 artistKeys） */
  blockedArtists?: Set<string>
  /** 最近播放的曲目，用于贴近即时心境 */
  recent?: Track[]
  /** 收藏曲目快照，用于「与你收藏的 X 相似」 */
  likedTracks?: Track[]
  /** 已知艺人集合（播放 / 收藏 / 最近），供探索价值判定 */
  knownArtists?: Set<string>
  /** 本次请求的批次种子，保证同一批稳定复现 */
  seed?: number
  /** 排除已听过的曲目（每日推荐场景） */
  excludePlayed?: boolean
  /** 当前场景的目标听感与名称（「为你推荐」时为空） */
  sceneTarget?: { e: number; v: number; a: number; d: number } | null
  sceneLabel?: string
  /** 近期兴趣（lib/behaviour.recentInterest） */
  recentInterest?: RecentInterest | null
  /** 是否已有可用口味中心（首次勾选或行为）；false 时声学特征视为缺失 */
  hasTaste?: boolean
  /** 证据上下文 */
  signals?: EvidenceSignals
  /** 「减少此类推荐」的软降权，0..1 */
  softDown?: { genres: Record<string, number>; artists: Record<string, number>; tags: Record<string, number> }
  /** 连续跳过计数（按曲目） */
  skipStreak?: Record<number, number>
}

const EMPTY_CTX: ScoreContext = {
  playCount: {},
  liked: new Set(),
  disliked: new Set(),
}

function isBlocked(artist: string, blocked: Set<string> | undefined): boolean {
  if (!blocked?.size) return false
  for (const k of artistKeys(artist)) if (blocked.has(k)) return true
  return false
}

export interface FeatureDatum {
  value: number
  weight: number
}

export interface ScoreResult {
  score: number
  parts: Partial<Record<FeatureKey, number>>
  weights: Partial<Record<FeatureKey, number>>
  notes: string[]
}

/**
 * 计算单曲得分与各特征贡献。
 * 硬过滤返回 null；其余曲目一定返回分数，避免「候选不足」被静默清空。
 */
export function scoreTrack(track: Track, taste: TasteVector, ctx: ScoreContext): ScoredTrack | null {
  const res = scoreFeatures(track, taste, ctx)
  if (!res) return null
  return { track, score: res.score, parts: res.parts, weights: res.weights, notes: res.notes, reason: '' }
}

export function scoreFeatures(track: Track, taste: TasteVector, ctx: ScoreContext): ScoreResult | null {
  // 没有试听地址的曲目不应进入推荐（无法播放的推荐等于无效推荐）
  if (!track.p) return null
  if (ctx.disliked.has(track.id)) return null
  if (isBlocked(track.ar, ctx.blockedArtists)) return null

  const notes: string[] = []
  const hasAxes = hasAcoustics(track)
  const gk = track.cg || track.g
  const ak = artistKey(track.ar)
  const dec = decadeOf(track.y)
  const axesKnown = hasAxes
  const tasteKnown = ctx.hasTaste !== false

  // 1. 长期兴趣：流派 / 歌手 / 年代 / 地区，缺失子项按权重重新归一
  const longTerm = weightedMean([
    { v: gk ? taste.genres[gk] ?? 0 : null, w: 0.5 },
    { v: ak ? taste.artists?.[ak] ?? 0 : null, w: 0.25 },
    { v: dec !== '0' ? taste.eras[dec] ?? 0 : null, w: 0.15 },
    { v: track.r ? taste.regions[track.r] ?? 0 : null, w: 0.1 },
  ])
  const longTermAvailable =
    tasteKnown &&
    (Object.keys(taste.genres).length > 0 || Object.keys(taste.artists || {}).length > 0 || Boolean(ctx.signals?.seeded))

  // 2. 声学相似：需要曲目四轴 + 可用口味中心
  const acoustic = tasteKnown && axesKnown ? moodSimilarity(track, taste) : null

  // 3. 当前场景
  let scene: number | null = null
  if (ctx.sceneTarget && axesKnown) {
    const s = Math.max(0.16, Math.min(0.4, taste.spread))
    const d = moodDistance(track, ctx.sceneTarget)
    scene = Math.exp(-(d * d) / (2 * s * s))
  }

  // 4. 近期兴趣：时间衰减后的听感中心 + 流派分布
  let recent: number | null = null
  const ri = ctx.recentInterest
  if (ri?.center && axesKnown) {
    const sim = moodSimilarity(track, { ...ri.center, spread: 0.24 })
    const g = gk ? ri.genres[gk] ?? 0 : 0
    recent = clamp01((sim * 0.6 + g * 0.4) * (0.45 + 0.55 * ri.strength))
  }

  // 5. 新鲜度：发行年份越近越高；年份未知视为缺失
  const nowYear = new Date().getFullYear()
  const freshness = track.y > 0 ? clamp01(1 - (nowYear - track.y) / 36) : null

  // 6. 探索价值：陌生艺人 + 未涉足流派 + 未播放
  const knownArtist =
    (ctx.knownArtists?.has(track.ar) ?? false) || (ctx.knownArtists?.has(ak) ?? false)
  const genreWeight = gk ? taste.genres[gk] ?? 0 : 0
  const played = ctx.playCount[track.id] || 0
  const exploration = clamp01(
    (knownArtist ? 0 : 0.55) + (1 - clamp01(genreWeight)) * 0.3 + (played > 0 ? 0 : 0.15)
  )

  const values: Partial<Record<FeatureKey, number>> = {}
  const weights: Partial<Record<FeatureKey, number>> = {}
  const put = (key: FeatureKey, v: number | null) => {
    if (v == null || !Number.isFinite(v)) return
    values[key] = clamp01(v)
    weights[key] = FEATURE_WEIGHTS[key]
  }
  if (longTermAvailable) put('longTerm', longTerm)
  put('acoustic', acoustic)
  put('scene', scene)
  put('recent', recent)
  put('freshness', freshness)
  put('exploration', exploration)

  // 六项全缺 → 回退到多样化推荐：给每首歌相同的基准分，由重排负责差异
  const totalW = Object.values(weights).reduce((s, w) => s + (w || 0), 0)
  let score =
    totalW > 0
      ? Object.entries(values).reduce((s, [k, v]) => s + (v || 0) * (weights[k as FeatureKey] || 0), 0) / totalW
      : 0.5

  // ── 硬性降权（不改变特征，只作用于最终分） ──
  if (played > 0 && !ctx.liked.has(track.id)) {
    const penalty = Math.max(0.32, 1 / (1 + played * (0.18 + 0.22 * taste.novelty)))
    score *= penalty
    notes.push(`已播放 ${played} 次`)
  }
  if (ctx.liked.has(track.id)) score = Math.min(1, score + 0.03)

  if (ctx.recent?.some((r) => r.id === track.id)) {
    score *= 0.45
    notes.push('刚刚播放过')
  }

  const streak = ctx.skipStreak?.[track.id] || 0
  if (streak > 0) {
    score *= Math.pow(0.55, Math.min(3, streak))
    notes.push(`连续跳过 ${streak} 次`)
  }

  const sd = ctx.softDown
  if (sd) {
    const gDown = gk ? sd.genres[gk] || 0 : 0
    const aDown = sd.artists[ak] || 0
    const tDown = track.tags.reduce((m, tag) => Math.max(m, sd.tags[tag] || 0), 0)
    const down = Math.max(gDown, aDown, tDown)
    if (down > 0) {
      score *= 1 - 0.4 * clamp01(down)
      notes.push(down === aDown && aDown > 0 ? '已减少该歌手的推荐' : '已减少此类推荐')
    }
  }

  // 批次扰动：幅度小于分数带宽，只改变同档先后，不让低分曲目跃迁
  if (ctx.seed !== undefined) {
    const rand = mulberry32(ctx.seed ^ hashSeed(String(track.id)))()
    score = Math.max(0.001, score + (rand - 0.5) * 0.05)
  }

  return { score, parts: values, weights, notes }
}

/** 为推荐结果生成一句可读的兜底理由（具体文案见 lib/reason.ts） */
export function explain(item: ScoredTrack): string {
  const top = topFeature(item)
  const track = item.track
  switch (top) {
    case 'longTerm':
      return track.cg ? `贴合你的${track.cg}偏好` : '贴合你已有的收听偏好'
    case 'acoustic':
      return '听感与你的口味中心接近'
    case 'scene':
      return '符合当前场景的听感'
    case 'recent':
      return '与你最近在听的作品接近'
    case 'freshness':
      return '较新的发行'
    case 'exploration':
      return '你还没听过的方向'
    default:
      return '多样化推荐'
  }
}

/** 贡献最大的特征：score 权重 × 特征值 */
export function topFeature(item: ScoredTrack): FeatureKey | null {
  let best: FeatureKey | null = null
  let bestV = -1
  for (const [k, v] of Object.entries(item.parts) as [FeatureKey, number][]) {
    const w = item.weights?.[k] ?? FEATURE_WEIGHTS[k]
    const contrib = (v || 0) * w
    if (contrib > bestV) {
      bestV = contrib
      best = k
    }
  }
  return best
}

// ── 召回 ────────────────────────────────────────────────────────────

export interface RecallOptions {
  limit: number
  /** 批次种子，保证召回抽样可复现 */
  seed?: number
}

function pickTop<T>(items: T[], n: number, score: (x: T) => number): T[] {
  if (items.length <= n) return items
  return [...items]
    .map((x) => ({ x, s: score(x) }))
    .sort((a, b) => b.s - a.s)
    .slice(0, n)
    .map((y) => y.x)
}

/**
 * 六路召回：长期偏好 / 声学近邻 / 场景 / 近期兴趣 / 新鲜歌曲 / 探索候选。
 * 每一路都有明确的可核对条件；候选池过小时直接退化为全量候选（仍经硬过滤），
 * 保证「候选不足」时不会把列表清空。
 */
export function recall(
  tracks: Track[],
  taste: TasteVector,
  ctx: ScoreContext,
  opts: RecallOptions
): { pool: Track[]; source: Map<number, RecallSource> } {
  const source = new Map<number, RecallSource>()
  const cap = Math.max(60, opts.limit * 10)
  if (tracks.length <= cap * 2) {
    for (const t of tracks) source.set(t.id, 'fallback')
    return { pool: tracks, source }
  }

  const perSource = Math.max(48, Math.ceil(cap / 6))
  const add = (list: Track[], tag: RecallSource) => {
    for (const t of list) if (!source.has(t.id)) source.set(t.id, tag)
  }

  // 1) 长期偏好：画像权重最高的三个流派
  const topGenres = Object.entries(taste.genres)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([g]) => g)
  if (topGenres.length) {
    const set = new Set(topGenres)
    add(
      pickTop(
        tracks.filter((t) => set.has(t.cg || t.g)),
        perSource * 2,
        (t) => (taste.genres[t.cg] || 0) * 0.7 + t.pop * 0.3
      ),
      'longTerm'
    )
  }

  // 2) 声学近邻：口味中心的最近邻
  if (ctx.hasTaste !== false) {
    add(
      pickTop(
        tracks.filter(hasAcoustics),
        perSource * 2,
        (t) => moodSimilarity(t, taste)
      ),
      'acoustic'
    )
  }

  // 3) 场景：目标听感最近邻
  if (ctx.sceneTarget) {
    const target = ctx.sceneTarget
    add(
      pickTop(
        tracks.filter(hasAcoustics),
        perSource * 2,
        (t) => -moodDistance(t, target)
      ),
      'scene'
    )
  }

  // 4) 近期兴趣：与近期中心的近邻
  const ri = ctx.recentInterest
  if (ri?.center) {
    add(
      pickTop(
        tracks.filter(hasAcoustics),
        perSource * 2,
        (t) => moodSimilarity(t, { ...ri.center!, spread: 0.26 }) + (ri.genres[t.cg] || 0) * 0.3
      ),
      'recent'
    )
  }

  // 5) 新鲜歌曲：近三年发行
  const nowYear = new Date().getFullYear()
  add(
    pickTop(
      tracks.filter((t) => t.y >= nowYear - 2),
      perSource,
      (t) => t.y * 0.6 + t.pop * 0.4
    ),
    'fresh'
  )

  // 6) 探索候选：陌生艺人 + 未涉足流派（按种子稳定抽样）
  const known = ctx.knownArtists || new Set<string>()
  const explorePool = tracks.filter(
    (t) =>
      !known.has(t.ar) &&
      !known.has(artistKey(t.ar)) &&
      (taste.genres[t.cg || t.g] || 0) < 0.25 &&
      !(ctx.playCount[t.id] > 0)
  )
  const rand = mulberry32((opts.seed ?? 7) ^ 0x9e3779b9)
  const shuffled = explorePool
    .map((t) => ({ t, r: rand() }))
    .sort((a, b) => a.r - b.r)
    .slice(0, perSource)
    .map((x) => x.t)
  add(shuffled, 'explore')

  // 硬过滤：明确不喜欢 / 屏蔽歌手 —— 召回阶段就剔除，避免占用配额
  const byId = new Map<number, Track>()
  for (const t of tracks) byId.set(t.id, t)
  const pool: Track[] = []
  for (const id of source.keys()) {
    const t = byId.get(id)
    if (!t) continue
    if (ctx.disliked.has(id)) continue
    if (isBlocked(t.ar, ctx.blockedArtists)) continue
    pool.push(t)
  }
  return { pool, source }
}

// ── MMR 重排 ────────────────────────────────────────────────────────

export interface DiversifyOptions {
  lambda?: number
  maxPerArtist?: number
  maxPerAlbum?: number
  /** 同一首歌的不同版本是否合并（默认合并） */
  collapseVersions?: boolean
  /** 是否禁止同一艺人连续出现（默认禁止） */
  avoidSameArtistTwice?: boolean
  /** 各流派的期望占比 */
  genreQuota?: (g: string) => number
}

/**
 * Maximal Marginal Relevance 重排：
 * 每轮挑选「自身得分高、且与已选曲目差异大」的曲目，同时对同一艺人 /
 * 专辑 / 歌曲版本设上限。候选不足时按四档逐级放宽，屏蔽名单不参与放宽。
 */
export function diversify(pool: ScoredTrack[], limit: number, opts: DiversifyOptions = {}): ScoredTrack[] {
  const lambda = opts.lambda ?? 0.42
  const collapse = opts.collapseVersions !== false

  // 版本收敛：同一首歌只保留分数最高的一版
  let candidates = [...pool].sort((a, b) => b.score - a.score)
  if (collapse) {
    const seenSong = new Set<string>()
    const seenVersion = new Set<string>()
    const out: ScoredTrack[] = []
    for (const c of candidates) {
      const vk = trackKey(c.track)
      const sk = songKey(c.track)
      if (seenVersion.has(vk) || seenSong.has(sk)) continue
      seenVersion.add(vk)
      seenSong.add(sk)
      out.push(c)
    }
    candidates = out
  }

  // 流派预筛：避免高分流派在 MMR 之前占满候选
  const genreSet = new Set<string>()
  for (const c of pool) genreSet.add(c.track.cg || '')
  const genreCap = Math.max(8, Math.ceil(limit * 0.6))
  const applyCap = genreSet.size > 3
  const ceiling = Math.max(limit * 6, 120)
  const budget = new Map<string, number>()
  const trimmed: ScoredTrack[] = []
  for (const c of candidates) {
    if (applyCap) {
      const g = c.track.cg || ''
      const used = budget.get(g) || 0
      if (used >= genreCap) continue
      budget.set(g, used + 1)
    }
    trimmed.push(c)
    if (trimmed.length >= ceiling) break
  }

  const stages: { maxPerArtist: number; maxPerAlbum: number; avoidSame: boolean }[] = [
    {
      maxPerArtist: opts.maxPerArtist ?? 2,
      maxPerAlbum: opts.maxPerAlbum ?? 1,
      avoidSame: opts.avoidSameArtistTwice !== false,
    },
    { maxPerArtist: 3, maxPerAlbum: 1, avoidSame: false },
    { maxPerArtist: 4, maxPerAlbum: 2, avoidSame: false },
    { maxPerArtist: Number.POSITIVE_INFINITY, maxPerAlbum: Number.POSITIVE_INFINITY, avoidSame: false },
  ]

  let picked: ScoredTrack[] = []
  for (const stage of stages) {
    picked = selectMMR(trimmed, limit, { lambda, ...stage, genreQuota: opts.genreQuota })
    if (picked.length >= limit || picked.length >= trimmed.length) break
  }
  return picked
}

function selectMMR(
  candidatesIn: ScoredTrack[],
  limit: number,
  opts: { lambda: number; maxPerArtist: number; maxPerAlbum: number; avoidSame: boolean; genreQuota?: (g: string) => number }
): ScoredTrack[] {
  const candidates = [...candidatesIn]
  const picked: ScoredTrack[] = []
  const artistCount = new Map<string, number>()
  const albumCount = new Map<string, number>()
  const genreCount = new Map<string, number>()
  let lastArtist = ''

  while (picked.length < limit && candidates.length) {
    let bestIdx = -1
    let bestVal = -Infinity

    for (let i = 0; i < candidates.length; i++) {
      const c = candidates[i]
      const ac = artistCount.get(c.track.ar) || 0
      if (ac >= opts.maxPerArtist) continue
      if (opts.avoidSame && picked.length > 0 && c.track.ar === lastArtist) continue
      if (c.track.al && (albumCount.get(c.track.al) || 0) >= opts.maxPerAlbum) continue

      let maxSim = 0
      for (const p of picked) {
        const sim = trackSimilarity(c.track, p.track)
        if (sim > maxSim) maxSim = sim
      }

      const gk = c.track.cg || ''
      const gc = genreCount.get(gk) || 0
      const share = picked.length > 0 ? gc / picked.length : 0
      const expected = opts.genreQuota ? opts.genreQuota(gk) : 0.18
      const overshoot = share - expected
      const genrePenalty = overshoot > 0 ? Math.pow(0.55, overshoot * 5.5) : 1

      const val = (c.score - opts.lambda * maxSim) * genrePenalty
      if (val > bestVal) {
        bestVal = val
        bestIdx = i
      }
    }

    if (bestIdx < 0) break
    const chosen = candidates.splice(bestIdx, 1)[0]
    picked.push(chosen)
    artistCount.set(chosen.track.ar, (artistCount.get(chosen.track.ar) || 0) + 1)
    if (chosen.track.al) albumCount.set(chosen.track.al, (albumCount.get(chosen.track.al) || 0) + 1)
    const gk = chosen.track.cg || ''
    genreCount.set(gk, (genreCount.get(gk) || 0) + 1)
    lastArtist = chosen.track.ar
  }

  return picked
}

// ── 探索比例 ────────────────────────────────────────────────────────

export type ExploreMode = 'familiar' | 'balanced' | 'explore' | 'random'

/** 前三种模式的目标探索占比 */
export const EXPLORE_RATIO: Record<Exclude<ExploreMode, 'random'>, number> = {
  familiar: 0.1,
  balanced: 0.3,
  explore: 0.6,
}

/**
 * 一条结果是否属于「探索」。
 * 判定不能只看「陌生艺人」：喜欢摇滚的人遇到一位没听过的摇滚艺人，
 * 仍然是在熟悉的方向里换人。这里要求「流派陌生」或「陌生艺人 + 非核心流派」同时成立。
 */
export function isExploration(track: Track, taste: TasteVector, ctx: ScoreContext): boolean {
  const known = (ctx.knownArtists?.has(track.ar) ?? false) || (ctx.knownArtists?.has(artistKey(track.ar)) ?? false)
  const weight = taste.genres[track.cg || track.g] || 0
  if (weight < 0.2) return true
  return !known && weight < 0.6
}

/**
 * 按目标比例补足 / 削减探索项。
 * 只调整列表位置，不改变已选曲目的先后顺序；配比按列表长度取整。
 * 保留项不足时保持现状，不重复填充同一首。
 */
export function applyExploreQuota(
  picked: ScoredTrack[],
  reserve: ScoredTrack[],
  limit: number,
  ratio: number,
  isExplore: (t: Track) => boolean
): ScoredTrack[] {
  if (!picked.length) return picked
  const target = Math.min(limit, Math.max(0, Math.round(limit * ratio)))
  const list = [...picked]
  let count = list.filter((p) => isExplore(p.track)).length
  if (count === target) return list

  if (count < target) {
    const used = new Set(list.map((p) => p.track.id))
    const extras = reserve.filter((p) => !used.has(p.track.id) && isExplore(p.track))
    let i = 0
    for (let idx = list.length - 1; idx >= 0 && count < target && i < extras.length; idx--) {
      if (isExplore(list[idx].track)) continue
      list[idx] = extras[i++]
      count++
    }
  } else {
    const used = new Set(list.map((p) => p.track.id))
    const extras = reserve.filter((p) => !used.has(p.track.id) && !isExplore(p.track))
    let i = 0
    for (let idx = list.length - 1; idx >= 0 && count > target && i < extras.length; idx--) {
      if (!isExplore(list[idx].track)) continue
      list[idx] = extras[i++]
      count--
    }
  }
  return list
}

/** 用户手动锁定的三项推荐参数 */
export type RecoPrefs = Pick<TasteVector, 'novelty' | 'mainstream' | 'spread'>

export function prefsOf(taste: TasteVector): RecoPrefs {
  return { novelty: taste.novelty, mainstream: taste.mainstream, spread: taste.spread }
}

export interface RecommendOptions {
  limit: number
  ctx: ScoreContext
  /** 0..1，越高越倾向高分精确匹配，越低越探索 */
  sharpness?: number
  /** 目标探索占比；random 表示不设比例，直接打乱（仍经硬过滤） */
  explore?: ExploreMode
  mode?: 'standard' | 'random'
}

/** 从已有行为信息里推断「听过的艺人」，用于探索价值打分 */
export function knownArtistsOf(ctx: ScoreContext): Set<string> {
  const known = new Set<string>()
  for (const t of ctx.recent || []) known.add(t.ar)
  for (const t of ctx.likedTracks || []) known.add(t.ar)
  if (ctx.signals) for (const a of Object.keys(ctx.signals.playedArtists)) known.add(a)
  return known
}

/** 主推荐入口：六路召回 → 特征加权 → 截断 → MMR 重排 */
export function recommend(tracks: Track[], taste: TasteVector, opts: RecommendOptions): ScoredTrack[] {
  const { limit } = opts
  if (!tracks.length || limit <= 0) return []
  const ctx: ScoreContext = opts.ctx.knownArtists
    ? opts.ctx
    : { ...opts.ctx, knownArtists: knownArtistsOf(opts.ctx) }

  // 随机模式扩大候选池：直接对全量候选打分（仍然先做硬过滤），
  // 不再受六路召回的配额限制。
  const randomMode = opts.explore === 'random'
  const recalled = randomMode
    ? { pool: tracks, source: new Map<number, RecallSource>() }
    : recall(tracks, taste, ctx, { limit, seed: ctx.seed })
  const { pool, source } = recalled
  const scored: ScoredTrack[] = []
  for (const track of pool) {
    if (ctx.excludePlayed && (ctx.playCount[track.id] || 0) > 0) continue
    const s = scoreTrack(track, taste, ctx)
    if (!s) continue
    s.recall = randomMode ? 'explore' : source.get(track.id) || 'fallback'
    scored.push(s)
  }
  if (!scored.length) return []

  // 随机模式：全量候选打分后打乱，只保留硬过滤与版本 / 艺人上限
  if (randomMode) {
    const rand = mulberry32((ctx.seed ?? 11) ^ hashSeed('random'))
    const shuffled = scored
      .map((s) => ({ s, r: rand() }))
      .sort((a, b) => a.r - b.r)
      .map((x) => x.s)
    const out: ScoredTrack[] = []
    const artistCount = new Map<string, number>()
    const songSeen = new Set<string>()
    for (const s of shuffled) {
      const sk = songKey(s.track)
      if (songSeen.has(sk)) continue
      if ((artistCount.get(s.track.ar) || 0) >= 2) continue
      songSeen.add(sk)
      artistCount.set(s.track.ar, (artistCount.get(s.track.ar) || 0) + 1)
      out.push(s)
      if (out.length >= limit) break
    }
    return out
  }

  // 求新程度越高，MMR 对「与已选曲目相似」的压制越强
  const lambda = (0.5 - (opts.sharpness ?? 0.55) * 0.35) * (0.85 + 0.3 * taste.novelty)

  // 流派期望占比：熟悉优先时跟随画像权重，求新时向均匀分布靠拢
  const totalW = Object.values(taste.genres).reduce((s, v) => s + v, 0)
  const genreCount = new Set(pool.map((t) => t.cg || '')).size || 1
  const flatten = 0.6 * taste.novelty
  const genreQuota =
    totalW > 0
      ? (g: string) =>
          Math.max(0.05, ((taste.genres[g] || 0) / totalW) * (1 - flatten) + (1 / genreCount) * flatten)
      : () => 0.18

  const mode = opts.explore
  const isEx = (s: ScoredTrack) => isExploration(s.track, taste, ctx)

  // 探索配比：候选池按目标比例各留 3 倍余量，再交给 MMR，
  // 避免「先按总分选满再用尾部替换」导致目标占比无法达成。
  if (mode === 'familiar' || mode === 'balanced' || mode === 'explore') {
    const ratio = EXPLORE_RATIO[mode]
    const target = Math.min(limit, Math.max(0, Math.round(limit * ratio)))
    const explorePool = scored.filter(isEx).sort((a, b) => b.score - a.score)
    const familiarPool = scored.filter((s) => !isEx(s)).sort((a, b) => b.score - a.score)
    const cand = [
      ...explorePool.slice(0, Math.max(target * 3, target + limit)),
      ...familiarPool.slice(0, Math.max((limit - target) * 3, limit - target + limit)),
    ]
    const picked = diversify(cand, limit, { lambda, genreQuota })
    const used = new Set(picked.map((p) => p.track.id))
    const reserve = [...explorePool, ...familiarPool]
      .filter((s) => !used.has(s.track.id))
      .sort((a, b) => b.score - a.score)
    return applyExploreQuota(picked, reserve, limit, ratio, (t) => isExploration(t, taste, ctx))
  }

  return diversify(scored, limit, { lambda, genreQuota })
}

/**
 * 歌单口味向量：聚合歌单内全部曲目的听感坐标与流派 / 标签 / 地区 / 年代分布，
 * 作为「根据歌单推荐」的偏好中心。
 */
export function playlistTaste(tracks: Track[]): TasteVector {
  const taste = emptyTaste()
  if (!tracks.length) return finalizeTaste(taste)

  let e = 0, v = 0, a = 0, d = 0, pop = 0
  const genres: Record<string, number> = {}
  const tags: Record<string, number> = {}
  const regions: Record<string, number> = {}
  const eras: Record<string, number> = {}
  const artists: Record<string, number> = {}
  const languages: Record<string, number> = {}

  for (const t of tracks) {
    e += t.e
    v += t.v
    a += t.a
    d += t.d
    pop += t.pop
    const gk = t.cg || t.g
    if (gk) genres[gk] = (genres[gk] || 0) + 1
    for (const tag of t.tags) tags[tag] = (tags[tag] || 0) + 1
    if (t.r) regions[t.r] = (regions[t.r] || 0) + 1
    const dec = decadeOf(t.y)
    if (dec !== '0') eras[dec] = (eras[dec] || 0) + 1
    const ak = artistKey(t.ar)
    if (ak) artists[ak] = (artists[ak] || 0) + 1
  }

  const n = tracks.length
  taste.e = e / n
  taste.v = v / n
  taste.a = a / n
  taste.d = d / n
  taste.mainstream = clamp01(pop / n)

  for (const [k, c] of Object.entries(genres)) taste.genres[k] = clamp01((c / n) * 1.6)
  for (const [k, c] of Object.entries(tags)) taste.tags[k] = clamp01((c / n) * 1.2)
  for (const [k, c] of Object.entries(regions)) taste.regions[k] = clamp01(c / n)
  for (const [k, c] of Object.entries(eras)) taste.eras[k] = clamp01((c / n) * 1.3)
  for (const [k, c] of Object.entries(artists)) taste.artists[k] = clamp01((c / n) * 1.4)

  let varSum = 0
  for (const t of tracks) {
    varSum +=
      (t.e - taste.e) ** 2 + (t.v - taste.v) ** 2 + (t.a - taste.a) ** 2 + (t.d - taste.d) ** 2
  }
  const sd = Math.sqrt(varSum / (n * 4))
  taste.spread = clamp(0.2 + sd * 0.55, 0.18, 0.44)
  taste.novelty = 0.5

  return finalizeTaste(taste)
}

/**
 * 歌单电台：以整个歌单为偏好中心推荐新曲目，
 * 排除歌单内已有曲目与「不喜欢」，结果可直接连播。
 */
export function playlistRadio(
  seeds: Track[],
  pool: Track[],
  limit: number,
  ctx: ScoreContext,
  prefs?: RecoPrefs
): ScoredTrack[] {
  if (!seeds.length) return []
  const taste = prefs ? { ...playlistTaste(seeds), ...prefs } : playlistTaste(seeds)
  const existing = new Set(seeds.map((t) => t.id))
  const candidates = pool.filter((t) => !existing.has(t.id))
  return recommend(candidates, taste, { limit, ctx, sharpness: 0.62 })
}

/** 以曲目为种子的电台流：连续推荐听感相邻的作品 */
export function radioFrom(
  seedTrack: Track,
  tracks: Track[],
  limit: number,
  ctx: ScoreContext,
  taste?: TasteVector
): ScoredTrack[] {
  const c: ScoreContext = ctx.knownArtists ? ctx : { ...ctx, knownArtists: knownArtistsOf(ctx) }
  const pool: ScoredTrack[] = []
  for (const t of tracks) {
    if (t.id === seedTrack.id) continue
    const res = scoreFeatures(t, taste ?? emptyTaste(), c)
    if (!res) continue
    const sim = trackSimilarity(seedTrack, t)
    if (sim < 0.38) continue
    // 自动续播同样遵守用户锁定的求新程度 / 主流倾向 / 宽容度
    pool.push({
      track: t,
      score: taste ? sim * 0.6 + res.score * 0.4 : sim,
      parts: res.parts,
      weights: res.weights,
      notes: res.notes,
      reason: '',
    })
  }

  const head: ScoredTrack = {
    track: seedTrack,
    score: 1,
    parts: {},
    weights: {},
    notes: [],
    reason: '电台起点',
  }

  const picked = diversify(pool, limit - 1, { lambda: 0.5, maxPerArtist: 1 })
  for (const p of picked) {
    p.reason =
      artistKey(p.track.ar) === artistKey(seedTrack.ar)
        ? `同属 ${artistKey(seedTrack.ar)}`
        : p.track.cg === seedTrack.cg
          ? `同为 ${p.track.cg}`
          : '听感相邻'
  }
  return [head, ...picked]
}

/** 曲库全局分布，用于画像页的对比基线 */
export function libraryAverages(tracks: Track[]) {
  const list = tracks.filter(hasAcoustics)
  const n = Math.max(1, list.length)
  return {
    e: list.reduce((s, t) => s + t.e, 0) / n,
    v: list.reduce((s, t) => s + t.v, 0) / n,
    a: list.reduce((s, t) => s + t.a, 0) / n,
    d: list.reduce((s, t) => s + t.d, 0) / n,
  }
}
