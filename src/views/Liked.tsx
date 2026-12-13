/**
 * 收藏
 * 音乐库中的独立页面：收藏快照与曲库曲目合并，支持筛选、排序与整单操作。
 */
import { useMemo, useState } from 'react'
import type { Catalog } from '../lib/catalog'
import type { Track } from '../lib/types'
import { useProfile } from '../lib/hooks'
import { navigate, href } from '../lib/router'
import { formatTotal } from '../lib/catalog'
import { toSimplified } from '../lib/simplify'
import { ListActions, TrackTable } from '../components/Lists'
import { Empty } from '../components/States'
import { IconHeart, IconSearch, IconClose } from '../components/Icons'

export function Liked({ cat }: { cat: Catalog }) {
  const profile = useProfile()
  const [q, setQ] = useState('')
  const [sort, setSort] = useState<'added' | 'pop' | 'new'>('added')

  const liked = useMemo(() => {
    const snap = profile.likedTracks || []
    const ids = new Set(snap.map((t) => t.id))
    const rest = profile.liked.map((id) => cat.byId.get(id)).filter((t): t is Track => !!t && !ids.has(t.id))
    return [...snap, ...rest]
  }, [profile.likedTracks, profile.liked, cat])

  const list = useMemo(() => {
    const term = toSimplified(q).toLowerCase().trim()
    const filtered = term
      ? liked.filter(
          (t) =>
            toSimplified(t.t).toLowerCase().includes(term) ||
            toSimplified(t.ar).toLowerCase().includes(term) ||
            toSimplified(t.al || '').toLowerCase().includes(term)
        )
      : liked
    if (sort === 'pop') return [...filtered].sort((a, b) => b.pop - a.pop)
    if (sort === 'new') return [...filtered].sort((a, b) => (b.y || 0) - (a.y || 0))
    return filtered
  }, [liked, q, sort])

  const totalMs = liked.reduce((s, t) => s + (t.ms || 0), 0)

  return (
    <div className="view__inner">
      <header className="pagehead">
        <div>
          <div className="pagehead__eyebrow">音乐库</div>
          <h1 className="pagehead__title">收藏</h1>
          <p className="pagehead__desc">
            {liked.length
              ? `${liked.length} 首 · 总时长 ${formatTotal(totalMs)} · 收藏会直接提高相似作品在推荐里的权重`
              : '收藏的曲目会直接影响推荐方向。'}
          </p>
        </div>
      </header>

      {liked.length ? (
        <>
          <div className="libbar">
            <label className="searchbox searchbox--sm">
              <IconSearch size={15} />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="在收藏中筛选" aria-label="筛选收藏" />
              {q ? (
                <button className="searchbox__clear" onClick={() => setQ('')} aria-label="清空">
                  <IconClose size={13} />
                </button>
              ) : null}
            </label>
            <div className="seg seg--sm">
              {([
                ['added', '按收藏顺序'],
                ['pop', '按热度'],
                ['new', '按年份'],
              ] as ['added' | 'pop' | 'new', string][]).map(([id, label]) => (
                <button key={id} className={`seg__opt${sort === id ? ' seg__opt--on' : ''}`} onClick={() => setSort(id)}>
                  {label}
                </button>
              ))}
            </div>
            <ListActions tracks={list} />
          </div>
          <TrackTable tracks={list} queue={list} empty="没有匹配的收藏。" />
        </>
      ) : (
        <Empty
          icon={<IconHeart size={36} />}
          title="还没有收藏"
          desc="在任意歌曲卡片或播放器上点击心形，就会进入这里，并提高相似作品的权重。"
          action={
            <button className="btn btn--primary btn--sm" onClick={() => navigate(href.home)}>
              去首页听今日精选
            </button>
          }
        />
      )}
    </div>
  )
}
