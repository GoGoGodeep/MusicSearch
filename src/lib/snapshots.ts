/**
 * 画像快照
 * ---------------------------------------------------------------
 * 快照是「某个时间点、某个算法版本下的画像数值」，用于回答
 * 「我的口味这周变了什么」。三条约束：
 *   1. 只保存真实计算结果，没有记录时返回 null，不补造趋势
 *   2. 每条快照带时间与算法版本，跨版本比较时明确标注
 *   3. 默认只存画像数值，不存身份信息与逐条播放记录
 */
import type { StoredProfile } from './profile'
import type { Catalog } from './catalog'
import type { Track } from './types'
import { describePersona, personaDef } from './personas'
import { aggregateEvents, dayKeyOf } from './behaviour'
import { representativeArtists, representativeTracks, windowInsight } from './reco'
import { userStore } from './userstore'

export const ENGINE_VERSION = 'echo-reco-2.0'
const KEY = 'echo.persona.snap.v1'
const MAX_SNAPSHOTS = 40
const AUTO_INTERVAL_MS = 20 * 3_600_000

export interface PersonaSnapshot {
  at: number
  version: string
  personaId: string
  personaName: string
  personaColor: string
  confidence: number
  initial: boolean
  axes: { e: number; v: number; a: number; d: number }
  genres: { name: string; weight: number }[]
  artists: { name: string; weight: number }[]
  languages: { id: string; label: string; share: number }[]
  eras: { era: string; share: number }[]
  plays: number
  likes: number
  exploration: number
  events: number
  topTrack?: { id: number; t: string; ar: string }
}

export function loadSnapshots(): PersonaSnapshot[] {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return []
    const list = JSON.parse(raw)
    if (!Array.isArray(list)) return []
    return list
      .filter((x) => x && typeof x.at === 'number' && typeof x.personaId === 'string')
      .sort((a, b) => a.at - b.at)
      .slice(-MAX_SNAPSHOTS)
  } catch {
    return []
  }
}

function persist(list: PersonaSnapshot[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list.slice(-MAX_SNAPSHOTS)))
  } catch {
    /* 存储不可用时快照只在本次会话内有效 */
  }
}

/** 由当前档案构建一条快照 */
export function buildSnapshot(profile: StoredProfile, cat: Catalog): PersonaSnapshot {
  const resolve = (id: number) => cat.byId.get(id)
  const persona = describePersona(profile.taste, profile.events.length)
  const insight = windowInsight(profile, resolve, 'all')
  const reps = representativeTracks(profile, cat, 1)
  const artists = representativeArtists(profile, cat, 6)
  // 快照需要可跨时间比较的探索比例：统一取「近 30 天」口径
  const month = aggregateEvents(profile.events, resolve, Date.now() - 30 * 86_400_000)
  const exploration30 = Math.round((month.newArtists / Math.max(1, month.artists)) * 100)
  return {
    at: Date.now(),
    version: ENGINE_VERSION,
    personaId: persona.id,
    personaName: persona.name,
    personaColor: persona.color,
    confidence: persona.confidence,
    initial: persona.initial,
    axes: { e: profile.taste.e, v: profile.taste.v, a: profile.taste.a, d: profile.taste.d },
    genres: Object.entries(profile.taste.genres)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([name, weight]) => ({ name, weight })),
    artists: artists.map((a) => ({ name: a.name, weight: a.weight })),
    languages: insight.languages.slice(0, 5).map((l) => ({ id: l.id, label: l.label, share: l.share })),
    eras: insight.eras.slice(0, 5).map((e) => ({ era: e.era, share: e.share })),
    plays: insight.plays,
    likes: insight.likes,
    exploration: exploration30,
    events: insight.events,
    topTrack: reps[0] ? { id: reps[0].id, t: reps[0].t, ar: reps[0].ar } : undefined,
  }
}

/** 保存快照；同一小时内重复调用只保留最新一条 */
export function saveSnapshot(profile: StoredProfile, cat: Catalog, force = false): PersonaSnapshot | null {
  if (!profile.events.length && !Object.keys(profile.taste.genres).length) return null
  const snap = buildSnapshot(profile, cat)
  const list = loadSnapshots()
  const last = list[list.length - 1]
  // 自动记录时同一小时内合并；用户手动点击「记录当前快照」则强制新增一条
  if (!force && last && snap.at - last.at < 3_600_000) {
    list[list.length - 1] = snap
    persist(list)
    return snap
  }
  persist([...list, snap])
  return snap
}

/** 距上次快照超过 20 小时时自动记录一次，避免每次刷新都写盘 */
export function maybeAutoSnapshot(profile: StoredProfile, cat: Catalog): PersonaSnapshot | null {
  if (!profile.events.length) return null
  // 隐私模式不新增快照（已有快照保留）
  if (userStore.getSnapshot().settings.privateSession) return null
  const list = loadSnapshots()
  const last = list[list.length - 1]
  if (last && Date.now() - last.at < AUTO_INTERVAL_MS) return null
  return saveSnapshot(profile, cat)
}

export interface SnapshotDiff {
  from: PersonaSnapshot
  to: PersonaSnapshot
  newGenres: string[]
  droppedGenres: string[]
  /** 占比变化最大的流派，单位百分点 */
  topGain: { genre: string; delta: number } | null
  newArtists: string[]
  personaChange: { from: string; to: string } | null
  playsDelta: number
  likesDelta: number
  explorationDelta: number
  topTrack?: { t: string; ar: string }
}

/** 比较两条快照；顺序由 at 决定，不依赖版本是否相同 */
export function diffSnapshots(prev: PersonaSnapshot, cur: PersonaSnapshot): SnapshotDiff {
  const prevGenres = new Map(prev.genres.map((g) => [g.name, g.weight]))
  const curGenres = new Map(cur.genres.map((g) => [g.name, g.weight]))
  const newGenres = cur.genres.filter((g) => !prevGenres.has(g.name)).map((g) => g.name)
  const droppedGenres = prev.genres.filter((g) => !curGenres.has(g.name)).map((g) => g.name)

  const prevTotal = [...prevGenres.values()].reduce((s, v) => s + v, 0) || 1
  const curTotal = [...curGenres.values()].reduce((s, v) => s + v, 0) || 1
  const names = new Set([...prevGenres.keys(), ...curGenres.keys()])
  let topGain: SnapshotDiff['topGain'] = null
  for (const name of names) {
    const delta = ((curGenres.get(name) || 0) / curTotal - (prevGenres.get(name) || 0) / prevTotal) * 100
    if (!topGain || Math.abs(delta) > Math.abs(topGain.delta)) topGain = { genre: name, delta: Math.round(delta) }
  }

  const prevArtists = new Set(prev.artists.map((a) => a.name))
  const newArtists = cur.artists.filter((a) => !prevArtists.has(a.name)).map((a) => a.name)

  return {
    from: prev,
    to: cur,
    newGenres,
    droppedGenres,
    topGain: topGain && Math.abs(topGain.delta) >= 1 ? topGain : null,
    newArtists,
    personaChange:
      prev.personaId !== cur.personaId ? { from: prev.personaName, to: cur.personaName } : null,
    playsDelta: cur.plays - prev.plays,
    likesDelta: cur.likes - prev.likes,
    explorationDelta: cur.exploration - prev.exploration,
    topTrack: cur.topTrack ? { t: cur.topTrack.t, ar: cur.topTrack.ar } : undefined,
  }
}

/** 近 7 天代表曲：按事件分值加权最高的一首 */
export function weeklyTrack(profile: StoredProfile, cat: Catalog): Track | null {
  const since = Date.now() - 7 * 86_400_000
  const agg = aggregateEvents(profile.events, (id) => cat.byId.get(id), since)
  const top = agg.topTrackIds[0]
  return top ? cat.byId.get(top.id) || null : null
}

export interface MonthSummary {
  days: number
  plays: number
  likes: number
  newArtists: number
  topGenre: string | null
  topGenreShare: number
  /** 与上一个 30 天相比的变化，单位次 */
  playsDelta: number
  likesDelta: number
  newArtistDelta: number
  activeDays: number
}

/** 月度总结：近 30 天 vs 前 30 天；没有任何记录时返回 null */
export function monthSummary(profile: StoredProfile, cat: Catalog): MonthSummary | null {
  const resolve = (id: number) => cat.byId.get(id)
  const now = Date.now()
  const start = now - 30 * 86_400_000
  const prevStart = now - 60 * 86_400_000
  const cur = aggregateEvents(profile.events, resolve, start)
  if (!cur.events) return null
  const prev = aggregateEvents(
    profile.events.filter((e) => e.at < start),
    resolve,
    prevStart
  )
  const topGenre = Object.entries(cur.byGenre).sort((a, b) => b[1] - a[1])[0]
  const total = Object.values(cur.byGenre).reduce((s, v) => s + v, 0) || 1
  return {
    days: 30,
    plays: cur.plays,
    likes: cur.likes,
    newArtists: cur.newArtists,
    topGenre: topGenre ? topGenre[0] : null,
    topGenreShare: topGenre ? Math.round((topGenre[1] / total) * 100) : 0,
    playsDelta: cur.plays - prev.plays,
    likesDelta: cur.likes - prev.likes,
    newArtistDelta: cur.newArtists - prev.newArtists,
    activeDays: cur.activeDays,
  }
}

/** 快照里的时间标签 */
export function snapshotLabel(at: number): string {
  const d = new Date(at)
  return `${d.getMonth() + 1} 月 ${d.getDate()} 日 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

/** 快照日期键，供测试与去重 */
export function snapshotDay(at: number): string {
  return dayKeyOf(at)
}

export { personaDef }
