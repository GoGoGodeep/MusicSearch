import { useSyncExternalStore } from 'react'
import { profileStore } from './profile'
import { player } from './audio'

export const useProfile = () =>
  useSyncExternalStore(profileStore.subscribe, profileStore.getSnapshot)

export const usePlayer = () =>
  useSyncExternalStore(player.subscribe, player.getSnapshot)

/** 轻量提示：单条消息，2 秒后自动消失 */
class ToastStore {
  private message = ''
  private timer: ReturnType<typeof setTimeout> | null = null
  private listeners = new Set<() => void>()

  getSnapshot = () => this.message

  subscribe = (fn: () => void) => {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  show(msg: string) {
    this.message = msg
    this.listeners.forEach((l) => l())
    if (this.timer) clearTimeout(this.timer)
    this.timer = setTimeout(() => {
      this.message = ''
      this.listeners.forEach((l) => l())
    }, 2100)
  }
}

export const toastStore = new ToastStore()
export const useToast = () => useSyncExternalStore(toastStore.subscribe, toastStore.getSnapshot)
export const toast = (msg: string) => toastStore.show(msg)

/** 响应式媒体查询，跨断点 resize 时自动重渲染 */
export function useMediaQuery(query: string): boolean {
  const subscribe = (cb: () => void) => {
    const mq = window.matchMedia(query)
    mq.addEventListener('change', cb)
    return () => mq.removeEventListener('change', cb)
  }
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches)
}
