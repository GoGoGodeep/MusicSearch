/**
 * 用户数据：歌单 / 收藏专辑 / 关注歌手 / 下载 / 搜索历史 / 设置
 * 全部存于 localStorage，订阅式更新。
 */
import { useSyncExternalStore } from 'react'
import { idbSet, idbGet, estimateBytes } from './localdb'
import type { Track } from './types'

const KEY = 'echo.user.v1'

export interface Playlist {
  id: string
  name: string
  desc: string
  tracks: Track[]
  createdAt: number
  updatedAt: number
  /** Apple Music 导入：只作为推荐偏好来源，不提供整单播放 */
  imported?: boolean
}

/** 界面标识版本：2 起为浅色 + 玫红主色，用于一次性迁移旧配色 */
const UI_VERSION = 2

export interface Settings {
  theme: 'dark' | 'light' | 'system'
  accent: 'green' | 'magenta'
  quality: 'auto' | 'high' | 'lossless'
  autoplay: boolean
  normalize: boolean
  privateSession: boolean
  dynamicBg: boolean
  displayName: string
  /** 头像 dataURL，空字符串表示使用首字母占位 */
  avatar: string
  /** 侧栏折叠为图标栏（桌面端） */
  rail: boolean
  /** 配色方案版本，升级时用于迁移一次 */
  uiVersion?: number
}

export interface UserState {
  playlists: Playlist[]
  savedAlbums: string[]
  followed: string[]
  downloads: number[]
  history: string[]
  /** 已屏蔽的艺人：推荐链路会整体跳过其作品 */
  blockedArtists: string[]
  settings: Settings
  /** 本机 Apple Music（音乐 App）链接信息 */
  amLink?: { at: number; playlists: number; tracks: number } | null
}

export function defaultSettings(): Settings {
  return {
    theme: 'light',
    accent: 'magenta',
    quality: 'auto',
    autoplay: true,
    normalize: true,
    privateSession: false,
    dynamicBg: true,
    displayName: 'Echo 乐迷',
    avatar: '',
    rail: false,
    uiVersion: UI_VERSION,
  }
}

function defaultState(): UserState {
  return {
    playlists: [],
    savedAlbums: [],
    followed: [],
    downloads: [],
    history: [],
    blockedArtists: [],
    settings: defaultSettings(),
  }
}

function sanitize(parsed: any): UserState {
  if (!parsed || typeof parsed !== 'object') return defaultState()
  const base = defaultState()
  return {
    ...base,
    ...parsed,
    settings: { ...base.settings, ...(parsed.settings || {}) },
    playlists: Array.isArray(parsed.playlists) ? parsed.playlists : [],
    blockedArtists: Array.isArray(parsed.blockedArtists) ? parsed.blockedArtists : [],
  }
}

/** load 时是否执行了配色迁移，构造器据此立即落盘，避免每次启动都覆盖用户选择 */
let migratedUi = false

function load(): UserState {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return defaultState()
    const parsed = JSON.parse(raw)
    const state = sanitize(parsed)
    if (parsed?.settings?.uiVersion !== UI_VERSION) {
      // 旧版本配色（深色 + 经典绿）一次性迁移到新的品牌配色，之后不再强制
      state.settings = { ...state.settings, theme: 'light', accent: 'magenta', uiVersion: UI_VERSION }
      migratedUi = true
    }
    return state
  } catch {
    return defaultState()
  }
}

type Listener = () => void

class UserStore {
  private state: UserState = load()
  private listeners = new Set<Listener>()
  /** 最近一次落盘时间与双写结果，供设置页展示 */
  private lastSavedAt = 0
  private localOk = true
  private mirrorOk = false

  constructor() {
    // 首次进入时先建立一个本地副本，避免「没改过任何东西就没有备份」
    if (!localStorage.getItem(KEY)) {
      this.persist(this.state)
    } else if (migratedUi) {
      this.persist(this.state)
    } else {
      // 已有主副本时，确保镜像与之一致（可能是旧版本留下的数据）
      void idbSet(KEY, this.state).then((done) => {
        this.mirrorOk = done
      })
    }
  }

  getSnapshot = (): UserState => this.state

  subscribe = (fn: Listener): (() => void) => {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  private commit(next: UserState) {
    this.state = next
    this.persist(next)
    this.listeners.forEach((l) => l())
  }

  /**
   * 双写落盘：localStorage 同步写入作为主副本，IndexedDB 异步镜像。
   * localStorage 配额不足时写入失败，镜像成为唯一副本，界面会据此提示。
   */
  private persist(next: UserState) {
    let ok = true
    try {
      localStorage.setItem(KEY, JSON.stringify(next))
    } catch {
      ok = false
    }
    this.localOk = ok
    this.lastSavedAt = Date.now()
    void idbSet(KEY, next).then((done) => {
      // 镜像结果变化时通知一次，让设置页的副本状态及时更新
      if (this.mirrorOk !== done) {
        this.mirrorOk = done
        this.listeners.forEach((l) => l())
      }
    })
  }

  /** 存储健康状态，供设置页展示 */
  storageInfo() {
    return {
      bytes: estimateBytes(this.state),
      lastSavedAt: this.lastSavedAt,
      localOk: this.localOk,
      mirrorOk: this.mirrorOk,
    }
  }

  // ── 歌单 ──────────────────────────────────────────────
  createPlaylist(name: string, desc = '', tracks: Track[] = [], imported = false): Playlist {
    const pl: Playlist = {
      id: 'pl-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      name: name.trim() || '新建歌单',
      desc: desc.trim(),
      tracks,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      imported,
    }
    this.commit({ ...this.state, playlists: [pl, ...this.state.playlists] })
    return pl
  }

  updatePlaylist(id: string, patch: Partial<Pick<Playlist, 'name' | 'desc' | 'tracks'>>) {
    this.commit({
      ...this.state,
      playlists: this.state.playlists.map((p) =>
        p.id === id ? { ...p, ...patch, updatedAt: Date.now() } : p
      ),
    })
  }

  deletePlaylist(id: string) {
    this.commit({ ...this.state, playlists: this.state.playlists.filter((p) => p.id !== id) })
  }

  addToPlaylist(id: string, track: Track): boolean {
    const pl = this.state.playlists.find((p) => p.id === id)
    if (!pl || pl.tracks.some((t) => t.id === track.id)) return false
    this.updatePlaylist(id, { tracks: [...pl.tracks, track] })
    return true
  }

  removeFromPlaylist(id: string, trackId: number) {
    const pl = this.state.playlists.find((p) => p.id === id)
    if (!pl) return
    this.updatePlaylist(id, { tracks: pl.tracks.filter((t) => t.id !== trackId) })
  }

  // ── 收藏专辑 / 关注歌手 / 下载 ────────────────────────
  toggleSavedAlbum(key: string): boolean {
    const has = this.state.savedAlbums.includes(key)
    this.commit({
      ...this.state,
      savedAlbums: has
        ? this.state.savedAlbums.filter((k) => k !== key)
        : [key, ...this.state.savedAlbums],
    })
    return !has
  }

  toggleFollow(name: string): boolean {
    const has = this.state.followed.includes(name)
    this.commit({
      ...this.state,
      followed: has ? this.state.followed.filter((n) => n !== name) : [name, ...this.state.followed],
    })
    return !has
  }

  toggleDownload(track: Track): boolean {
    const has = this.state.downloads.includes(track.id)
    this.commit({
      ...this.state,
      downloads: has
        ? this.state.downloads.filter((id) => id !== track.id)
        : [track.id, ...this.state.downloads],
    })
    return !has
  }

  // ── 推荐规则：屏蔽艺人 ────────────────────────────────
  /** 加入屏蔽名单；同时清理关注与收藏专辑，避免入口互相矛盾 */
  blockArtist(name: string) {
    if (!name || this.state.blockedArtists.includes(name)) return
    this.commit({
      ...this.state,
      blockedArtists: [name, ...this.state.blockedArtists],
      followed: this.state.followed.filter((n) => n !== name),
    })
  }

  unblockArtist(name: string) {
    this.commit({
      ...this.state,
      blockedArtists: this.state.blockedArtists.filter((n) => n !== name),
    })
  }

  // ── 搜索历史 ──────────────────────────────────────────
  addHistory(q: string) {
    const term = q.trim()
    if (!term) return
    // 隐私模式不写搜索历史
    if (this.state.settings.privateSession) return
    this.commit({
      ...this.state,
      history: [term, ...this.state.history.filter((h) => h !== term)].slice(0, 12),
    })
  }

  clearHistory() {
    this.commit({ ...this.state, history: [] })
  }

  // ── 设置 ──────────────────────────────────────────────
  setSettings(patch: Partial<Settings>) {
    this.commit({ ...this.state, settings: { ...this.state.settings, ...patch } })
  }

  /** 数据整体替换（导入 / 数据恢复时使用） */
  replaceState(next: UserState) {
    this.commit(sanitize(next))
  }

  setAmLink(info: UserState['amLink']) {
    this.commit({ ...this.state, amLink: info })
  }
}

export const userStore = new UserStore()
export const useUser = () => useSyncExternalStore(userStore.subscribe, userStore.getSnapshot)

/**
 * 启动恢复：localStorage 为空（被清理或换了浏览器）时，
 * 尝试从 IndexedDB 镜像回填，避免单层存储被清导致整份数据丢失。
 */
export async function hydrateUserStore(): Promise<boolean> {
  try {
    if (localStorage.getItem(KEY)) return false
    const cached = await idbGet<UserState>(KEY)
    if (!cached || typeof cached !== 'object') return false
    userStore.replaceState(cached)
    return true
  } catch {
    return false
  }
}
