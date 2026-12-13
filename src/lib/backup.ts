/**
 * 数据备份（统一导出 / 导入）
 * ---------------------------------------------------------------
 * 一个文件同时包含口味档案与用户数据，带格式标识与版本号。
 * - 导出会剔除令牌与外部凭据（桥接地址 / 令牌、Apple Music 链接状态、头像 dataURL）。
 * - 导入先校验格式、版本与引用关系，再给出冲突预览；支持「合并」与「替换」。
 * - 合并按 id / 歌单 id 去重，同名歌单会列出但不覆盖。
 * - 任何写入失败都会回滚到导入前的快照。
 * - 兼容旧版「只有口味档案」的 JSON（version 2 且无 format 字段）。
 */
import type { StoredProfile } from './profile'
import { profileStore } from './profile'
import type { Playlist, UserState } from './userstore'
import { defaultSettings, userStore } from './userstore'
import type { Track } from './types'

export const BACKUP_FORMAT = 'echo.backup'
export const BACKUP_VERSION = 2

export interface BackupBundle {
  format: typeof BACKUP_FORMAT
  version: number
  exportedAt: string
  app: { uiVersion?: number }
  profile: StoredProfile
  user: {
    playlists: Playlist[]
    savedAlbums: string[]
    followed: string[]
    blockedArtists: string[]
    history: string[]
    settings: UserState['settings']
  }
}

function sanitizeTracks(list: unknown): Track[] {
  if (!Array.isArray(list)) return []
  return list.filter(
    (t): t is Track =>
      !!t && typeof t === 'object' && typeof (t as Track).id === 'number' && typeof (t as Track).t === 'string'
  )
}

function sanitizePlaylists(list: unknown): Playlist[] {
  if (!Array.isArray(list)) return []
  return list
    .filter((p): p is Playlist => !!p && typeof p === 'object' && typeof (p as Playlist).id === 'string')
    .map((p) => ({
      ...p,
      name: String(p.name || '未命名歌单').slice(0, 60),
      desc: String(p.desc || '').slice(0, 300),
      tracks: sanitizeTracks(p.tracks),
      createdAt: Number(p.createdAt) || Date.now(),
      updatedAt: Number(p.updatedAt) || Date.now(),
    }))
}

/** 导出：刻意剔除令牌类与设备相关字段 */
export function buildBundle(): BackupBundle {
  const profile = profileStore.getSnapshot()
  const user = userStore.getSnapshot()
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    app: { uiVersion: user.settings.uiVersion },
    profile,
    user: {
      playlists: user.playlists,
      savedAlbums: user.savedAlbums,
      followed: user.followed,
      blockedArtists: user.blockedArtists,
      history: user.history,
      // 头像（dataURL）与 Apple Music 链接属于设备本地状态，不进备份
      settings: { ...user.settings, avatar: '' },
    },
  }
}

export function exportBundle(): string {
  return JSON.stringify(buildBundle(), null, 2)
}

export interface BundleStats {
  liked: number
  disliked: number
  events: number
  playlists: number
  savedAlbums: number
  followed: number
  blocked: number
  history: number
  onboarded: boolean
  profileUpdatedAt: number
}

export interface BundleInspection {
  ok: boolean
  error?: string
  bundle?: BackupBundle
  /** 兼容旧档案时只含 profile */
  legacy?: boolean
  warnings: string[]
  stats?: BundleStats
  conflicts?: {
    sameNamePlaylists: string[]
    likedOverlap: number
    followedOverlap: number
    playlistTrackOverlap: number
  }
}

function isProfileShape(v: unknown): v is StoredProfile {
  if (!v || typeof v !== 'object') return false
  const o = v as Record<string, unknown>
  return o.version === 2 && typeof o.taste === 'object' && Array.isArray(o.liked)
}

function statsOf(b: BackupBundle): BundleStats {
  return {
    liked: b.profile.liked.length,
    disliked: b.profile.disliked.length,
    events: b.profile.events.length,
    playlists: b.user.playlists.length,
    savedAlbums: b.user.savedAlbums.length,
    followed: b.user.followed.length,
    blocked: b.user.blockedArtists.length,
    history: b.user.history.length,
    onboarded: Boolean(b.profile.onboarded),
    profileUpdatedAt: Number(b.profile.updatedAt) || 0,
  }
}

export function inspectBundle(text: string): BundleInspection {
  const warnings: string[] = []
  let parsed: any
  try {
    parsed = JSON.parse(text)
  } catch {
    return { ok: false, error: '不是合法的 JSON 文件', warnings }
  }
  if (!parsed || typeof parsed !== 'object') return { ok: false, error: '文件内容为空或结构不正确', warnings }

  // 旧版：只有口味档案
  if (!parsed.format && isProfileShape(parsed)) {
    const bundle: BackupBundle = {
      format: BACKUP_FORMAT,
      version: 2,
      exportedAt: new Date().toISOString(),
      app: {},
      profile: parsed as StoredProfile,
      user: {
        playlists: [],
        savedAlbums: [],
        followed: [],
        blockedArtists: [],
        history: [],
        settings: defaultSettings(),
      },
    }
    warnings.push('这是旧版「仅口味档案」的备份，导入时只恢复画像与收藏，歌单与本机设置保持不变。')
    const stats = statsOf(bundle)
    return { ok: true, bundle, legacy: true, warnings, stats, conflicts: computeConflicts(bundle) }
  }

  if (parsed.format !== BACKUP_FORMAT) return { ok: false, error: '不是 Echo 的备份文件（缺少 format 标识）', warnings }
  if (typeof parsed.version !== 'number') return { ok: false, error: '备份缺少版本号，无法确认兼容性', warnings }
  if (parsed.version > BACKUP_VERSION) {
    return { ok: false, error: `备份版本 ${parsed.version} 高于当前支持的 ${BACKUP_VERSION}，请升级应用后再导入`, warnings }
  }
  if (!isProfileShape(parsed.profile)) return { ok: false, error: '备份里的画像档案结构不正确', warnings }

  const u = parsed.user || {}
  const bundle: BackupBundle = {
    format: BACKUP_FORMAT,
    version: parsed.version,
    exportedAt: String(parsed.exportedAt || ''),
    app: parsed.app || {},
    profile: parsed.profile as StoredProfile,
    user: {
      playlists: sanitizePlaylists(u.playlists),
      savedAlbums: Array.isArray(u.savedAlbums) ? u.savedAlbums.filter((x: unknown) => typeof x === 'string') : [],
      followed: Array.isArray(u.followed) ? u.followed.filter((x: unknown) => typeof x === 'string') : [],
      blockedArtists: Array.isArray(u.blockedArtists) ? u.blockedArtists.filter((x: unknown) => typeof x === 'string') : [],
      history: Array.isArray(u.history) ? u.history.filter((x: unknown) => typeof x === 'string') : [],
      settings: { ...defaultSettings(), ...(u.settings || {}) },
    },
  }

  if (parsed.version < BACKUP_VERSION) warnings.push(`备份为 v${parsed.version}，已按 v${BACKUP_VERSION} 结构补齐缺失字段。`)
  if (!bundle.exportedAt) warnings.push('备份缺少导出时间，无法判断新旧；合并时以本机数据为主。')
  const badTracks = bundle.user.playlists.reduce((n, p) => n + (Array.isArray(p.tracks) ? 0 : 1), 0)
  if (badTracks) warnings.push(`有 ${badTracks} 个歌单的曲目结构异常，已按空歌单导入。`)
  if (bundle.profile.liked.length && !bundle.profile.likedTracks?.length) {
    warnings.push('备份中的收藏只有曲目 id，收藏页可能缺少封面，补齐需要重新搜索一次。')
  }
  const stats = statsOf(bundle)
  return { ok: true, bundle, warnings, stats, conflicts: computeConflicts(bundle) }
}

function computeConflicts(b: BackupBundle): BundleInspection['conflicts'] {
  const me = userStore.getSnapshot()
  const prof = profileStore.getSnapshot()
  const myPlaylistNames = new Set(me.playlists.map((p) => p.name.trim()))
  const sameNamePlaylists = b.user.playlists.map((p) => p.name.trim()).filter((n) => myPlaylistNames.has(n))
  const likedOverlap = b.profile.liked.filter((id) => prof.liked.includes(id)).length
  const followedOverlap = b.user.followed.filter((a) => me.followed.includes(a)).length
  const myTrackIds = new Set(me.playlists.flatMap((p) => p.tracks.map((t) => t.id)))
  const playlistTrackOverlap = b.user.playlists.reduce(
    (n, p) => n + p.tracks.filter((t) => myTrackIds.has(t.id)).length,
    0
  )
  return {
    sameNamePlaylists: [...new Set(sameNamePlaylists)].slice(0, 8),
    likedOverlap,
    followedOverlap,
    playlistTrackOverlap,
  }
}

export type ImportMode = 'merge' | 'replace'

export interface ImportResult {
  ok: boolean
  error?: string
  applied: string[]
  /** 回滚是否成功，失败时用户必须知道 */
  rolledBack?: boolean
}

function mergeUnique<T>(a: T[], b: T[]): T[] {
  return [...a, ...b.filter((x) => !a.includes(x))]
}

function mergePlaylists(mine: Playlist[], theirs: Playlist[]): Playlist[] {
  const byId = new Map(mine.map((p) => [p.id, p]))
  for (const p of theirs) {
    const same = byId.get(p.id)
    if (!same) {
      byId.set(p.id, p)
      continue
    }
    const ids = new Set(same.tracks.map((t) => t.id))
    const extra = p.tracks.filter((t) => !ids.has(t.id))
    if (extra.length) byId.set(p.id, { ...same, tracks: [...same.tracks, ...extra], updatedAt: Date.now() })
  }
  return [...byId.values()]
}

export function applyBundle(bundle: BackupBundle, mode: ImportMode): ImportResult {
  const prevProfile = profileStore.getSnapshot()
  const prevUser = userStore.getSnapshot()
  const applied: string[] = []
  try {
    if (mode === 'replace') {
      const ok = profileStore.replaceState(bundle.profile)
      if (!ok) throw new Error('画像档案结构不正确')
      userStore.replaceState({
        ...prevUser,
        playlists: bundle.user.playlists,
        savedAlbums: bundle.user.savedAlbums,
        followed: bundle.user.followed,
        blockedArtists: bundle.user.blockedArtists,
        history: bundle.user.history,
        settings: { ...prevUser.settings, ...bundle.user.settings, avatar: prevUser.settings.avatar },
      })
      applied.push('已替换为本机数据（头像与设备连接保留）')
    } else {
      const p = bundle.profile
      const eventsById = new Map(prevProfile.events.map((e) => [e.id, e]))
      for (const e of p.events) if (!eventsById.has(e.id)) eventsById.set(e.id, e)
      const events = [...eventsById.values()].sort((a, b) => a.at - b.at).slice(-600)
      const likedTracks = [...(prevProfile.likedTracks || [])]
      for (const t of p.likedTracks || []) if (!likedTracks.some((x) => x.id === t.id)) likedTracks.push(t)
      const playCount = { ...prevProfile.playCount }
      for (const [k, v] of Object.entries(p.playCount || {})) playCount[k] = Math.max(playCount[k] || 0, Number(v) || 0)

      const merged: StoredProfile = {
        ...prevProfile,
        // 口味中心不做加权平均（两种画像的样本口径不同），保留记录更多的一方
        taste: p.events.length > prevProfile.events.length ? p.taste : prevProfile.taste,
        prefs: prevProfile.prefs || p.prefs || null,
        liked: mergeUnique(prevProfile.liked, p.liked),
        disliked: mergeUnique(prevProfile.disliked, p.disliked),
        playCount,
        events,
        recent: mergeUnique(prevProfile.recent, p.recent).slice(0, 40),
        likedTracks: likedTracks.slice(0, 400),
        seedPrefs: prevProfile.seedPrefs,
        seeds: prevProfile.seeds,
        onboarded: prevProfile.onboarded || p.onboarded,
        softDown: {
          genres: { ...p.softDown.genres, ...prevProfile.softDown.genres },
          artists: { ...p.softDown.artists, ...prevProfile.softDown.artists },
          tags: { ...p.softDown.tags, ...prevProfile.softDown.tags },
          at: Math.max(p.softDown.at, prevProfile.softDown.at),
        },
      }
      const ok = profileStore.replaceState(merged)
      if (!ok) throw new Error('合并后的画像结构不正确')

      userStore.replaceState({
        ...prevUser,
        playlists: mergePlaylists(prevUser.playlists, bundle.user.playlists),
        savedAlbums: mergeUnique(prevUser.savedAlbums, bundle.user.savedAlbums),
        followed: mergeUnique(prevUser.followed, bundle.user.followed),
        blockedArtists: mergeUnique(prevUser.blockedArtists, bundle.user.blockedArtists),
        history: mergeUnique(bundle.user.history, prevUser.history).slice(0, 12),
        settings: prevUser.settings,
      })
      applied.push('已合并画像与行为记录（按事件 id 去重）')
      applied.push('已合并歌单（同 id 合并曲目，同名不同 id 保留两份）')
      applied.push('收藏、关注、屏蔽与搜索历史已取并集')
    }
    return { ok: true, applied }
  } catch (e: any) {
    // 回滚：两层存储都恢复到导入前
    let rolledBack = false
    try {
      profileStore.replaceState(prevProfile)
      userStore.replaceState(prevUser)
      rolledBack = true
    } catch {
      rolledBack = false
    }
    return { ok: false, error: e?.message || '导入失败', applied, rolledBack }
  }
}

/** 供 QA 与调试使用的显式入口，不隐藏破坏性操作 */
export const backupApi = { buildBundle, exportBundle, inspectBundle, applyBundle }
