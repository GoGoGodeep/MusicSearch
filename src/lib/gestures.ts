/**
 * 手势
 * ---------------------------------------------------------------
 * 移动端迷你播放器与全屏播放器共用一套指针手势：
 *   - 上滑进入全屏，下滑收起
 *   - 左右滑动切歌
 *   - 位移不足阈值且时间短 → 视为点击
 * 关键约束：
 *   - 屏幕左右边缘 24px 内不启动手势，避让系统返回手势
 *   - 先判断主轴方向（水平 45° 内才算横向），避免与纵向滚动抢事件
 *   - 手势触发后 320ms 内的 click 被忽略，避免「滑动完又触发了点击」
 *   - 每个手势都有可点击替代入口（按钮），手势只是增强
 */
import { useRef } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'

export interface SwipeOptions {
  onLeft?: () => void
  onRight?: () => void
  onUp?: () => void
  onDown?: () => void
  onTap?: () => void
  /** 触发位移阈值（px） */
  threshold?: number
  /** 边缘留白，避让系统手势 */
  edgeGuard?: number
  /** 允许的方向 */
  directions?: ('left' | 'right' | 'up' | 'down')[]
  /** 拖动中的位移（用于封面跟手位移） */
  onDrag?: (dx: number, dy: number) => void
  /** 手势结束（无论是否触发） */
  onDragEnd?: () => void
}

export interface SwipeHandlers {
  onPointerDown: (e: ReactPointerEvent) => void
  onPointerMove: (e: ReactPointerEvent) => void
  onPointerUp: (e: ReactPointerEvent) => void
  onPointerCancel: (e: ReactPointerEvent) => void
  /** 包装点击：手势刚结束时忽略，避免重复触发 */
  guardClick: (fn: () => void) => (e?: { preventDefault?: () => void }) => void
  /** 当前是否处于已触发状态，供测试与样式使用 */
  didSwipe: () => boolean
}

interface StartPoint {
  x: number
  y: number
  t: number
  axis: 'undecided' | 'x' | 'y'
  fired: boolean
  id: number
}

export function useSwipe(opts: SwipeOptions): SwipeHandlers {
  const start = useRef<StartPoint | null>(null)
  const lastSwipeAt = useRef(0)
  const threshold = opts.threshold ?? 36
  const edge = opts.edgeGuard ?? 24

  const fire = (dir: 'left' | 'right' | 'up' | 'down') => {
    lastSwipeAt.current = Date.now()
    if (dir === 'left') opts.onLeft?.()
    if (dir === 'right') opts.onRight?.()
    if (dir === 'up') opts.onUp?.()
    if (dir === 'down') opts.onDown?.()
  }

  const allowed = (dir: 'left' | 'right' | 'up' | 'down') =>
    !opts.directions || opts.directions.includes(dir)

  return {
    onPointerDown(e) {
      if (e.pointerType === 'mouse' && e.button !== 0) return
      // 手势宿主里如果有可点击控件（按钮 / 链接 / 输入），以控件自身行为为准
      const target = e.target as HTMLElement | null
      if (target?.closest?.('button, a, input, textarea, select, [role="button"], [role="slider"]')) return
      const w = window.innerWidth
      if (e.clientX < edge || e.clientX > w - edge) return
      // 捕获指针：鼠标拖出宿主元素后仍能收到 move（触摸本来就是隐式捕获）
      try {
        ;(e.currentTarget as HTMLElement | null)?.setPointerCapture?.(e.pointerId)
      } catch {
        /* 某些浏览器在取消手势时会抛错，忽略即可 */
      }
      start.current = { x: e.clientX, y: e.clientY, t: Date.now(), axis: 'undecided', fired: false, id: e.pointerId }
    },
    onPointerMove(e) {
      const s = start.current
      if (!s || s.fired || s.id !== e.pointerId) return
      const dx = e.clientX - s.x
      const dy = e.clientY - s.y
      if (s.axis === 'undecided') {
        if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return
        s.axis = Math.abs(dx) > Math.abs(dy) * 1.2 ? 'x' : 'y'
      }
      opts.onDrag?.(dx, dy)
      if (s.axis === 'x' && Math.abs(dx) >= threshold && allowed(dx < 0 ? 'left' : 'right')) {
        s.fired = true
        fire(dx < 0 ? 'left' : 'right')
      } else if (s.axis === 'y' && Math.abs(dy) >= threshold && allowed(dy < 0 ? 'up' : 'down')) {
        s.fired = true
        fire(dy < 0 ? 'up' : 'down')
      }
    },
    onPointerUp(e) {
      const s = start.current
      start.current = null
      opts.onDragEnd?.()
      if (!s || s.id !== e.pointerId) return
      if (s.fired) return
      const dx = e.clientX - s.x
      const dy = e.clientY - s.y
      const moved = Math.hypot(dx, dy)
      if (moved < 8 && Date.now() - s.t < 500) {
        opts.onTap?.()
      }
    },
    onPointerCancel(e) {
      start.current = null
      opts.onDragEnd?.()
      try {
        ;(e.currentTarget as HTMLElement | null)?.releasePointerCapture?.(e.pointerId)
      } catch {
        /* 忽略 */
      }
    },
    guardClick(fn) {
      return (e) => {
        if (Date.now() - lastSwipeAt.current < 320) {
          e?.preventDefault?.()
          return
        }
        fn()
      }
    },
    didSwipe: () => Date.now() - lastSwipeAt.current < 320,
  }
}
