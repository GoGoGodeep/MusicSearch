/**
 * 混合推荐引擎
 * ---------------------------------------------------------------
 * 打分模型由五个正交信号加权而成：
 *
 *   1. 听感邻近度  mood   —— 高斯核，衡量曲目四轴坐标与口味中心的接近程度
 *   2. 流派亲和度  genre  —— 显式偏好 + 由播放行为隐式累计
 *   3. 语义标签    tag    —— 捕捉流派名之外的语义（如 lofi / orchestral）
 *   4. 年代与地区  era    —— 避免推荐与口味时代严重错位的曲目
 *   5. 主流匹配    pop    —— 用户偏爱热门还是小众
 *
 * 另外叠加「新颖度奖励」与「已听惩罚」，最后经 MMR 重排保证列表内
 * 艺人与流派不重复，避免单一歌手刷屏。
 */

import type {
  Track,
  TasteVector,
  FeedbackKind,
  ScoredTrack,
  MusicPersona,
} from './types'

// ── 工具 ────────────────────────────────────────────────────────────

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
  const max = Math.max(...entries.map(([k, v]) => Math.abs(v)))
  if (max <= 0) return {}
  const out: Record<string, number> = {}
  for (const [k, v] of entries) {
    const nv = v / max
    if (nv > floor) out[k] = Math.round(nv * 1000) / 1000
  }
  return out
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
  const d = moodDistance(track, taste)
  const s = Math.max(0.08, taste.spread)
  return Math.exp(-(d * d) / (2 * s * s))
}

/** 两首曲目之间的综合相似度，供电台与 MMR 使用 */
export function trackSimilarity(a: Track, b: Track): number {
  const mood = moodSimilarity(a, { ...b, spread: 0.26 })
  let sim = mood * 0.72
  if (a.cg && b.cg && a.cg === b.cg) sim += 0.14
  if (a.ar && b.ar && a.ar === b.ar) sim += 0.22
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
    const avg = (key: 'e' | 'v' | 'a' | 'd' | 'pop') =>
      list.reduce((s, t) => s + t[key], 0) / n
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
    eras: {},
    mainstream: 0.6,
    novelty: 0.55,
  }
}

/**
 * 由用户选择的流派与氛围生成初始口味向量
 * 流派贡献体积与坐标，氛围贡献方向与宽容度
 */
export function seedTaste(
  genres: string[],
  moods: string[],
  profiles: GenreProfile[]
): TasteVector {
  const taste = emptyTaste()
  const picked = profiles.filter((p) => genres.includes(p.genre))

  if (picked.length) {
    let wsum = 0
    let e = 0, v = 0, a = 0, d = 0, pop = 0
    for (const p of picked) {
      const w = Math.log10(p.count + 10)
      wsum += w
      e += p.e * w
      v += p.v * w
      a += p.a * w
      d += p.d * w
      pop += p.pop * w
    }
    taste.e = e / wsum
    taste.v = v / wsum
    taste.a = a / wsum
    taste.d = d / wsum
    taste.mainstream = clamp01(pop / wsum)

    for (const p of picked) taste.genres[p.genre] = 1
    for (const p of picked) {
      for (const tag of p.tags) taste.tags[tag] = clamp01((taste.tags[tag] || 0) + 0.6)
      for (const [region, n] of Object.entries(p.regions)) {
        taste.regions[region] = clamp01((taste.regions[region] || 0) + (n / p.count) * 0.7)
      }
    }
  }

  // 选中的流派越多，说明口味跨度越大
  const diversity = picked.length
  taste.spread = clamp(0.2 + Math.min(0.2, diversity * 0.028), 0.16, 0.44)

  if (moods.length) {
    const presets = MOOD_PRESETS.filter((m) => moods.includes(m.id))
    if (presets.length) {
      let e = 0, v = 0, a = 0, d = 0
      for (const p of presets) {
        e += p.vec.e
        v += p.vec.v
        a += p.vec.a
        d += p.vec.d
      }
      const n = presets.length
      const blend = picked.length ? 0.5 : 1
      taste.e = taste.e * (1 - blend) + (e / n) * blend
      taste.v = taste.v * (1 - blend) + (v / n) * blend
      taste.a = taste.a * (1 - blend) + (a / n) * blend
      taste.d = taste.d * (1 - blend) + (d / n) * blend
      taste.spread = clamp(taste.spread + (n > 2 ? 0.04 : 0), 0.16, 0.46)
    }
  }

  if (!picked.length && !moods.length) {
    taste.spread = 0.34
  }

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
    eras: normalizeMap(t.eras, 0.02),
  }
}

// ── 行为学习 ────────────────────────────────────────────────────────

const FEEDBACK_WEIGHT: Record<FeedbackKind, number> = {
  complete: 1.0,
  replay: 1.7,
  like: 2.6,
  unlike: -1.7,
  skip: -1.1,
  dislike: -3.2,
  open: 0.18,
}

/**
 * 用单次行为微调口味向量。
 * 正反馈把口味中心拉向曲目坐标，负反馈把中心推开，
 * 学习率随累计反馈数量衰减，保证后期稳定但不过度僵化。
 */
export function applyFeedback(
  taste: TasteVector,
  track: Track,
  kind: FeedbackKind,
  totalEvents: number
): TasteVector {
  const w = FEEDBACK_WEIGHT[kind] ?? 0
  if (!w) return taste

  const next: TasteVector = {
    ...taste,
    genres: { ...taste.genres },
    tags: { ...taste.tags },
    regions: { ...taste.regions },
    eras: { ...taste.eras },
  }

  // 早期学得快，累计 150 次行为后趋于稳定
  const lr = clamp(0.04 + 0.1 * Math.exp(-totalEvents / 130), 0.04, 0.15)
  const strength = Math.min(1.4, Math.abs(w)) * lr

  const move = (cur: number, target: number) =>
    w > 0 ? cur + (target - cur) * strength : cur + (cur - target) * strength * 0.55

  next.e = move(taste.e, track.e)
  next.v = move(taste.v, track.v)
  next.a = move(taste.a, track.a)
  next.d = move(taste.d, track.d)

  // 流派与标签累计
  const gDelta = w * 0.16
  const gk = track.cg || track.g
  if (gk) next.genres[gk] = clamp01((taste.genres[gk] || 0) + gDelta)
  for (const tag of track.tags) {
    next.tags[tag] = clamp01((taste.tags[tag] || 0) + gDelta * 0.7)
  }
  if (track.r) next.regions[track.r] = clamp01((taste.regions[track.r] || 0) + gDelta * 0.5)
  const dec = decadeOf(track.y)
  if (dec !== '0') next.eras[dec] = clamp01((taste.eras[dec] || 0) + gDelta * 0.6)

  // 主流倾向：反复喜欢冷门曲目 → 向小众漂移
  next.mainstream = clamp01(taste.mainstream + (track.pop - taste.mainstream) * strength * 0.5)

  // 宽容度自适应：连续跳过收窄口味，正向反馈且流派分散则放宽
  if (kind === 'skip' || kind === 'dislike') {
    next.spread = clamp(taste.spread * 0.985, 0.14, 0.48)
  } else if (kind === 'like' || kind === 'replay') {
    next.spread = clamp(taste.spread * 1.006, 0.14, 0.48)
  }

  // 清掉衰减到几乎为零的键，避免向量无限膨胀
  for (const map of [next.genres, next.tags, next.regions, next.eras]) {
    for (const k of Object.keys(map)) if (map[k] < 0.03) delete map[k]
  }

  return finalizeTaste(next)
}

// ── 打分 ────────────────────────────────────────────────────────────

export interface ScoreContext {
  /** 已播放次数 */
  playCount: Record<number, number>
  /** 已收藏 */
  liked: Set<number>
  /** 标记不喜欢 */
  disliked: Set<number>
  /** 最近播放的曲目，用于贴近即时心境 */
  recent?: Track[]
  /** 收藏曲目快照，用于「同艺人」类理由 */
  likedTracks?: Track[]
  /** 本次请求的日期种子，保证同一天推荐稳定 */
  seed?: number
  /** 排除已听过的曲目（每日推荐场景） */
  excludePlayed?: boolean
}

const EMPTY_CTX: ScoreContext = {
  playCount: {},
  liked: new Set(),
  disliked: new Set(),
}

/** 计算单曲得分与解释 */
export function scoreTrack(
  track: Track,
  taste: TasteVector,
  ctx: ScoreContext
): ScoredTrack | null {
  if (ctx.disliked.has(track.id)) return null

  const mood = moodSimilarity(track, taste)
  const gk = track.cg || track.g
  const genre = gk ? clamp01(taste.genres[gk] || 0) : 0

  let tag = 0
  if (track.tags.length) {
    let hit = 0
    for (const t of track.tags) hit += taste.tags[t] || 0
    tag = clamp01(hit / track.tags.length * 1.4)
  }

  const dec = decadeOf(track.y)
  const eraPref = dec !== '0' ? clamp01(taste.eras[dec] || 0) : 0
  const era = track.y ? 0.35 + eraPref * 0.65 : 0.4

  const pop = 1 - Math.abs(taste.mainstream - track.pop)

  // 新颖度：未听过的艺人、未涉足的流派获得探索奖励
  const played = ctx.playCount[track.id] || 0
  const novelty = taste.novelty * (played === 0 ? 1 : 0.35) * (genre < 0.2 ? 0.8 : 0.35)

  // 显式亲和：收藏过的艺人、专辑
  let affinity = 0
  if (ctx.liked.size) {
    for (const t of ctx.recent || []) {
      if (ctx.liked.has(t.id) && t.ar === track.ar) affinity = Math.max(affinity, 0.8)
    }
  }

  let score =
    0.36 * mood +
    0.24 * genre +
    0.11 * tag +
    0.08 * era +
    0.07 * pop +
    0.1 * novelty +
    0.04 * affinity

  // 已听惩罚：听过越多，重复推荐的价值越低（收藏除外）
  if (played > 0 && !ctx.liked.has(track.id)) {
    score *= Math.max(0.3, 1 - played * 0.28)
  }
  if (ctx.liked.has(track.id)) score += 0.06

  // 排除近 12 首刚听过的，避免列表自我重复
  if (ctx.recent?.some((r) => r.id === track.id)) score *= 0.35

  if (score < 0.02) return null

  return {
    track,
    score,
    parts: { mood, genre, tag, era, pop, novelty, affinity },
    reason: '',
  }
}

/** 为推荐结果生成一句可读的理由，同一曲目的理由保持稳定 */
export function explain(
  item: ScoredTrack,
  taste: TasteVector,
  ctx: ScoreContext,
  genreLabel?: (g: string) => string
): string {
  const { track, parts } = item
  const label = track.cg || (track.g && genreLabel ? genreLabel(track.g) : track.g)
  const seed = hashSeed(String(track.id))
  const pick = (arr: string[]) => arr[seed % arr.length]

  // 1. 同艺人的收藏是最强解释
  const likedSame = ctx.likedTracks?.find((t) => t.id !== track.id && t.ar === track.ar)
  if (likedSame) return `你也收藏过 ${track.ar}`

  // 2. 与刚刚播放的曲目听感接近
  const near = ctx.recent?.find(
    (r) => r.id !== track.id && trackSimilarity(r, track) > 0.76
  )
  if (near) {
    const title = near.t.length > 14 ? `${near.t.slice(0, 13)}…` : near.t
    return `和刚听的《${title}》同气质`
  }

  // 3. 显著的听感特征
  const traits: string[] = []
  if (track.e < 0.28) traits.push('低能量')
  else if (track.e > 0.82) traits.push('高推进感')
  if (track.v < 0.24) traits.push('暗色调')
  else if (track.v > 0.84) traits.push('明亮上扬')
  if (track.a > 0.86) traits.push('原声器乐')
  else if (track.a < 0.16) traits.push('合成器质感')
  if (track.d > 0.88) traits.push('强律动')

  if (parts.genre > 0.35 && label) {
    if (traits.length) return `${label} · ${traits.slice(0, 2).join(' / ')}`
    return pick([
      `延续你的 ${label} 偏好`,
      `${label} 里贴得最近的一段`,
      `你常听的 ${label}`,
      `${label} · 同一条脉络`,
    ])
  }

  if (traits.length >= 2) return traits.slice(0, 2).join(' / ')

  if (parts.novelty > 0.32 && label) return `${label} 里你可能没碰过的角落`
  if (parts.mood > 0.72) return '听感与当前口味高度重合'
  if (parts.era < 0.3 && track.y) return `${track.y} 年的旧录音，质地不同`
  return '一次小范围的探索'
}

// ── MMR 重排 ────────────────────────────────────────────────────────

/**
 * Maximal Marginal Relevance 重排：
 * 每一轮挑选「自身得分高、且与已选曲目差异大」的曲目，
 * 同时对同一艺人 / 同一专辑设硬性上限，避免刷屏。
 */
export function diversify(
  pool: ScoredTrack[],
  limit: number,
  opts: {
    lambda?: number
    maxPerArtist?: number
    maxPerAlbum?: number
    /** 各流派的期望占比；用于抑制单一流派刷屏。缺省时按均分处理 */
    genreQuota?: (g: string) => number
  } = {}
): ScoredTrack[] {
  const lambda = opts.lambda ?? 0.42
  const maxPerArtist = opts.maxPerArtist ?? 2
  const maxPerAlbum = opts.maxPerAlbum ?? 1

  const sorted = [...pool].sort((a, b) => b.score - a.score)

  // 候选池按流派配额预筛，避免高分流派在 MMR 之前就占满候选。
  // 池内若本就只有少数流派（如「按流派延伸」），则不做限制。
  const genreSet = new Set<string>()
  for (const c of pool) genreSet.add(c.track.cg || '')
  const cap = Math.max(8, Math.ceil(limit * 0.5))
  const applyCap = genreSet.size > 3

  const genreBudget = new Map<string, number>()
  const candidates: ScoredTrack[] = []
  const ceiling = Math.max(limit * 5, 90)
  for (const c of sorted) {
    if (applyCap) {
      const g = c.track.cg || ''
      const used = genreBudget.get(g) || 0
      if (used >= cap) continue
      genreBudget.set(g, used + 1)
    }
    candidates.push(c)
    if (candidates.length >= ceiling) break
  }

  const picked: ScoredTrack[] = []
  const artistCount = new Map<string, number>()
  const albumCount = new Map<string, number>()
  const genreCount = new Map<string, number>()

  while (picked.length < limit && candidates.length) {
    let bestIdx = -1
    let bestVal = -Infinity

    for (let i = 0; i < candidates.length; i++) {
      const c = candidates[i]
      const ac = artistCount.get(c.track.ar) || 0
      if (ac >= maxPerArtist) continue
      if (c.track.al && (albumCount.get(c.track.al) || 0) >= maxPerAlbum) continue

      let maxSim = 0
      for (const p of picked) {
        const sim = trackSimilarity(c.track, p.track)
        if (sim > maxSim) maxSim = sim
      }

      // 流派分散：按「已选占比 vs 期望占比」动态压制，
      // 期望值来自用户的流派权重，权重高的流派仍可占据更多席位
      const gk = c.track.cg || ''
      const gc = genreCount.get(gk) || 0
      const share = picked.length > 0 ? gc / picked.length : 0
      const expected = opts.genreQuota ? opts.genreQuota(gk) : 0.18
      const overshoot = share - expected
      const genrePenalty = overshoot > 0 ? Math.pow(0.55, overshoot * 5.5) : 1

      const val = (c.score - lambda * maxSim) * genrePenalty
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
  }

  return picked
}

export interface RecommendOptions {
  limit: number
  ctx: ScoreContext
  /** 0..1，越高越倾向高分精确匹配，越低越探索 */
  sharpness?: number
  genreLabel?: (g: string) => string
}

/** 主推荐入口：打分 → 截断 → MMR 重排 → 生成理由 */
export function recommend(
  tracks: Track[],
  taste: TasteVector,
  opts: RecommendOptions
): ScoredTrack[] {
  const { limit, ctx } = opts
  const scored: ScoredTrack[] = []

  for (const track of tracks) {
    if (ctx.excludePlayed && (ctx.playCount[track.id] || 0) > 0) continue
    const s = scoreTrack(track, taste, ctx)
    if (s) scored.push(s)
  }

  const lambda = 0.5 - (opts.sharpness ?? 0.55) * 0.35

  // 流派期望占比取自用户权重：偏好强的流派天然占更多席位
  const totalW = Object.values(taste.genres).reduce((s, v) => s + v, 0)
  const genreQuota =
    totalW > 0
      ? (g: string) => Math.max(0.05, (taste.genres[g] || 0) / totalW)
      : () => 0.18

  const picked = diversify(scored, limit, { lambda, genreQuota })

  for (const p of picked) p.reason = explain(p, taste, ctx, opts.genreLabel)
  return picked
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
  }

  const n = tracks.length
  taste.e = e / n
  taste.v = v / n
  taste.a = a / n
  taste.d = d / n
  taste.mainstream = clamp01(pop / n)

  // 占比 → 亲和度（乘以饱和系数，让主流偏好更快到顶）
  for (const [k, c] of Object.entries(genres)) taste.genres[k] = clamp01((c / n) * 1.6)
  for (const [k, c] of Object.entries(tags)) taste.tags[k] = clamp01((c / n) * 1.2)
  for (const [k, c] of Object.entries(regions)) taste.regions[k] = clamp01(c / n)
  for (const [k, c] of Object.entries(eras)) taste.eras[k] = clamp01((c / n) * 1.3)

  // 歌单内听感越分散，宽容度越大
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
  genreLabel?: (g: string) => string
): ScoredTrack[] {
  if (!seeds.length) return []
  const taste = playlistTaste(seeds)
  const existing = new Set(seeds.map((t) => t.id))
  const candidates = pool.filter((t) => !existing.has(t.id))
  const picked = recommend(candidates, taste, {
    limit,
    ctx,
    sharpness: 0.62,
    genreLabel,
  })
  const seedArtists = new Set(seeds.map((t) => t.ar))
  for (const p of picked) {
    if (seedArtists.has(p.track.ar)) p.reason = `歌单艺人 ${p.track.ar} 的相关作品`
    else if (seeds.some((s) => (s.cg || s.g) === (p.track.cg || p.track.g)))
      p.reason = `贴合歌单的${genreLabel ? genreLabel(p.track.cg || p.track.g) : p.track.cg || p.track.g}氛围`
    else p.reason = '与歌单整体听感相邻'
  }
  return picked
}

/** 以曲目为种子的电台流：连续推荐听感相邻的作品 */
export function radioFrom(
  seedTrack: Track,
  tracks: Track[],
  limit: number,
  ctx: ScoreContext
): ScoredTrack[] {
  const pool: ScoredTrack[] = []
  for (const t of tracks) {
    if (t.id === seedTrack.id) continue
    if (ctx.disliked.has(t.id)) continue
    const sim = trackSimilarity(seedTrack, t)
    if (sim < 0.38) continue
    pool.push({
      track: t,
      score: sim,
      parts: { mood: sim, genre: 0, tag: 0, era: 0, pop: 0, novelty: 0, affinity: 0 },
      reason: '',
    })
  }

  // 种子曲目本身置于首位，方便界面回显
  const head: ScoredTrack = {
    track: seedTrack,
    score: 1,
    parts: { mood: 1, genre: 0, tag: 0, era: 0, pop: 0, novelty: 0, affinity: 0 },
    reason: '电台起点',
  }

  const picked = diversify(pool, limit - 1, { lambda: 0.5, maxPerArtist: 1 })
  for (const p of picked) {
    p.reason =
      p.track.ar === seedTrack.ar
        ? `同属 ${seedTrack.ar}`
        : p.track.cg === seedTrack.cg
          ? `同为 ${p.track.cg}`
          : '听感相邻'
  }
  return [head, ...picked]
}

// ── 音乐人格 ────────────────────────────────────────────────────────

const PERSONA_MATRIX: { e: [number, number]; v: [number, number]; name: string; title: string; desc: string }[] = [
  {
    e: [0.66, 1], v: [0.62, 1],
    name: '霓虹疾走',
    title: '高能明亮型',
    desc: '你需要刺激与亮度同时到位。音乐对你不是背景，而是把情绪推高的燃料。',
  },
  {
    e: [0.66, 1], v: [0.36, 0.62],
    name: '暗涌推进',
    title: '高压中性别',
    desc: '强度是你挑选音乐的硬指标，但你不喜欢廉价的快乐。略带压迫感的推进正合你意。',
  },
  {
    e: [0.66, 1], v: [0, 0.36],
    name: '铁幕回响',
    title: '破坏性高能',
    desc: '你要的是重量与对抗感。失真、低频、攻击性，这些是你在音乐里寻找的语言。',
  },
  {
    e: [0.4, 0.66], v: [0.66, 1],
    name: '午后漫游',
    title: '轻松愉悦型',
    desc: '明亮、松弛、不费力。你偏好能让空间立刻变轻的声音。',
  },
  {
    e: [0.4, 0.66], v: [0.36, 0.66],
    name: '城市流动',
    title: '均衡流动型',
    desc: '你的口味没有明显偏科，能随场景切换频道。这是最容易发现新东西的听音状态。',
  },
  {
    e: [0.4, 0.66], v: [0, 0.36],
    name: '灰调叙事',
    title: '克制内省型',
    desc: '中等强度加低明亮度，你偏好有叙事感、带一点阴影的音乐。',
  },
  {
    e: [0, 0.4], v: [0.66, 1],
    name: '晨光低语',
    title: '温柔治愈型',
    desc: '低刺激、高明亮度。你听音乐是为了让环境变柔软，而不是被它占据。',
  },
  {
    e: [0, 0.4], v: [0.36, 0.66],
    name: '深海静默',
    title: '沉静观察型',
    desc: '安静但不悲伤。你需要的是留白、呼吸感和不打扰的陪伴。',
  },
  {
    e: [0, 0.4], v: [0, 0.36],
    name: '雨夜独白',
    title: '忧郁沉浸型',
    desc: '你愿意让低落的情绪有声音。这种诚实，往往对应最有质地的作品。',
  },
]

export function describePersona(
  taste: TasteVector,
  profileCount: number
): MusicPersona {
  const cell =
    PERSONA_MATRIX.find(
      (m) =>
        taste.e >= m.e[0] && taste.e <= m.e[1] && taste.v >= m.v[0] && taste.v <= m.v[1]
    ) || PERSONA_MATRIX[4]

  const texture =
    taste.a > 0.66 ? '原声质感' : taste.a < 0.3 ? '电子肌理' : '混合编制'
  const rhythm = taste.d > 0.75 ? '强律动' : taste.d < 0.4 ? '自由拍' : '中速'

  const topGenres = Object.entries(taste.genres)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([name, weight]) => ({ name, weight }))

  // 冷启动已提供先验信息，行为累积在此基础上提升置信度
  const confidence = clamp01(0.16 + profileCount / 42)

  return {
    name: cell.name,
    title: cell.title,
    desc: `${cell.desc} 你偏好的质地偏向${texture}，节奏上更接近${rhythm}。`,
    axes: [
      { key: 'e', label: '能量', low: '安静', high: '激烈', value: taste.e },
      { key: 'v', label: '明亮', low: '忧郁', high: '明快', value: taste.v },
      { key: 'a', label: '质地', low: '电子', high: '原声', value: taste.a },
      { key: 'd', label: '律动', low: '自由', high: '强拍', value: taste.d },
    ],
    topGenres,
    confidence,
  }
}

/** 曲库全局分布，用于画像页的对比基线 */
export function libraryAverages(tracks: Track[]) {
  const n = Math.max(1, tracks.length)
  return {
    e: tracks.reduce((s, t) => s + t.e, 0) / n,
    v: tracks.reduce((s, t) => s + t.v, 0) / n,
    a: tracks.reduce((s, t) => s + t.a, 0) / n,
    d: tracks.reduce((s, t) => s + t.d, 0) / n,
  }
}
