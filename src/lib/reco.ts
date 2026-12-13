/**
 * 推荐服务层
 * ---------------------------------------------------------------
 * 把「用户状态 → 召回 → 排序 → 可读理由」收敛到一处，首页、歌单推荐、
 * 画像预览、播放器反馈共用同一套口径，避免每个页面各写一遍推荐逻辑。
 *
 * 所有展示给用户的说法都必须由真实数据推导：
 *   · 贴合度 = 四轴听感距离的高斯核，按列表求均值
 *   · 相似度 = 引擎的 trackSimilarity（听感 / 流派 / 标签 / 年代）
 *   · 探索比例 = 画像里权重 < 0.2 或未播放过的艺人占比
 * 没有数据支撑的百分比一律不显示。
 */
import type { FeatureKey, Track, TasteVector, ScoredTrack, FeedbackEvent } from './types'
import type { Catalog, DailyMix } from './catalog'
import type { ScoreContext } from './engine'
import type { StoredProfile } from './profile'
import type { Playlist } from './userstore'
import type { RecentInterest } from './behaviour'
import {
  MOOD_PRESETS,
  hashSeed,
  moodSimilarity,
  playlistRadio,
  playlistTaste,
  prefsOf,
  recommend,
  trackSimilarity,
} from './engine'
import {
  aggregateEvents,
  eventPoints,
  hasAcoustics,
  recentInterest as buildRecentInterest,
} from './behaviour'
import { artistKey, artistKeys, isArtistBlocked } from './normalize'
import { genreLabel } from './genres'
import { assignReasons, buildReason, reasonDetailOf } from './reason'
import type { ReasonBasis, ReasonResult } from './reason'
import { languageLabel, languageOf } from './languages'

const clamp01 = (x: number) => Math.max(0, Math.min(1, x))
const pad = (n: number) => String(n).padStart(2, '0')

/** 本地日期的日键，避免跨零点后「今天」错位 */
export function dayKey(d = new Date()): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** 内容批次：换一批推荐时递增，保证同一天内也能稳定复现 */
export function batchSeed(salt: string | number, key = dayKey()): number {
  return hashSeed(`${key}::${salt}`)
}

export function greetingFor(hour = new Date().getHours()): string {
  if (hour < 5) return '夜深了'
  if (hour < 11) return '早上好'
  if (hour < 14) return '中午好'
  if (hour < 18) return '下午好'
  return '晚上好'
}

export function relativeTime(at: number): string {
  const diff = Date.now() - at
  if (diff < 60_000) return '刚刚'
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`
  return `${Math.floor(diff / 86_400_000)} 天前`
}

// ── 上下文 ──────────────────────────────────────────────────────────

/** 软降权随时间衰减：30 天半衰期，避免一次「减少此类」永久生效 */
function decaySoftDown(p: StoredProfile['softDown']) {
  const days = p.at ? (Date.now() - p.at) / 86_400_000 : 0
  const k = Math.pow(0.5, days / 30)
  const scale = (m: Record<string, number>) => {
    const out: Record<string, number> = {}
    for (const [key, v] of Object.entries(m)) {
      const nv = v * k
      if (nv > 0.05) out[key] = nv
    }
    return out
  }
  return { genres: scale(p.genres), artists: scale(p.artists), tags: scale(p.tags) }
}

/** 连续跳过：一首歌最近的行为全是跳过，且没有完成播放 */
function skipStreaks(events: FeedbackEvent[]): Record<number, number> {
  const per = new Map<number, string[]>()
  for (const e of events) {
    if (e.kind === 'skip' || e.kind === 'complete' || e.kind === 'like' || e.kind === 'replay') {
      const arr = per.get(e.trackId) || []
      arr.push(e.kind)
      per.set(e.trackId, arr.slice(-4))
    }
  }
  const out: Record<number, number> = {}
  for (const [id, kinds] of per) {
    let n = 0
    for (let i = kinds.length - 1; i >= 0; i--) {
      if (kinds[i] === 'skip') n++
      else break
    }
    if (n > 0) out[id] = n
  }
  return out
}

export function makeCtx(
  profile: StoredProfile,
  recent: Track[],
  blockedArtists: string[] = [],
  cat?: Pick<Catalog, 'byId'>
): ScoreContext {
  const resolve = (id: number): Track | undefined =>
    cat?.byId.get(id) || recent.find((t) => t.id === id) || (profile.likedTracks || []).find((t) => t.id === id)

  // 已知艺人 = 最近播放 + 收藏 + 有播放记录的曲目所属艺人（同时存原名与归一化键）
  const knownArtists = new Set<string>()
  for (const t of recent) {
    knownArtists.add(t.ar)
    knownArtists.add(artistKey(t.ar))
  }
  for (const t of profile.likedTracks || []) {
    knownArtists.add(t.ar)
    knownArtists.add(artistKey(t.ar))
  }

  // 真实播放证据：用于「常听」这类文案，只统计开始的播放（含重播）
  const playedGenres: Record<string, number> = {}
  const playedArtists: Record<string, number> = {}
  for (const e of profile.events) {
    if (e.kind !== 'open' && e.kind !== 'complete' && e.kind !== 'replay') continue
    if (e.auto) continue
    const t = resolve(e.trackId)
    if (!t) continue
    const g = t.cg || t.g
    if (g) playedGenres[g] = (playedGenres[g] || 0) + 1
    const ak = artistKey(t.ar)
    playedArtists[ak] = (playedArtists[ak] || 0) + 1
    knownArtists.add(t.ar)
    knownArtists.add(ak)
  }
  // 播放记录里没有快照时，用曲库补齐（byId 可用的情况下）
  if (cat) {
    for (const key of Object.keys(profile.playCount)) {
      const t = cat.byId.get(Number(key))
      if (!t) continue
      knownArtists.add(t.ar)
      knownArtists.add(artistKey(t.ar))
    }
  }

  const blockedKeys = new Set<string>()
  for (const b of blockedArtists) for (const k of artistKeys(b)) blockedKeys.add(k)

  const recentEvents = profile.events.length
    ? buildRecentInterest(profile.events, (id) => resolve(id))
    : null

  const hasTaste =
    profile.prefs !== null ||
    profile.seedPrefs.genres.length > 0 ||
    profile.seedPrefs.artists.length > 0 ||
    profile.seedPrefs.tracks.length > 0 ||
    profile.seedPrefs.languages.length > 0 ||
    Object.keys(profile.taste.genres).length > 0 ||
    profile.events.some((e) => eventPoints(e, { ms: e.ms, auto: e.auto }) > 0)

  return {
    playCount: profile.playCount,
    liked: new Set(profile.liked),
    disliked: new Set(profile.disliked),
    recent: recent.slice(0, 12),
    likedTracks: profile.likedTracks || [],
    blockedArtists: blockedKeys.size ? blockedKeys : undefined,
    knownArtists,
    sceneTarget: null,
    recentInterest: recentEvents,
    hasTaste,
    softDown: profile.softDown,
    skipStreak: skipStreaks(profile.events),
    signals: {
      seeded: profile.seedPrefs.genres.length + profile.seedPrefs.artists.length + profile.seedPrefs.tracks.length > 0,
      seedGenres: new Set(profile.seedPrefs.genres),
      seedArtists: new Set(profile.seedPrefs.artists.map((a) => artistKey(a))),
      playedGenres,
      playedArtists,
      plays: Object.values(profile.playCount).reduce((s, n) => s + n, 0),
      likes: profile.liked.length,
    },
  }
}

/** 场景 / 心情注入：返回新的上下文，不改档案 */
export function withScene(
  ctx: ScoreContext,
  target: { e: number; v: number; a: number; d: number } | null,
  label?: string
): ScoreContext {
  return { ...ctx, sceneTarget: target, sceneLabel: label }
}

/** 主播行为入口：统一走用户设置里的「私密会话」判断 */
export interface FeedbackSink {
  record: (track: Track, kind: FeedbackEvent['kind'], ratio?: number) => void
}

// ── 推荐理由 ────────────────────────────────────────────────────────

/**
 * 具体化推荐理由（短句）。无可靠证据时返回空字符串，界面应隐藏理由，
 * 而不是用「为你推荐」这类占位话术凑数。
 */
export function detailedReason(item: ScoredTrack, taste: TasteVector, ctx: ScoreContext): string {
  return reasonDetailOf(item, taste, ctx).text
}

/** 展开信息：依据、召回来源、特征权重 */
export function reasonBasisOf(item: ScoredTrack, taste: TasteVector, ctx: ScoreContext): ReasonResult {
  return reasonDetailOf(item, taste, ctx)
}

/** 批量为一批结果生成不重复的文案 */
export function reasonsFor(items: ScoredTrack[], taste: TasteVector, ctx: ScoreContext): ScoredTrack[] {
  return assignReasons(items, taste, ctx)
}

// ── 单曲相似：给出可核对的依据 ──────────────────────────────────────

export interface SimilarBasis {
  label: string
  detail: string
  match: number
}

export function similarityBasis(seed: Track, other: Track): SimilarBasis[] {
  const out: SimilarBasis[] = []
  const sameGenre = (seed.cg || seed.g) === (other.cg || other.g)
  out.push({
    label: '风格',
    detail: sameGenre ? `同为${genreLabel(seed.cg || seed.g)}` : `${genreLabel(seed.cg)} ↔ ${genreLabel(other.cg)}`,
    match: sameGenre ? 1 : 0.35,
  })
  const energy = 1 - Math.abs(seed.e - other.e)
  const dance = 1 - Math.abs(seed.d - other.d)
  out.push({
    label: '节奏',
    detail: `能量 ${Math.round(seed.e * 100)} ↔ ${Math.round(other.e * 100)} · 律动 ${Math.round(seed.d * 100)} ↔ ${Math.round(other.d * 100)}`,
    match: energy * 0.6 + dance * 0.4,
  })
  const mood = 1 - Math.abs(seed.v - other.v)
  out.push({ label: '情绪', detail: `明亮 ${Math.round(seed.v * 100)} ↔ ${Math.round(other.v * 100)}`, match: mood })
  const texture = 1 - Math.abs(seed.a - other.a)
  out.push({ label: '编曲', detail: `原声 ${Math.round(seed.a * 100)} ↔ ${Math.round(other.a * 100)}`, match: texture })
  if (artistKey(seed.ar) === artistKey(other.ar)) {
    out.unshift({ label: '艺人', detail: `同为 ${seed.ar}`, match: 1 })
  }
  return out.sort((a, b) => b.match - a.match)
}

export interface SimilarItem {
  track: Track
  sim: number
  basis: SimilarBasis[]
}

export function basisText(b: SimilarBasis): string {
  if (b.label === '风格' || b.label === '艺人') return b.detail
  return `${b.label} ${Math.round(b.match * 100)}%`
}

export function similarToSeed(seed: Track, pool: Track[], limit: number, ctx: ScoreContext): SimilarItem[] {
  const out: { track: Track; sim: number }[] = []
  for (const t of pool) {
    if (t.id === seed.id) continue
    if (ctx.disliked.has(t.id)) continue
    if (isArtistBlocked(t.ar, ctx.blockedArtists)) continue
    const sim = trackSimilarity(seed, t)
    if (sim < 0.4) continue
    out.push({ track: t, sim })
  }
  out.sort((a, b) => b.sim - a.sim)

  const genrePool = new Set(pool.map((t) => t.cg))
  const genreCap = genrePool.size > 2 ? 4 : limit
  const picked: SimilarItem[] = []
  const artistCount = new Map<string, number>()
  const genreCount = new Map<string, number>()
  const songSeen = new Set<string>()
  for (const c of out) {
    const ak = artistKey(c.track.ar)
    const n = artistCount.get(ak) || 0
    if (n >= 1) continue
    const sk = `${ak}::${c.track.t}`
    if (songSeen.has(sk)) continue
    const g = c.track.cg || ''
    const gc = genreCount.get(g) || 0
    if (gc >= genreCap) continue
    artistCount.set(ak, n + 1)
    genreCount.set(g, gc + 1)
    songSeen.add(sk)
    picked.push({
      track: c.track,
      sim: c.sim,
      basis: similarityBasis(seed, c.track).filter((b) => b.match > 0.62).slice(0, 3),
    })
    if (picked.length >= limit) break
  }
  return picked
}

// ── 首页数据包 ──────────────────────────────────────────────────────

export interface HomeBundle {
  picks: ScoredTrack[]
  more: ScoredTrack[]
  seed: Track | null
  similar: SimilarItem[]
  explore: ScoredTrack[]
  mixes: DailyMix[]
}

export function pickHeroes(items: ScoredTrack[], n = 3): ScoredTrack[] {
  const picked: ScoredTrack[] = []
  const artists = new Set<string>()
  const genres = new Set<string>()
  for (const it of items) {
    const ak = artistKey(it.track.ar)
    if (artists.has(ak)) continue
    if (genres.has(it.track.cg) && picked.length >= 2) continue
    artists.add(ak)
    genres.add(it.track.cg)
    picked.push(it)
    if (picked.length >= n) break
  }
  return picked.length ? picked : items.slice(0, n)
}

/** 探索池：剔除已听过的曲目、熟悉艺人，以及口味里最重的流派 */
export function explorePool(
  cat: Catalog,
  taste: TasteVector,
  ctx: ScoreContext
): { pool: Track[]; knownArtists: Set<string>; topGenres: Set<string> } {
  const knownArtists = new Set<string>()
  for (const t of ctx.recent || []) knownArtists.add(t.ar)
  for (const t of ctx.likedTracks || []) knownArtists.add(t.ar)
  for (const a of Object.keys(ctx.signals?.playedArtists || {})) knownArtists.add(a)
  const topGenres = new Set(
    Object.entries(taste.genres)
      .filter(([, w]) => w >= 0.45)
      .map(([g]) => g)
  )
  const pool = cat.tracks.filter(
    (t) =>
      !knownArtists.has(t.ar) &&
      !knownArtists.has(artistKey(t.ar)) &&
      !topGenres.has(t.cg) &&
      !(ctx.playCount[t.id] || 0) &&
      t.p
  )
  return { pool, knownArtists, topGenres }
}

export function exploreTracks(cat: Catalog, taste: TasteVector, ctx: ScoreContext, limit = 10): ScoredTrack[] {
  const { pool, topGenres } = explorePool(cat, taste, ctx)
  if (pool.length < limit) {
    const fallback = cat.tracks.filter((t) => !(ctx.knownArtists?.has(t.ar) ?? false) && t.p)
    return recommend(fallback, { ...taste, genres: {}, novelty: Math.max(0.5, taste.novelty) }, {
      limit,
      ctx,
      sharpness: 0.24,
    })
  }
  const exploreTaste: TasteVector = {
    ...taste,
    genres: {},
    tags: {},
    novelty: Math.max(0.5, taste.novelty),
    spread: Math.min(0.48, taste.spread + 0.02 + 0.04 * taste.novelty),
  }
  const items = recommend(pool, exploreTaste, { limit: limit * 3, ctx, sharpness: 0.26 })
  // 每个流派最多两首，保证「不同流派」的承诺是真的
  const genreCount = new Map<string, number>()
  const out: ScoredTrack[] = []
  for (const it of items) {
    const g = it.track.cg
    const n = genreCount.get(g) || 0
    if (n >= 2) continue
    genreCount.set(g, n + 1)
    it.reason = topGenres.size ? `你还没听过的 ${genreLabel(g)} 艺人` : `曲库里你可能还没碰过的 ${genreLabel(g)}`
    out.push(it)
    if (out.length >= limit) break
  }
  return out
}

// ── 推荐歌单集合 ────────────────────────────────────────────────────

export type CollectionSource = 'taste' | 'similar' | 'explore' | 'scene' | 'editorial' | 'user'

export interface RecoCollection {
  id: string
  name: string
  desc: string
  reason: string
  source: CollectionSource
  kindLabel: string
  genre: string
  tracks: Track[]
  cover: string
  fit?: number
}

/** 列表整体与口味的贴合度：四轴高斯核的均值 */
export function fitOf(tracks: Track[], taste: TasteVector): number {
  const list = tracks.filter(hasAcoustics)
  if (!list.length) return 0
  return list.reduce((s, t) => s + moodSimilarity(t, taste), 0) / list.length
}

const toCollection = (
  base: Omit<RecoCollection, 'fit' | 'cover'> & { taste: TasteVector }
): RecoCollection => {
  const { taste, ...rest } = base
  return {
    ...rest,
    cover: rest.tracks[0]?.art || '',
    fit: rest.tracks.length ? fitOf(rest.tracks, taste) : undefined,
  }
}

/** 为你精选：按用户流派权重生成，权重高的流派占更多席位 */
export function tasteCollections(
  cat: Catalog,
  taste: TasteVector,
  ctx: ScoreContext,
  limit = 4,
  salt: string | number = ''
): RecoCollection[] {
  const preferred = Object.entries(taste.genres)
    .sort((a, b) => b[1] - a[1])
    .map(([g]) => g)
  const fallback = ['华语流行', '流行', '电子', '嘻哈', '摇滚', '节奏布鲁斯', '爵士', '另类独立', '民谣']
  const genres = [...preferred, ...fallback.filter((g) => !preferred.includes(g))].slice(0, limit)
  const out: RecoCollection[] = []
  for (const g of genres) {
    const pool = cat.tracks.filter((t) => t.cg === g)
    if (pool.length < 5) continue
    const items = recommend(pool, taste, { limit: 24, ctx: { ...ctx, seed: batchSeed(`taste:${g}:${salt}`) }, sharpness: 0.72 })
    if (items.length < 4) continue
    const weight = taste.genres[g] || 0
    out.push(
      toCollection({
        id: 'mix-' + g,
        name: `${genreLabel(g)} · 为你精选`,
        desc: `${items.length} 首 · ${genreLabel(g)}`,
        reason:
          weight > 0.6
            ? `${genreLabel(g)} 是你画像里权重最高的类型之一，这里挑的是听感最近的一批`
            : `${genreLabel(g)} 在你的口味里权重稳定，按听感距离展开`,
        source: 'taste',
        kindLabel: '为你精选',
        genre: g,
        tracks: items.map((i) => i.track),
        taste,
      })
    )
  }
  return out
}

export function similarCollections(
  cat: Catalog,
  taste: TasteVector,
  ctx: ScoreContext,
  playlists: Playlist[],
  limit = 4
): RecoCollection[] {
  const seeds = [...playlists]
    .filter((p) => p.tracks.length >= 4)
    .sort((a, b) => b.tracks.length - a.tracks.length)
    .slice(0, limit)

  const out: RecoCollection[] = []
  for (const pl of seeds) {
    const plTaste = playlistTaste(pl.tracks)
    const items = playlistRadio(pl.tracks, cat.tracks, 20, ctx, prefsOf(taste))
    if (items.length < 5) continue
    const topGenre = Object.entries(plTaste.genres).sort((a, b) => b[1] - a[1])[0]?.[0] || ''
    out.push(
      toCollection({
        id: `sim-${pl.id}`,
        name: `从「${pl.name}」延伸`,
        desc: `${items.length} 首 · 未收录于该歌单`,
        reason: `聚合歌单 ${pl.tracks.length} 首的听感（${genreLabel(topGenre)} 为主），推荐其中没有的作品`,
        source: 'similar',
        kindLabel: '相似音乐',
        genre: topGenre,
        tracks: items.map((i) => i.track),
        taste,
      })
    )
  }
  return out
}

export function likedCollection(
  cat: Catalog,
  profile: StoredProfile,
  taste: TasteVector,
  ctx: ScoreContext
): RecoCollection | null {
  const seeds = profile.likedTracks || []
  if (seeds.length < 4) return null
  const items = playlistRadio(seeds, cat.tracks, 20, ctx, prefsOf(taste))
  if (items.length < 5) return null
  const topGenre = Object.entries(playlistTaste(seeds).genres).sort((a, b) => b[1] - a[1])[0]?.[0] || ''
  return toCollection({
    id: 'sim-liked',
    name: '从「我喜欢的音乐」延伸',
    desc: `${items.length} 首 · 未收录于收藏`,
    reason: `聚合你收藏的 ${seeds.length} 首曲目的听感（${genreLabel(topGenre)} 为主），推荐风格相邻但还没收藏的作品`,
    source: 'similar',
    kindLabel: '相似音乐',
    genre: topGenre,
    tracks: items.map((i) => i.track),
    taste,
  })
}

export function exploreCollections(
  cat: Catalog,
  taste: TasteVector,
  ctx: ScoreContext,
  limit = 4,
  salt: string | number = ''
): RecoCollection[] {
  const weights = taste.genres
  const candidates = new Map<string, number>()
  for (const t of cat.tracks) {
    if (!t.cg) continue
    candidates.set(t.cg, (candidates.get(t.cg) || 0) + 1)
  }
  const ordered = [...candidates.entries()]
    .filter(([g, n]) => n >= 40 && g !== '其他')
    .map(([g, n]) => ({ g, n, w: weights[g] || 0 }))
    .filter((x) => x.w < 0.35)
    .sort((a, b) => a.w - b.w || b.n - a.n)
    .slice(0, limit)

  const out: RecoCollection[] = []
  for (const { g } of ordered) {
    const pool = cat.tracks.filter((t) => t.cg === g)
    const items = recommend(
      pool,
      {
        ...taste,
        genres: { [g]: 0.5 },
        tags: {},
        novelty: Math.max(0.5, taste.novelty),
        spread: Math.min(0.48, taste.spread + 0.02 + 0.04 * taste.novelty),
      },
      { limit: 20, ctx: { ...ctx, seed: batchSeed(`explore:${g}:${salt}`) }, sharpness: 0.4 }
    )
    if (items.length < 4) continue
    out.push(
      toCollection({
        id: 'gen-' + g,
        name: `${genreLabel(g)} 探索集`,
        desc: `${items.length} 首 · 你很少涉足的类型`,
        reason: `你的画像里 ${genreLabel(g)} 权重只有 ${Math.round((weights[g] || 0) * 100)}，但这批作品仍落在你的听感宽容度内`,
        source: 'explore',
        kindLabel: '风格探索',
        genre: g,
        tracks: items.map((i) => i.track),
        taste,
      })
    )
  }
  return out
}

/** 场景歌单：用氛围预设作为听感目标，与个人口味按比例混合 */
const SCENE_MIXES: { id: string; name: string; label: string; desc: string; mood: string; blend: number }[] = [
  { id: 'commute', name: '通勤路上', label: '通勤', desc: '有节奏但不过分抢注意力', mood: 'groove', blend: 0.55 },
  { id: 'focus', name: '深度工作', label: '工作', desc: '稳定、低干扰，适合长时间播放', mood: 'focus', blend: 0.66 },
  { id: 'workout', name: '训练时刻', label: '运动', desc: '高能量与强拍，把强度顶住', mood: 'energetic', blend: 0.7 },
  { id: 'night', name: '夜里十一点', label: '夜晚', desc: '低明亮度与克制的推进', mood: 'dark', blend: 0.6 },
  { id: 'chill', name: '周末休闲', label: '休闲', desc: '明亮、舒展、不费力', mood: 'warm', blend: 0.6 },
]

export function sceneCollections(
  cat: Catalog,
  taste: TasteVector,
  ctx: ScoreContext,
  limit = 5,
  salt: string | number = ''
): RecoCollection[] {
  const out: RecoCollection[] = []
  for (const scene of SCENE_MIXES.slice(0, limit)) {
    const preset = MOOD_PRESETS.find((m) => m.id === scene.mood)
    if (!preset) continue
    const target: TasteVector = {
      ...taste,
      e: taste.e * (1 - scene.blend) + preset.vec.e * scene.blend,
      v: taste.v * (1 - scene.blend) + preset.vec.v * scene.blend,
      a: taste.a * (1 - scene.blend) + preset.vec.a * scene.blend,
      d: taste.d * (1 - scene.blend) + preset.vec.d * scene.blend,
      spread: Math.min(0.44, taste.spread + 0.06),
    }
    const items = recommend(cat.tracks, target, {
      limit: 22,
      ctx: withScene({ ...ctx, seed: batchSeed(`scene:${scene.id}:${salt}`) }, preset.vec, scene.label),
      sharpness: 0.6,
    })
    if (items.length < 6) continue
    const topGenre = Object.entries(target.genres).sort((a, b) => b[1] - a[1])[0]?.[0] || ''
    out.push(
      toCollection({
        id: `scene-${scene.id}`,
        name: scene.name,
        desc: `${items.length} 首 · 场景：${scene.label}`,
        reason: `以「${preset.label}」为听感目标（${scene.desc}），与你当前口味按 ${Math.round((1 - scene.blend) * 100)}:${Math.round(scene.blend * 100)} 混合`,
        source: 'scene',
        kindLabel: '场景歌单',
        genre: topGenre,
        tracks: items.map((i) => i.track),
        taste: target,
      })
    )
  }
  return out
}

/** 编辑精选：曲库层面的固定编辑规则，全部可核对 */
export function editorialCollections(cat: Catalog, taste: TasteVector, limit = 4): RecoCollection[] {
  const out: RecoCollection[] = []

  const chart = [...cat.tracks]
    .filter((t) => t.chart)
    .sort((a, b) => (a.chart || 999) - (b.chart || 999))
    .slice(0, 30)
  if (chart.length >= 8) {
    out.push(
      toCollection({
        id: 'ed-chart',
        name: '实时热榜精选',
        desc: `${chart.length} 首 · 榜单名次排序`,
        reason: '取自曲库每日采集的 Apple Music 实时榜单，不掺入个人偏好',
        source: 'editorial',
        kindLabel: '编辑精选',
        genre: '',
        tracks: chart,
        taste,
      })
    )
  }

  const fresh = [...cat.tracks].filter((t) => t.y >= 2025).sort((a, b) => b.y - a.y || b.pop - a.pop).slice(0, 30)
  if (fresh.length >= 8) {
    out.push(
      toCollection({
        id: 'ed-fresh',
        name: '新发行',
        desc: `${fresh.length} 首 · 2025 年及以后`,
        reason: '只按发行年份与主流度排序，用于覆盖推荐池里的新录音',
        source: 'editorial',
        kindLabel: '编辑精选',
        genre: '',
        tracks: fresh,
        taste,
      })
    )
  }

  const deep = [...cat.tracks].filter((t) => t.pop < 0.42 && t.y >= 2015 && t.tags.length > 0).sort((a, b) => a.pop - b.pop).slice(0, 30)
  if (deep.length >= 8) {
    out.push(
      toCollection({
        id: 'ed-deep',
        name: '低频好曲',
        desc: `${deep.length} 首 · 主流度低于 42`,
        reason: '曲库里播放量偏低但标签完整的作品，适合已经听腻热单的时候',
        source: 'editorial',
        kindLabel: '编辑精选',
        genre: '',
        tracks: deep,
        taste,
      })
    )
  }

  const classics = [...cat.tracks].filter((t) => t.y > 0 && t.y <= 2005).sort((a, b) => b.pop - a.pop).slice(0, 30)
  if (classics.length >= 8) {
    out.push(
      toCollection({
        id: 'ed-classic',
        name: '2005 年以前',
        desc: `${classics.length} 首 · 年代切片`,
        reason: '按发行年代切片，与你的年代亲和度对照使用',
        source: 'editorial',
        kindLabel: '编辑精选',
        genre: '',
        tracks: classics,
        taste,
      })
    )
  }

  return out.slice(0, limit)
}

export function userCollections(playlists: Playlist[]): RecoCollection[] {
  return playlists.map((pl) => {
    const taste = playlistTaste(pl.tracks)
    const topGenre = Object.entries(taste.genres).sort((a, b) => b[1] - a[1])[0]?.[0] || ''
    return {
      id: pl.id,
      name: pl.name,
      desc: `${pl.tracks.length} 首 · 我的歌单`,
      reason: pl.desc || '来自你的歌单，可作为相似推荐的偏好中心',
      source: 'user' as const,
      kindLabel: '我的歌单',
      genre: topGenre,
      tracks: pl.tracks,
      cover: pl.tracks[0]?.art || '',
    }
  })
}

// ── 画像页辅助 ──────────────────────────────────────────────────────

export interface BehaviourStats {
  plays: number
  likes: number
  completeRate: number
  skipRate: number
  discovery: number
  activeDays: number
  /** 探索比例 0..100：画像权重 < 0.2 的流派或陌生艺人的占比 */
  exploration: number
  /** 试听总时长（分钟，来自事件里的实际收听毫秒） */
  listenedMinutes: number
}

export function behaviourStats(
  profile: StoredProfile,
  resolve: (id: number) => Track | undefined,
  since?: number
): BehaviourStats {
  const agg = aggregateEvents(profile.events, resolve, since)
  const total = agg.events || 1
  const exploration = Math.round((agg.newArtists / Math.max(1, agg.artists)) * 100)
  return {
    plays: agg.plays,
    likes: agg.likes,
    completeRate: Math.round((agg.completes / total) * 100),
    skipRate: Math.round((agg.skips / total) * 100),
    discovery: agg.newArtists,
    activeDays: agg.activeDays,
    exploration,
    listenedMinutes: Math.round(agg.listenedSeconds / 60),
  }
}

/** 代表歌曲：收藏权重最高，其次播放次数 */
export function representativeTracks(
  profile: StoredProfile,
  cat: Catalog,
  n = 3,
  since?: number
): Track[] {
  const score = new Map<number, number>()
  for (const [id, count] of Object.entries(profile.playCount)) {
    score.set(Number(id), count)
  }
  for (const t of profile.likedTracks || []) {
    score.set(t.id, (score.get(t.id) || 0) + 2.5)
  }
  // 有时间窗时，只保留窗口内出现过的曲目
  if (since) {
    const inWindow = new Set(profile.events.filter((e) => e.at >= since).map((e) => e.trackId))
    for (const id of score.keys()) if (!inWindow.has(id)) score.set(id, 0)
  }
  const sorted = [...score.entries()].sort((a, b) => b[1] - a[1])
  const out: Track[] = []
  const artists = new Set<string>()
  for (const [id, s] of sorted) {
    if (s <= 0) continue
    const t = cat.byId.get(id) || profile.likedTracks?.find((x) => x.id === id)
    if (!t) continue
    const ak = artistKey(t.ar) || t.ar
    if (artists.has(ak)) continue
    artists.add(ak)
    out.push(t)
    if (out.length >= n) break
  }
  if (!out.length) {
    // 无记录时不用虚构代表曲目
    return []
  }
  return out
}

/** 代表歌手：按累计播放与收藏加权 */
export function representativeArtists(
  profile: StoredProfile,
  cat: Catalog,
  n = 4,
  since?: number
): { name: string; art: string; weight: number }[] {
  const weight = new Map<string, number>()
  const art = new Map<string, string>()
  const label = new Map<string, string>()
  const inWindow = since ? new Set(profile.events.filter((e) => e.at >= since).map((e) => e.trackId)) : null
  const add = (t: Track, w: number) => {
    if (inWindow && !inWindow.has(t.id)) return
    const k = artistKey(t.ar) || t.ar
    if (!label.has(k)) label.set(k, t.ar)
    weight.set(k, (weight.get(k) || 0) + w)
    art.set(k, t.art)
  }
  for (const [id, count] of Object.entries(profile.playCount)) {
    const t = cat.byId.get(Number(id))
    if (t) add(t, count)
  }
  for (const t of profile.likedTracks || []) add(t, 3)
  return [...weight.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, n)
    .map(([key, w]) => ({ name: label.get(key) || key, art: art.get(key) || '', weight: w }))
}

/**
 * 画像页的推荐预览：用待确认的参数即时重算，不写入档案。
 * 种子与 sharpness 必须固定，否则预览差异来自随机扰动而非参数本身。
 */
export function previewRecommendations(
  cat: Catalog,
  taste: TasteVector,
  ctx: ScoreContext,
  n = 6
): ScoredTrack[] {
  const items = recommend(cat.tracks, taste, {
    limit: n * 2,
    ctx: { ...ctx, seed: batchSeed('preview') },
    sharpness: 0.62,
  })
  return reasonsFor(items.slice(0, n), taste, ctx)
}

export interface PreviewSummary {
  unfamiliar: number
  newArtists: number
  newGenres: number
  artists: number
  avgPop: number
  fit: number
  baseFit: number
}

export function previewSummary(
  items: ScoredTrack[],
  taste: TasteVector,
  baseTaste: TasteVector,
  ctx: ScoreContext,
  playCount: Record<string, number> = {}
): PreviewSummary {
  const tracks = items.map((i) => i.track)
  const known = ctx.knownArtists || new Set<string>()
  return {
    unfamiliar: tracks.filter((t) => !(playCount[t.id] > 0)).length,
    newArtists: tracks.filter((t) => !known.has(t.ar) && !known.has(artistKey(t.ar))).length,
    newGenres: tracks.filter((t) => (baseTaste.genres[t.cg || ''] || 0) < 0.2).length,
    artists: new Set(tracks.map((t) => t.ar)).size,
    avgPop: items.length ? Math.round((tracks.reduce((s, t) => s + t.pop, 0) / items.length) * 100) : 0,
    fit: Math.round(fitOf(tracks, taste) * 100),
    baseFit: Math.round(fitOf(tracks, baseTaste) * 100),
  }
}

/** 曲库流派样本统计，用于画像页与歌单页的「样本量」提示 */
export function genreSamples(cat: Catalog): { genre: string; count: number }[] {
  const m = new Map<string, number>()
  for (const t of cat.tracks) {
    if (!t.cg) continue
    m.set(t.cg, (m.get(t.cg) || 0) + 1)
  }
  return [...m.entries()].map(([genre, count]) => ({ genre, count })).sort((a, b) => b.count - a.count)
}

export function clampRatio(x: number): number {
  return clamp01(x)
}

// ── 画像窗口 ────────────────────────────────────────────────────────

export type PersonaWindow = '7d' | '30d' | 'all'

export const WINDOW_LABEL: Record<PersonaWindow, string> = { '7d': '近 7 天', '30d': '近 30 天', all: '全部时间' }

export function windowStart(w: PersonaWindow, now = Date.now()): number | undefined {
  if (w === 'all') return undefined
  return now - (w === '7d' ? 7 : 30) * 86_400_000
}

export interface WindowInsight {
  window: PersonaWindow
  since?: number
  events: number
  plays: number
  likes: number
  /** 探索比例（0..100）；「全部时间」无法区分首次/复访，返回 null */
  exploration: number | null
  /** 「全部时间」窗口下用于展示的近 30 天探索比例 */
  exploration30: number | null
  languages: { id: string; label: string; weight: number; share: number }[]
  eras: { era: string; weight: number; share: number }[]
  artists: { key: string; name: string; weight: number; share: number }[]
  hours: number[]
  peakHour: number | null
  byDay: { day: string; plays: number; likes: number; skips: number }[]
  /** 新增流派：窗口内出现、窗口前没有 */
  newGenres: { genre: string; weight: number }[]
  /** 变化最大的流派：窗口内 vs 上一等长窗口 */
  topGain: { genre: string; delta: number } | null
  newArtists: string[]
  recent: RecentInterest
  agg: ReturnType<typeof aggregateEvents>
}

/**
 * 画像时间窗：全部数值都从事件流按窗口重算，不缓存、不补造。
 */
export function windowInsight(
  profile: StoredProfile,
  resolve: (id: number) => Track | undefined,
  window: PersonaWindow
): WindowInsight {
  const since = windowStart(window)
  const agg = aggregateEvents(profile.events, resolve, since)
  const ri = buildRecentInterest(profile.events, resolve, Date.now(), {
    windowDays: window === '7d' ? 7 : 30,
  })

  // 上一个等长窗口，用于「变化最大」
  let prevAgg: ReturnType<typeof aggregateEvents> | null = null
  if (since) {
    const span = Date.now() - since
    prevAgg = aggregateEvents(
      profile.events.filter((e) => e.at < since),
      resolve,
      since - span
    )
  }

  const languageWeights = Object.entries(agg.byLanguage).sort((a, b) => b[1] - a[1])
  const langTotal = languageWeights.reduce((s, [, v]) => s + v, 0) || 1
  const eraWeights = Object.entries(agg.byEra).sort((a, b) => b[1] - a[1])
  const eraTotal = eraWeights.reduce((s, [, v]) => s + v, 0) || 1
  const artistWeights = Object.entries(agg.byArtist).sort((a, b) => b[1] - a[1]).slice(0, 8)
  const artistTotal = artistWeights.reduce((s, [, v]) => s + v, 0) || 1

  const peakHour = agg.byHour.some((n) => n > 0) ? agg.byHour.indexOf(Math.max(...agg.byHour)) : null

  const beforeGenres = prevAgg ? new Set(Object.keys(prevAgg.byGenre)) : new Set<string>()
  const newGenres = Object.entries(agg.byGenre)
    .filter(([g]) => !beforeGenres.has(g))
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([genre, weight]) => ({ genre, weight }))

  let topGain: WindowInsight['topGain'] = null
  if (prevAgg) {
    const total = Object.values(agg.byGenre).reduce((s, v) => s + v, 0) || 1
    const prevTotal = Object.values(prevAgg.byGenre).reduce((s, v) => s + v, 0) || 1
    const deltas = Object.keys({ ...agg.byGenre, ...prevAgg.byGenre }).map((g) => ({
      genre: g,
      delta: ((agg.byGenre[g] || 0) / total - (prevAgg!.byGenre[g] || 0) / prevTotal) * 100,
    }))
    const best = deltas.sort((a, b) => b.delta - a.delta)[0]
    if (best && Math.abs(best.delta) >= 1) topGain = { genre: best.genre, delta: Math.round(best.delta) }
  }

  const beforeArtists = since
    ? new Set(
        profile.events
          .filter((e) => e.at < since)
          .map((e) => {
            const t = resolve(e.trackId)
            return t ? artistKey(t.ar) || t.ar : ''
          })
      )
    : new Set<string>()
  const newArtists = since
    ? Object.keys(agg.byArtist)
        .filter((a) => !beforeArtists.has(a))
        .slice(0, 4)
        .map((a) => agg.artistNames[a] || a)
    : []

  const exploration = window === 'all' ? null : Math.round((agg.newArtists / Math.max(1, agg.artists)) * 100)
  let exploration30: number | null = null
  if (window === 'all') {
    const m = aggregateEvents(profile.events, resolve, Date.now() - 30 * 86_400_000)
    exploration30 = Math.round((m.newArtists / Math.max(1, m.artists)) * 100)
  }

  return {
    window,
    since,
    events: agg.events,
    plays: agg.plays,
    likes: agg.likes,
    exploration,
    exploration30,
    languages: languageWeights.map(([id, weight]) => ({
      id,
      label: languageLabel(id),
      weight,
      share: weight / langTotal,
    })),
    eras: eraWeights.map(([era, weight]) => ({ era, weight, share: weight / eraTotal })),
    artists: artistWeights.map(([key, weight]) => ({
      key,
      name: agg.artistNames[key] || key,
      weight,
      share: weight / artistTotal,
    })),
    hours: agg.byHour,
    peakHour,
    byDay: fillDaily(agg.byDay, since),
    newGenres,
    topGain,
    newArtists,
    recent: ri,
    agg,
  }
}

/**
 * 补齐没有行为的日子（值为 0），让趋势图的横轴按真实日期等距，
 * 而不是把「隔了三天」画成相邻两点。
 */
function fillDaily(days: { day: string; plays: number; likes: number; skips: number }[], since?: number) {
  if (!days.length && !since) return days
  const map = new Map(days.map((d) => [d.day, d]))
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const start = since ? new Date(since) : new Date(today.getTime() - 29 * 86_400_000)
  start.setHours(0, 0, 0, 0)
  const out: { day: string; plays: number; likes: number; skips: number }[] = []
  for (let t = start.getTime(); t <= today.getTime(); t += 86_400_000) {
    const d = new Date(t)
    const key = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
    out.push(map.get(key) || { day: key, plays: 0, likes: 0, skips: 0 })
  }
  return out.length ? out : days
}

/** 窗口内的贴合度与探索比例可核对文本 */
export function windowSummary(insight: WindowInsight): string {
  if (!insight.events) return '该时间窗内还没有行为记录'
  const parts = [
    `${insight.plays} 次播放`,
    `${insight.likes} 次收藏`,
    insight.exploration === null ? '探索比例见近 30 天' : `探索比例 ${insight.exploration}%`,
    `${insight.agg.artists} 位歌手`,
  ]
  if (insight.peakHour !== null) parts.push(`高峰时段 ${insight.peakHour}:00`)
  return parts.join(' · ')
}

/** 语言分布 → 文案 */
export function languageOfTrack(track: Track): string {
  return languageLabel(languageOf(track))
}

/** 特征贡献排序，用于「为什么推荐」展开 */
export function contributionRows(item: ScoredTrack): { key: FeatureKey; label: string; value: number; weight: number }[] {
  const rows: { key: FeatureKey; label: string; value: number; weight: number }[] = []
  for (const [k, v] of Object.entries(item.parts) as [FeatureKey, number][]) {
    rows.push({
      key: k,
      label:
        k === 'longTerm'
          ? '长期兴趣'
          : k === 'acoustic'
            ? '声学相似'
            : k === 'scene'
              ? '当前场景'
              : k === 'recent'
                ? '近期兴趣'
                : k === 'freshness'
                  ? '新鲜度'
                  : '探索价值',
      value: v,
      weight: item.weights?.[k] || 0,
    })
  }
  return rows.sort((a, b) => b.value * b.weight - a.value * a.weight)
}

export { buildReason }
export type { ReasonBasis, ReasonResult }
