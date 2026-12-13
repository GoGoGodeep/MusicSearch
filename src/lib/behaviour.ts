/**
 * 行为权重与行为聚合
 * ---------------------------------------------------------------
 * 本文件是「一次行为值多少分」的唯一配置处，画像学习、推荐降权、
 * 画像页统计与测试脚本都从这里取值，避免同一行为在不同模块出现两种口径。
 *
 * 计分口径（第二轮定义）：
 *   主动收藏 +5 · 加入歌单 +4 · 主动重播 +3 · 主动搜索后播放 +3
 *   试听完成 +1 · 点击相似歌曲 +1 · 5 秒内主动跳过 −2
 *   明确不喜欢 −5（并过滤该曲目） · 屏蔽歌手 强制过滤
 *
 * 三条硬性排除：
 *   1. 自动循环 / 自动续播不算主动重播，也不算跳过
 *   2. 网络失败导致的提前结束不算跳过
 *   3. 30 秒试听结束只算「试听完成」，任何界面不得称其为「整曲听完」
 */

import type { FeatureKey, FeedbackEvent, FeedbackKind, Track } from './types'
import { languageOf } from './languages'
import { artistKey } from './normalize'

/** 一次行为的偏好分值（正负均可） */
export const BEHAVIOUR_POINTS: Record<FeedbackKind, number> = {
  open: 0, // 只记播放次数，偏好由「试听完成」及以上行为提供
  complete: 1,
  like: 5,
  unlike: 0, // 撤销收藏，由 store 回滚状态
  skip: -2,
  replay: 3,
  search: 3,
  playlist: 4,
  similar: 1,
  dislike: -5,
  block: -5,
}

/** 行为的中文名，用于文案与测试报告 */
export const BEHAVIOUR_LABEL: Record<FeedbackKind, string> = {
  open: '开始播放',
  complete: '试听完成',
  like: '主动收藏',
  unlike: '取消收藏',
  skip: '5 秒内跳过',
  replay: '主动重播',
  search: '搜索后播放',
  playlist: '加入歌单',
  similar: '点击相似歌曲',
  dislike: '明确不喜欢',
  block: '屏蔽歌手',
}

/** 这些行为必须由用户主动触发，自动播放不产生分值 */
const ACTIVE_ONLY: FeedbackKind[] = ['replay', 'skip', 'search', 'playlist', 'dislike', 'block']

/** 单曲每小时的正负累计上限，避免连点把画像拉偏 */
export const HOURLY_CAP = 8
export const HOURLY_FLOOR = -10

export interface EventRuntime {
  /** 实际收听毫秒 */
  ms?: number
  /** 是否自动播放（自动续播 / 循环） */
  auto?: boolean
  /** 音频加载或播放失败：不计跳过 */
  networkError?: boolean
}

/**
 * 该事件是否产生偏好分值。返回 0 表示行为被记录（用于统计），但不参与学习。
 */
export function eventPoints(ev: Pick<FeedbackEvent, 'kind' | 'ms' | 'ratio' | 'auto'>, rt: EventRuntime = {}): number {
  const kind = ev.kind
  const base = BEHAVIOUR_POINTS[kind] ?? 0
  const auto = rt.auto ?? ev.auto ?? false

  if (ACTIVE_ONLY.includes(kind) && auto) return 0
  if (kind === 'skip') {
    if (rt.networkError) return 0
    // 5 秒内主动跳过才是负反馈；拿了 ms 就用真实时长，旧事件退回进度比例
    if (typeof rt.ms === 'number') return rt.ms < 5000 ? base : 0
    if (typeof ev.ms === 'number') return ev.ms < 5000 ? base : 0
    return ev.ratio > 0.03 && ev.ratio < 0.18 ? base : 0
  }
  if (kind === 'complete') {
    // 试听片段播完；不是「整曲听完」
    return ev.ratio >= 0.95 || rt.ms === undefined ? base : 0
  }
  return base
}

/** 去重：同曲同行为在窗口内只记一次（连点收藏不会叠加） */
export function isDuplicate(events: FeedbackEvent[], ev: FeedbackEvent, windowMs = 60_000): boolean {
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i]
    if (ev.at - e.at > windowMs) break
    if (e.trackId === ev.trackId && e.kind === ev.kind) return true
  }
  return false
}

/** 该曲目在过去一小时已经累计的分值 */
export function hourlyPoints(events: FeedbackEvent[], trackId: number, now = Date.now(), windowMs = 3_600_000): number {
  let sum = 0
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i]
    if (now - e.at > windowMs) break
    if (e.trackId !== trackId) continue
    sum += eventPoints(e, { ms: e.ms, auto: e.auto })
  }
  return sum
}

/**
 * 实际生效的分值：在去重与小时上限之后。
 * 超出上限时按剩余额度缩放，而不是整次丢弃（一次收藏仍能留下部分影响）。
 */
export function effectivePoints(events: FeedbackEvent[], ev: FeedbackEvent, rt: EventRuntime = {}): number {
  const base = eventPoints(ev, rt)
  if (!base) return 0
  if (isDuplicate(events, ev)) return 0
  const used = hourlyPoints(events, ev.trackId, ev.at)
  if (base > 0 && used >= HOURLY_CAP) return 0
  if (base < 0 && used <= HOURLY_FLOOR) return 0
  if (base > 0) return Math.min(base, HOURLY_CAP - used)
  return -Math.min(-base, used - HOURLY_FLOOR)
}

// ── 短期兴趣 ────────────────────────────────────────────────────────

export interface RecentInterest {
  /** 近 14 天加权听感中心；证据不足时为 null */
  center: { e: number; v: number; a: number; d: number } | null
  genres: Record<string, number>
  tags: Record<string, number>
  artists: Record<string, number>
  languages: Record<string, number>
  /** 0..1，证据量归一后的强度 */
  strength: number
  /** 进入统计的事件数 */
  events: number
  /** 覆盖的曲目数 */
  tracks: number
}

const HALF_LIFE_H = 72
const RECENT_WINDOW_DAYS = 14

export function decadeOfYear(year: number): string {
  if (!year) return '0'
  return String(Math.floor(year / 10) * 10)
}

/** 时间衰减权重：72 小时半衰期 */
export function decay(at: number, now = Date.now(), halfLifeHours = HALF_LIFE_H): number {
  const hours = Math.max(0, (now - at) / 3_600_000)
  return Math.pow(0.5, hours / halfLifeHours)
}

/**
 * 近期兴趣：只取最近 14 天、带时间衰减的正向行为，
 * 用来让「刚才在听什么」影响下一批推荐，而不改写长期画像。
 */
export function recentInterest(
  events: FeedbackEvent[],
  resolve: (id: number) => Track | undefined,
  now = Date.now(),
  opts: { windowDays?: number; halfLifeHours?: number } = {}
): RecentInterest {
  const windowMs = (opts.windowDays ?? RECENT_WINDOW_DAYS) * 86_400_000
  const empty: RecentInterest = {
    center: null,
    genres: {},
    tags: {},
    artists: {},
    languages: {},
    strength: 0,
    events: 0,
    tracks: 0,
  }
  let sw = 0
  let e = 0
  let v = 0
  let a = 0
  let d = 0
  const genres: Record<string, number> = {}
  const tags: Record<string, number> = {}
  const artists: Record<string, number> = {}
  const languages: Record<string, number> = {}
  const seen = new Set<number>()

  for (const ev of events) {
    const age = now - ev.at
    if (age > windowMs) continue
    const pts = eventPoints(ev, { ms: ev.ms, auto: ev.auto })
    if (pts <= 0) continue
    const t = resolve(ev.trackId)
    if (!t) continue
    const w = pts * decay(ev.at, now, opts.halfLifeHours ?? HALF_LIFE_H)
    if (w <= 0) continue
    empty.events++
    seen.add(t.id)
    sw += w
    e += t.e * w
    v += t.v * w
    a += t.a * w
    d += t.d * w
    const g = t.cg || t.g
    if (g) genres[g] = (genres[g] || 0) + w
    for (const tag of t.tags) tags[tag] = (tags[tag] || 0) + w * 0.6
    artists[t.ar] = (artists[t.ar] || 0) + w
    const lang = languageOf(t)
    languages[lang] = (languages[lang] || 0) + w
  }

  empty.tracks = seen.size
  if (sw <= 0) return empty

  const norm = (map: Record<string, number>) => {
    const max = Math.max(...Object.values(map), 0)
    if (max <= 0) return {}
    const out: Record<string, number> = {}
    for (const [k, val] of Object.entries(map)) out[k] = Math.round((val / max) * 1000) / 1000
    return out
  }

  return {
    center: { e: e / sw, v: v / sw, a: a / sw, d: d / sw },
    genres: norm(genres),
    tags: norm(tags),
    artists: norm(artists),
    languages: norm(languages),
    strength: Math.min(1, sw / 8),
    events: empty.events,
    tracks: seen.size,
  }
}

// ── 行为聚合（画像页与验收报告共用） ───────────────────────────────

export interface BehaviourAggregate {
  events: number
  plays: number
  completes: number
  skips: number
  likes: number
  dislikes: number
  playlists: number
  replays: number
  searches: number
  similar: number
  /** 实际试听时长（秒，来自事件的 ms 字段） */
  listenedSeconds: number
  activeDays: number
  /** 首次出现的艺人数（相对更早的记录） */
  newArtists: number
  artists: number
  byGenre: Record<string, number>
  /** 键为归一化歌手键，展示名见 artistNames */
  byArtist: Record<string, number>
  artistNames: Record<string, string>
  byLanguage: Record<string, number>
  byEra: Record<string, number>
  byHour: number[]
  byDay: { day: string; plays: number; likes: number; skips: number }[]
  topTrackIds: { id: number; weight: number }[]
}

const pad = (n: number) => String(n).padStart(2, '0')
export function dayKeyOf(at: number): string {
  const d = new Date(at)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/**
 * 聚合一段时间的真实行为。
 * @param since 起点的毫秒时间戳；不传表示全部时间
 */
export function aggregateEvents(
  events: FeedbackEvent[],
  resolve: (id: number) => Track | undefined,
  since?: number
): BehaviourAggregate {
  const inWindow = events.filter((e) => (since ? e.at >= since : true))
  const before = since ? events.filter((e) => e.at < since) : []
  const earlierArtists = new Set<string>()
  for (const e of before) {
    const t = resolve(e.trackId)
    if (t) earlierArtists.add(artistKey(t.ar) || t.ar)
  }

  const agg: BehaviourAggregate = {
    events: inWindow.length,
    plays: 0,
    completes: 0,
    skips: 0,
    likes: 0,
    dislikes: 0,
    playlists: 0,
    replays: 0,
    searches: 0,
    similar: 0,
    listenedSeconds: 0,
    activeDays: 0,
    newArtists: 0,
    artists: 0,
    byGenre: {},
    byArtist: {},
    artistNames: {},
    byLanguage: {},
    byEra: {},
    byHour: Array.from({ length: 24 }, () => 0),
    byDay: [],
    topTrackIds: [],
  }

  const artists = new Set<string>()
  const artistLabel = new Map<string, string>()
  const days = new Set<string>()
  const dayMap = new Map<string, { plays: number; likes: number; skips: number }>()
  const trackWeight = new Map<number, number>()

  for (const ev of inWindow) {
    const t = resolve(ev.trackId)
    const day = dayKeyOf(ev.at)
    days.add(day)
    const drec = dayMap.get(day) || { plays: 0, likes: 0, skips: 0 }
    const hour = new Date(ev.at).getHours()

    if (ev.kind === 'open') {
      agg.plays++
      drec.plays++
      agg.byHour[hour]++
    }
    if (ev.kind === 'replay') {
      agg.replays++
      agg.plays++
      drec.plays++
      agg.byHour[hour]++
    }
    if (ev.kind === 'complete') agg.completes++
    if (ev.kind === 'skip') {
      agg.skips++
      drec.skips++
    }
    if (ev.kind === 'like') {
      agg.likes++
      drec.likes++
    }
    if (ev.kind === 'dislike') agg.dislikes++
    if (ev.kind === 'playlist') agg.playlists++
    if (ev.kind === 'search') agg.searches++
    if (ev.kind === 'similar') agg.similar++
    if (ev.ms) agg.listenedSeconds += ev.ms / 1000

    if (!t) continue
    const ak = artistKey(t.ar) || t.ar
    artists.add(ak)
    if (!artistLabel.has(ak)) artistLabel.set(ak, t.ar)
    const pts = Math.max(0, eventPoints(ev, { ms: ev.ms, auto: ev.auto }))
    if (pts > 0) {
      const g = t.cg || t.g
      if (g) agg.byGenre[g] = (agg.byGenre[g] || 0) + pts
      agg.byArtist[ak] = (agg.byArtist[ak] || 0) + pts
      const lang = languageOf(t)
      agg.byLanguage[lang] = (agg.byLanguage[lang] || 0) + pts
      const dec = decadeOfYear(t.y)
      if (dec !== '0') agg.byEra[dec] = (agg.byEra[dec] || 0) + pts
      trackWeight.set(t.id, (trackWeight.get(t.id) || 0) + pts)
    }
    dayMap.set(day, drec)
  }

  agg.activeDays = days.size
  agg.artists = artists.size
  agg.artistNames = Object.fromEntries(artistLabel)
  for (const a of artists) if (!earlierArtists.has(a)) agg.newArtists++
  agg.byDay = [...dayMap.entries()]
    .map(([day, v]) => ({ day, ...v }))
    .sort((a, b) => (a.day < b.day ? -1 : 1))
  agg.topTrackIds = [...trackWeight.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)
    .map(([id, weight]) => ({ id, weight }))

  return agg
}

// ── 特征缺失判定 ────────────────────────────────────────────────────

/** 曲目是否带有可用的四轴听感坐标（全为 0 视为缺失，避免把默认值当事实） */
export function hasAcoustics(t: Partial<Track> | undefined | null): boolean {
  if (!t) return false
  const axes = [t.e, t.v, t.a, t.d]
  if (axes.some((x) => typeof x !== 'number' || !Number.isFinite(x))) return false
  return axes.some((x) => (x as number) > 0.001)
}

/** 特征显示名，用于「为什么推荐」展开 */
export const FEATURE_LABEL: Record<FeatureKey, string> = {
  longTerm: '长期偏好',
  acoustic: '声学相似',
  scene: '当前场景',
  recent: '近期兴趣',
  freshness: '新鲜度',
  exploration: '探索价值',
}
