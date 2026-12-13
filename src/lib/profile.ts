/**
 * 本地口味档案
 * ---------------------------------------------------------------
 * 全部状态存于 localStorage，跨会话累积学习，
 * 不做任何服务端上报。导出/导入用 JSON，便于换设备迁移。
 */

import type { TasteVector, FeedbackEvent, Track, FeedbackKind } from './types'
import { emptyTaste, applyFeedback, finalizeTaste } from './engine'
import { idbSet, idbGet } from './localdb'

const KEY = 'echo.profile.v2'
const MAX_EVENTS = 400
const MAX_RECENT = 40

export interface StoredProfile {
  version: 2
  taste: TasteVector
  liked: number[]
  disliked: number[]
  playCount: Record<string, number>
  events: FeedbackEvent[]
  recent: number[]
  /** 收藏曲目的完整快照，保证搜索结果与曲库外曲目也能在收藏页显示 */
  likedTracks: Track[]
  onboarded: boolean
  createdAt: number
  updatedAt: number
  /** 用户冷启动时选择的流派与氛围，用于画像页回显 */
  seeds: { genres: string[]; moods: string[] }
}

export function defaultProfile(): StoredProfile {
  return {
    version: 2,
    taste: emptyTaste(),
    liked: [],
    disliked: [],
    playCount: {},
    events: [],
    recent: [],
    likedTracks: [],
    onboarded: false,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    seeds: { genres: [], moods: [] },
  }
}

function isProfile(v: unknown): v is StoredProfile {
  if (!v || typeof v !== 'object') return false
  const o = v as Record<string, unknown>
  return o.version === 2 && typeof o.taste === 'object' && Array.isArray(o.liked)
}

export function loadProfile(): StoredProfile {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return defaultProfile()
    const parsed = JSON.parse(raw)
    if (!isProfile(parsed)) return defaultProfile()
    // 补齐可能缺失的字段，兼容早期版本
    return {
      ...defaultProfile(),
      ...parsed,
      taste: finalizeTaste({ ...emptyTaste(), ...parsed.taste }),
      seeds: parsed.seeds || { genres: [], moods: [] },
    }
  } catch {
    return defaultProfile()
  }
}

export function saveProfile(p: StoredProfile) {
  const payload = { ...p, updatedAt: Date.now() }
  try {
    localStorage.setItem(KEY, JSON.stringify(payload))
  } catch {
    /* 配额不足时由 IndexedDB 镜像兜底 */
  }
  void idbSet(KEY, payload)
}

/**
 * 启动恢复：localStorage 为空时从 IndexedDB 镜像回填口味档案
 */
export async function hydrateProfile(): Promise<boolean> {
  try {
    if (localStorage.getItem(KEY)) return false
    const cached = await idbGet<StoredProfile>(KEY)
    if (!isProfile(cached)) return false
    profileStore.importJSON(JSON.stringify(cached))
    return true
  } catch {
    return false
  }
}

/** 订阅式存储：组件通过 useProfile 读取，写入后统一通知 */
type Listener = () => void

class ProfileStore {
  private state: StoredProfile
  private listeners = new Set<Listener>()

  constructor() {
    this.state = loadProfile()
  }

  getSnapshot = (): StoredProfile => this.state

  subscribe = (fn: Listener): (() => void) => {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  private commit(next: StoredProfile) {
    this.state = next
    saveProfile(next)
    this.listeners.forEach((l) => l())
  }

  completeOnboarding(genres: string[], moods: string[], taste: TasteVector) {
    this.commit({
      ...this.state,
      taste,
      seeds: { genres, moods },
      onboarded: true,
    })
  }

  /** 记录行为并更新口味，返回是否产生了向量变化 */
  feedback(track: Track, kind: FeedbackKind, ratio = 1) {
    const s = this.state
    const liked = new Set(s.liked)
    const disliked = new Set(s.disliked)
    const playCount = { ...s.playCount }
    const recent = s.recent

    if (kind === 'like') {
      liked.add(track.id)
      disliked.delete(track.id)
    } else if (kind === 'unlike') {
      liked.delete(track.id)
    } else if (kind === 'dislike') {
      disliked.add(track.id)
      liked.delete(track.id)
    }

    // 收藏列表保存完整快照，避免曲库更新后条目丢失
    let likedTracks = s.likedTracks || []
    if (kind === 'like') {
      if (!likedTracks.some((t) => t.id === track.id)) likedTracks = [track, ...likedTracks]
    } else if (kind === 'unlike' || kind === 'dislike') {
      likedTracks = likedTracks.filter((t) => t.id !== track.id)
    }

    if (kind === 'complete' || kind === 'open' || kind === 'replay') {
      playCount[track.id] = (playCount[track.id] || 0) + 1
    }

    const nextRecent =
      kind === 'open' || kind === 'complete'
        ? [track.id, ...recent.filter((id) => id !== track.id)].slice(0, MAX_RECENT)
        : recent

    const events = [...s.events, { kind, trackId: track.id, ratio, at: Date.now() }].slice(-MAX_EVENTS)

    // 收藏与「不喜欢」是唯一能修正已发生学习的事件，需要重建口径
    const taste = applyFeedback(s.taste, track, kind, s.events.length)

    this.commit({
      ...s,
      taste,
      liked: [...liked],
      disliked: [...disliked],
      playCount,
      events,
      recent: nextRecent,
      likedTracks,
    })
  }

  /** 收藏切换，返回新的收藏状态 */
  toggleLike(track: Track): boolean {
    const isLiked = this.state.liked.includes(track.id)
    this.feedback(track, isLiked ? 'unlike' : 'like', 1)
    return !isLiked
  }

  /** 用户手动微调口味权重（画像页的调节旋钮） */
  patchTaste(patch: Partial<Pick<TasteVector, 'novelty' | 'mainstream' | 'spread'>>) {
    this.commit({ ...this.state, taste: finalizeTaste({ ...this.state.taste, ...patch }) })
  }

  reset() {
    this.commit(defaultProfile())
  }

  /** 数据整体替换（导入 / 数据恢复时使用），格式不合法则忽略 */
  replaceState(p: StoredProfile): boolean {
    if (!isProfile(p)) return false
    this.commit({
      ...defaultProfile(),
      ...p,
      taste: finalizeTaste({ ...emptyTaste(), ...p.taste }),
      seeds: p.seeds || { genres: [], moods: [] },
      updatedAt: Date.now(),
    })
    return true
  }

  exportJSON(): string {
    return JSON.stringify(this.state, null, 2)
  }

  importJSON(text: string) {
    const parsed = JSON.parse(text)
    if (!isProfile(parsed)) throw new Error('档案格式不正确')
    this.commit({ ...parsed, updatedAt: Date.now() })
  }
}

export const profileStore = new ProfileStore()
