import { useSyncExternalStore } from 'react'
import { profileStore } from './profile'
import { player } from './audio'

export const useProfile = () =>
  useSyncExternalStore(profileStore.subscribe, profileStore.getSnapshot)

export const usePlayer = () =>
  useSyncExternalStore(player.subscribe, player.getSnapshot)

export interface ToastState {
  message: string
  /** 可撤销操作的按钮文案，例如「撤销」 */
  actionLabel?: string
  action?: () => void
}

const EMPTY: ToastState = { message: '' }

/** 轻量提示：单条消息，默认 2 秒后消失；带撤销按钮时停留 6 秒 */
class ToastStore {
  private state: ToastState = EMPTY
  private timer: ReturnType<typeof setTimeout> | null = null
  private listeners = new Set<() => void>()

  getSnapshot = () => this.state

  subscribe = (fn: () => void) => {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  private emit() {
    this.listeners.forEach((l) => l())
  }

  show(msg: string, action?: ToastState['action'], actionLabel?: string, duration = 2100) {
    this.state = { message: msg, action, actionLabel }
    this.emit()
    if (this.timer) clearTimeout(this.timer)
    this.timer = setTimeout(() => {
      this.state = EMPTY
      this.emit()
    }, duration)
  }

  /** 执行撤销动作后立即收起提示 */
  runAction() {
    const act = this.state.action
    this.state = EMPTY
    if (this.timer) clearTimeout(this.timer)
    this.emit()
    act?.()
  }

  clear() {
    this.state = EMPTY
    this.emit()
  }
}

export const toastStore = new ToastStore()
export const useToastState = () => useSyncExternalStore(toastStore.subscribe, toastStore.getSnapshot)
/** 兼容旧调用：只取消息文本 */
export const useToast = () => useSyncExternalStore(toastStore.subscribe, toastStore.getSnapshot).message
export const toast = (msg: string) => toastStore.show(msg)

/**
 * 带撤销的提示：用于收藏、不喜欢、屏蔽歌手、减少此类推荐等可回滚操作。
 * 撤销动作由调用方提供，必须能精确回滚对应状态。
 */
export const toastAction = (msg: string, action: () => void, actionLabel = '撤销') =>
  toastStore.show(msg, action, actionLabel, 6000)

/** 响应式媒体查询，跨断点 resize 时自动重渲染 */
export function useMediaQuery(query: string): boolean {
  const subscribe = (cb: () => void) => {
    const mq = window.matchMedia(query)
    mq.addEventListener('change', cb)
    return () => mq.removeEventListener('change', cb)
  }
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches)
}
