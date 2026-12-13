/**
 * 会话级偏好
 * ---------------------------------------------------------------
 * 首页只保留「为你推荐」一个入口，场景栏、探索档位与「此刻心情」控件都已移除。
 * 这里保留 store 与字段是为了兼容旧 sessionStorage 与隐私模式快照，
 * 实际生效的只有 reroll（换一批）：切换批次不写入口味档案。
 */
import { useSyncExternalStore } from 'react'
import type { ExploreMode } from './engine'

export type SceneId = 'foryou' | 'focus' | 'night' | 'commute' | 'workout' | 'relax' | 'shuffle'

export type MoodId =
  | 'calm'
  | 'focus'
  | 'relax'
  | 'warm'
  | 'melancholy'
  | 'energetic'
  | 'dreamy'
  | 'groove'

export interface SessionState {
  /** 已移除控件，固定 null（保留字段兼容旧档案） */
  mood: MoodId | null
  /** 已移除控件，固定 foryou（保留字段兼容旧档案） */
  scene: SceneId
  /** 换一批计数，只用于打乱批次种子 */
  reroll: number
  /** 已移除控件，固定 balanced（保留字段兼容旧档案） */
  explore: ExploreMode
}

const KEY = 'echo.session.v1'

export const MOOD_ORDER: MoodId[] = [
  'calm',
  'focus',
  'relax',
  'warm',
  'melancholy',
  'energetic',
  'dreamy',
  'groove',
]

export const SCENE_ORDER: SceneId[] = [
  'foryou',
  'focus',
  'night',
  'commute',
  'workout',
  'relax',
  'shuffle',
]

const defaultState = (): SessionState => ({ mood: null, scene: 'foryou', reroll: 0, explore: 'balanced' })

/** 旧档案里可能残留场景 / 心情 / 探索档位，读档时一律归零，避免出现无法再改回来的状态 */
function sanitize(raw: unknown): SessionState {
  const o = (raw || {}) as Record<string, unknown>
  return {
    mood: null,
    scene: 'foryou',
    reroll: Number.isFinite(o.reroll) ? Number(o.reroll) : 0,
    explore: 'balanced',
  }
}

function load(): SessionState {
  try {
    const raw = sessionStorage.getItem(KEY)
    if (!raw) return defaultState()
    return sanitize(JSON.parse(raw))
  } catch {
    return defaultState()
  }
}

type Listener = () => void

class SessionStore {
  private state: SessionState = load()
  private listeners = new Set<Listener>()

  getSnapshot = (): SessionState => this.state

  subscribe = (fn: Listener): (() => void) => {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  private commit(next: SessionState) {
    this.state = next
    try {
      sessionStorage.setItem(KEY, JSON.stringify(next))
    } catch {
      /* 隐私模式下写不进去时保持内存态即可 */
    }
    this.listeners.forEach((l) => l())
  }

  setMood(mood: MoodId | null) {
    if (this.state.mood === mood) return
    this.commit({ ...this.state, mood })
  }

  /** 已移除场景栏：仍保留方法签名，避免旧调用点报错，但不再改变批次 */
  setScene(scene: SceneId) {
    if (this.state.scene === scene) return
    this.commit({ ...this.state, scene: 'foryou' })
  }

  reroll() {
    this.commit({ ...this.state, reroll: this.state.reroll + 1 })
  }

  /** 已移除探索档位：保留方法以免旧调用点报错，档位固定 balanced */
  setExplore(explore: ExploreMode) {
    if (this.state.explore === explore) return
    this.commit({ ...this.state, explore: 'balanced' })
  }

  reset() {
    this.commit(defaultState())
  }
}

export const sessionStore = new SessionStore()
export const useSession = () => useSyncExternalStore(sessionStore.subscribe, sessionStore.getSnapshot)
