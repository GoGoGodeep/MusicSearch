/**
 * 会话级偏好
 * ---------------------------------------------------------------
 * 场景选择与「此刻心情」只作用于当前浏览会话：写入 sessionStorage，
 * 不进入口味档案，也不参与行为学习。关闭标签页即失效，
 * 与持久化的流派 / 歌手 / 歌曲偏好严格分离。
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
  /** 当前会话心情，null 表示未指定 */
  mood: MoodId | null
  /** 首页场景栏选中项 */
  scene: SceneId
  /** 换一批计数，只用于打乱批次种子 */
  reroll: number
  /** 探索控件：熟悉 / 均衡 / 探索 / 随机，只作用于本次会话 */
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

const EXPLORE_MODES: ExploreMode[] = ['familiar', 'balanced', 'explore', 'random']

function sanitize(raw: unknown): SessionState {
  const o = (raw || {}) as Record<string, unknown>
  return {
    mood: MOOD_ORDER.includes(o.mood as MoodId) ? (o.mood as MoodId) : null,
    scene: SCENE_ORDER.includes(o.scene as SceneId) ? (o.scene as SceneId) : 'foryou',
    reroll: Number.isFinite(o.reroll) ? Number(o.reroll) : 0,
    explore: EXPLORE_MODES.includes(o.explore as ExploreMode) ? (o.explore as ExploreMode) : 'balanced',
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

  setScene(scene: SceneId) {
    if (this.state.scene === scene) return
    // 切场景时同步清掉批次，避免沿用上一个场景的扰动种子
    this.commit({ ...this.state, scene, reroll: 0 })
  }

  reroll() {
    this.commit({ ...this.state, reroll: this.state.reroll + 1 })
  }

  setExplore(explore: ExploreMode) {
    if (this.state.explore === explore) return
    // 换探索档位等同换一批，重置批次计数
    this.commit({ ...this.state, explore, reroll: this.state.reroll + 1 })
  }

  reset() {
    this.commit(defaultState())
  }
}

export const sessionStore = new SessionStore()
export const useSession = () => useSyncExternalStore(sessionStore.subscribe, sessionStore.getSnapshot)
