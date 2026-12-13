import { useSyncExternalStore } from 'react'
import type { Track } from './types'

export type Modal =
  | { type: 'createPlaylist'; track?: Track }
  | { type: 'editPlaylist'; id: string }
  | { type: 'addToPlaylist'; track: Track }
  | { type: 'confirm'; title: string; desc?: string; danger?: boolean; action: () => void }
  | { type: 'appleMusic' }
  /** 推荐集合的曲目清单（风格探索 / 编辑精选 / 相似歌曲等） */
  | { type: 'collection'; title: string; desc?: string; tracks: Track[]; source?: string }
  /** 为什么推荐：短句 + 展开依据 */
  | { type: 'why'; title: string; text: string; detail: string; basis: { label: string; detail: string }[] }

export interface UIState {
  /** 全屏播放器 */
  player: boolean
  /** 队列抽屉 / 浮层 */
  queue: boolean
  /** 移动端歌词浮层 */
  lyrics: boolean
  /** 桌面右侧面板 */
  panel: 'playing' | 'queue' | null
  /** 全局搜索浮层 */
  search: boolean
  modal: Modal | null
}

type Listener = () => void

class UIStore {
  private state: UIState = { player: false, queue: false, lyrics: false, panel: null, search: false, modal: null }
  private listeners = new Set<Listener>()

  getSnapshot = (): UIState => this.state

  subscribe = (fn: Listener): (() => void) => {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  private patch(p: Partial<UIState>) {
    this.state = { ...this.state, ...p }
    this.listeners.forEach((l) => l())
  }

  openPlayer() {
    this.patch({ player: true })
  }
  closePlayer() {
    this.patch({ player: false, queue: false, lyrics: false })
  }
  toggleQueue() {
    this.patch({ queue: !this.state.queue })
  }
  openQueue() {
    this.patch({ queue: true })
  }
  closeQueue() {
    this.patch({ queue: false })
  }
  openLyrics() {
    this.patch({ lyrics: true })
  }
  closeLyrics() {
    this.patch({ lyrics: false })
  }
  setPanel(panel: UIState['panel']) {
    this.patch({ panel })
  }
  openSearch() {
    this.patch({ search: true })
  }
  closeSearch() {
    this.patch({ search: false })
  }
  toggleSearch() {
    this.patch({ search: !this.state.search })
  }
  togglePanel(tab: 'playing' | 'queue') {
    this.patch({ panel: this.state.panel === tab ? null : tab })
  }
  openModal(modal: Modal) {
    this.patch({ modal })
  }
  closeModal() {
    this.patch({ modal: null })
  }
}

export const uiStore = new UIStore()
export const useUI = () => useSyncExternalStore(uiStore.subscribe, uiStore.getSnapshot)
