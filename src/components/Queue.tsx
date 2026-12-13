import { useRef, useState } from 'react'
import { player } from '../lib/audio'
import { usePlayer, toast } from '../lib/hooks'
import { uiStore } from '../lib/ui'
import { formatDuration, artwork } from '../lib/genres'
import { toSimplified } from '../lib/simplify'
import { navigate, href } from '../lib/router'
import { Empty } from './States'
import { IconClose, IconGrip, IconQueue, IconTrash, IconPlus } from './Icons'

/**
 * 队列内容：正在播放 + 接下来。
 * 支持指针拖拽排序（桌面 / 移动端通用）、移除、清空、点击跳转。
 */
export function QueueContent({ dark, onClose, hideTitle }: { dark?: boolean; onClose?: () => void; hideTitle?: boolean }) {
  const ps = usePlayer()
  const { queue, index, current } = ps

  const [drag, setDrag] = useState<{ from: number; over: number; dy: number } | null>(null)
  const dragRef = useRef<{ from: number; over: number; dy: number } | null>(null)
  const rowH = useRef(54)
  const startY = useRef(0)

  const upcoming = queue.slice(index + 1)

  const commitDrag = (d: { from: number; over: number; dy: number } | null) => {
    dragRef.current = d
    setDrag(d)
  }

  const beginDrag = (e: React.PointerEvent, absIdx: number) => {
    e.preventDefault()
    e.stopPropagation()
    startY.current = e.clientY
    const row = (e.currentTarget as HTMLElement).closest('.qrow') as HTMLElement | null
    if (row) rowH.current = row.getBoundingClientRect().height || 54
    commitDrag({ from: absIdx, over: absIdx, dy: 0 })

    const move = (ev: PointerEvent) => {
      const d = dragRef.current
      if (!d) return
      const dy = ev.clientY - startY.current
      const over = Math.max(index + 1, Math.min(queue.length - 1, d.from + Math.round(dy / rowH.current)))
      commitDrag({ ...d, over, dy })
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      const d = dragRef.current
      if (d && d.from !== d.over) player.reorder(d.from, d.over)
      commitDrag(null)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  const shiftOf = (absIdx: number): number => {
    if (!drag || absIdx === drag.from) return 0
    if (drag.from < drag.over && absIdx > drag.from && absIdx <= drag.over) return -rowH.current
    if (drag.from > drag.over && absIdx >= drag.over && absIdx < drag.from) return rowH.current
    return 0
  }

  const labelStyle = dark ? { color: 'rgba(255,255,255,.5)' } : undefined
  const subStyle = dark ? { color: 'rgba(255,255,255,.55)' } : undefined

  return (
    <>
      <div className="queue__head">
        <span className="queue__title">{hideTitle ? '' : '播放队列'}</span>
        <span style={{ display: 'flex', gap: 4 }}>
          {queue.length > 1 ? (
            <button
              className="iconbtn"
              aria-label="清空队列"
              onClick={() =>
                uiStore.openModal({
                  type: 'confirm',
                  title: '清空播放队列？',
                  desc: '将移除除当前曲目外的所有待播曲目。',
                  danger: true,
                  action: () => {
                    player.clearQueue()
                    toast('队列已清空')
                  },
                })
              }
            >
              <IconTrash size={15} />
            </button>
          ) : null}
          {onClose ? (
            <button className="iconbtn" onClick={onClose} aria-label="关闭队列">
              <IconClose size={16} />
            </button>
          ) : null}
        </span>
      </div>

      {!current ? (
        <Empty
          icon={<IconQueue size={40} />}
          title="队列为空"
          desc="播放任意推荐歌曲后，这里会显示待播列表。"
          action={
            <button className="btn btn--ghost btn--sm" onClick={() => navigate(href.home)}>
              <IconPlus size={14} /> 去推荐页
            </button>
          }
        />
      ) : (
        <>
          <div className="queue__label" style={labelStyle}>正在播放</div>
          <div className="qrow qrow--current">
            <span />
            <img className="qrow__art" src={artwork(current.art, 80)} alt="" />
            <div className="qrow__texts">
              <div className="qrow__title">{toSimplified(current.t)}</div>
              <div className="qrow__artist" style={subStyle}>{toSimplified(current.ar)}</div>
            </div>
            <span className="qrow__dur" style={subStyle}>{formatDuration(current.ms)}</span>
            <span />
          </div>

          <div className="queue__label" style={labelStyle}>
            接下来 · {upcoming.length} 首
          </div>
          {upcoming.length === 0 ? (
            <div style={{ fontSize: 'calc(12.5px * var(--fs))', color: dark ? 'rgba(255,255,255,.45)' : 'var(--text-3)', padding: '8px 6px', lineHeight: 1.8 }}>
              没有待播曲目。开启自动续播后，队列结束时将推荐相似歌曲。
            </div>
          ) : (
            upcoming.map((t, i) => {
              const absIdx = index + 1 + i
              const isDrag = drag?.from === absIdx
              const shift = shiftOf(absIdx)
              return (
                <div
                  key={`${t.id}-${absIdx}`}
                  className={`qrow${isDrag ? ' qrow--drag' : ' qrow--shift'}`}
                  style={{
                    transform: isDrag
                      ? `translateY(${drag!.dy}px)`
                      : shift
                        ? `translateY(${shift}px)`
                        : undefined,
                    zIndex: isDrag ? 5 : undefined,
                  }}
                  onClick={() => !drag && player.jumpTo(absIdx)}
                >
                  <span className="qrow__grip" onPointerDown={(e) => beginDrag(e, absIdx)}>
                    <IconGrip size={14} />
                  </span>
                  <img className="qrow__art" src={artwork(t.art, 80)} alt="" loading="lazy" />
                  <div className="qrow__texts">
                    <div className="qrow__title">{toSimplified(t.t)}</div>
                    <div className="qrow__artist" style={subStyle}>{toSimplified(t.ar)}</div>
                  </div>
                  <span className="qrow__dur" style={subStyle}>{formatDuration(t.ms)}</span>
                  <button
                    className="iconbtn qrow__remove"
                    style={{ width: 26, height: 26 }}
                    aria-label="从队列移除"
                    onClick={(e) => {
                      e.stopPropagation()
                      player.removeAt(absIdx)
                    }}
                  >
                    <IconClose size={13} />
                  </button>
                </div>
              )
            })
          )}
        </>
      )}
    </>
  )
}
