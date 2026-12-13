/**
 * 列表组件
 * ---------------------------------------------------------------
 * 紧凑曲目列表与列表级操作（全部播放 / 随机播放 / 加入队列），
 * 供首页猜你喜欢、收藏、最近播放、搜索与探索页复用，保证列宽与操作一致。
 */
import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import type { Track } from '../lib/types'
import { player } from '../lib/audio'
import { toast } from '../lib/hooks'
import { playAll } from '../lib/playback'
import type { PlaySource } from '../lib/playback'
import { TrackRow } from './TrackList'
import { IconPlay, IconShuffle, IconQueue } from './Icons'

export function ListActions({
  tracks,
  queue,
  extra,
  compact,
}: {
  tracks: Track[]
  queue?: Track[]
  extra?: ReactNode
  compact?: boolean
}) {
  const addAll = () => {
    const before = player.getSnapshot().queue.length
    const current = player.getSnapshot().current
    for (const t of tracks) player.enqueue(t)
    const added = player.getSnapshot().queue.length - before
    if (!current) toast('已开始播放并建立队列')
    else if (added > 0) toast(`已加入队列 ${added} 首`)
    else toast('这些曲目已在队列中')
  }

  return (
    <div className={`listactions${compact ? ' listactions--compact' : ''}`}>
      <button className="btn btn--primary btn--sm" onClick={() => playAll(queue ?? tracks)} disabled={!tracks.length}>
        <IconPlay size={13} /> 播放全部
      </button>
      <button className="btn btn--ghost btn--sm" onClick={() => playAll(tracks, true)} disabled={!tracks.length}>
        <IconShuffle size={13} /> 随机播放
      </button>
      <button className="btn btn--ghost btn--sm" onClick={addAll} disabled={!tracks.length}>
        <IconQueue size={13} /> 加入队列
      </button>
      {extra}
    </div>
  )
}

export function TrackTable({
  tracks,
  queue,
  showAlbum = true,
  showReason = false,
  onRemove,
  head = true,
  empty = '这里暂时没有曲目。',
  src,
}: {
  tracks: Track[]
  queue?: Track[]
  showAlbum?: boolean
  showReason?: boolean
  onRemove?: (t: Track) => void
  head?: boolean
  empty?: string
  src?: PlaySource
}) {
  const list = queue ?? tracks
  // 长列表分页渲染：首屏只挂 80 行，避免一次性创建上千个节点
  const PAGE = 80
  const [limit, setLimit] = useState(PAGE)
  useEffect(() => {
    setLimit(PAGE)
  }, [tracks])
  if (!tracks.length) return <div className="emptyline">{empty}</div>
  const shown = tracks.slice(0, limit)
  return (
    <div className="rows">
      {head ? (
        <div className={`rows__head${showReason ? ' rows__head--reason' : ''}`}>
          <span>#</span>
          <span>标题</span>
          <span>{showAlbum ? '专辑' : ''}</span>
          {showReason ? <span>推荐依据</span> : null}
          <span style={{ textAlign: 'right' }}>时长</span>
          <span />
        </div>
      ) : null}
      {shown.map((t, i) => (
        <TrackRow
          key={t.id}
          track={t}
          index={i}
          queue={list}
          hideAlbum={!showAlbum}
          onRemove={onRemove ? () => onRemove(t) : undefined}
          src={src}
        />
      ))}
      {tracks.length > shown.length ? (
        <button className="rows__more" onClick={() => setLimit((n) => n + PAGE)}>
          显示更多（还有 {tracks.length - shown.length} 首）
        </button>
      ) : null}
    </div>
  )
}
