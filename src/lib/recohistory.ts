/**
 * 推荐历史（本机）
 * ---------------------------------------------------------------
 * 只记录「哪一次推荐给了哪些曲目」，用于设置页回看，不做画像学习。
 * - 隐私模式下不写入；已有历史也不会在隐私会话里被补写。
 * - 最多保留 40 批，每条只存曲目 id 与展示用的少量元信息。
 */
import { useSyncExternalStore } from 'react'
import type { Track } from './types'
import { userStore } from './userstore'

const KEY = 'echo.recohistory.v1'
const MAX = 40

export type RecoKind = 'home' | 'radio' | 'nl' | 'playlist' | 'similar' | 'scene'

export interface RecoRecord {
  id: string
  at: number
  kind: RecoKind
  label: string
  scene?: string
  /** 曲目 id 与标题，标题用于离线展示，不含音频地址 */
  tracks: { id: number; t: string; ar: string }[]
}

function load(): RecoRecord[] {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return []
    const list = JSON.parse(raw)
    if (!Array.isArray(list)) return []
    return list
      .filter((r) => r && typeof r.at === 'number' && Array.isArray(r.tracks))
      .slice(-MAX)
  } catch {
    return []
  }
}

let state: RecoRecord[] = load()
const listeners = new Set<() => void>()

function emit() {
  listeners.forEach((l) => l())
}

function persist(next: RecoRecord[]) {
  state = next.slice(-MAX)
  if (userStore.getSnapshot().settings.privateSession) return
  try {
    localStorage.setItem(KEY, JSON.stringify(state))
  } catch {
    /* 配额不足时仅内存可用 */
  }
  emit()
}

export function recordRecommendation(input: { kind: RecoKind; label: string; scene?: string; tracks: Track[] }): void {
  if (!input.tracks.length) return
  if (userStore.getSnapshot().settings.privateSession) return
  const signature = input.kind + '|' + input.tracks.slice(0, 4).map((t) => t.id).join(',')
  const last = state[state.length - 1]
  if (last && last.at > Date.now() - 2 * 60_000 && last.kind + '|' + last.tracks.slice(0, 4).map((t) => t.id).join(',') === signature) {
    return
  }
  const rec: RecoRecord = {
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    at: Date.now(),
    kind: input.kind,
    label: input.label.slice(0, 60),
    scene: input.scene,
    tracks: input.tracks.slice(0, 12).map((t) => ({ id: t.id, t: t.t, ar: t.ar })),
  }
  persist([...state, rec])
}

export function listRecommendations(): RecoRecord[] {
  return state
}

export function clearRecommendations() {
  state = []
  try {
    localStorage.removeItem(KEY)
  } catch {
    /* 忽略 */
  }
  emit()
}

export const recoHistoryStore = {
  getSnapshot: () => state,
  subscribe: (fn: () => void) => {
    listeners.add(fn)
    return () => listeners.delete(fn)
  },
}

export const useRecoHistory = () => useSyncExternalStore(recoHistoryStore.subscribe, recoHistoryStore.getSnapshot)

export const RECO_KIND_LABEL: Record<RecoKind, string> = {
  home: '首页推荐',
  radio: '智能电台',
  nl: 'AI 搜索',
  playlist: '歌单推荐',
  similar: '相似推荐',
  scene: '场景推荐',
}
