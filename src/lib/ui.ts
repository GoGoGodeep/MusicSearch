import { useSyncExternalStore } from 'react'
import type { Track } from './types'

export type Modal =
  | { type: 'createPlaylist'; track?: Track }
  | { type: 'editPlaylist'; id: string }
  | { type: 'addToPlaylist'; track: Track }
  | { type: 'confirm'; title: string; desc?: string; danger?: boolean; action: () => void }
  | { type: 'appleMusic' }

export interface UIState {
  /** 全屏播放器 */
  player: boolean
  /** 队列抽屉 / 浮层 */
  queue: boolean
  /** 移动端歌词浮层 */
  lyrics: boolean
  /** 桌面右侧面板 */
  panel: 'playing' | 'queue' | null
  modal: Modal | null
}

type Listener = () => void

class UIStore {
  private state: UIState = { player: false, queue: false, lyrics: false, panel: 'playing', modal: null }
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
