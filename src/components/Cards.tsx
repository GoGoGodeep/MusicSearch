/**
 * 统一内容卡片
 * ---------------------------------------------------------------
 * 推荐流里的每一类内容都用这里的组件呈现，保证封面尺寸、圆角、
 * 文字层级与操作入口完全一致：
 *   SongCard        单曲（网格 / 横向货架 / 列表使用同一套状态）
 *   AlbumCard       专辑
 *   RecoPlaylistCard 推荐歌单（含真实贴合度、理由、收藏）
 *   RecommendationCard 今日精选大卡
 *   RecommendationReason 推荐理由（可展开依据）
 */
import type { ReactNode } from 'react'
import { useState } from 'react'
import type { Track } from '../lib/types'
import type { Album } from '../lib/catalog'
import type { RecoCollection } from '../lib/reco'
import { player } from '../lib/audio'
import { usePlayer, useProfile, toast } from '../lib/hooks'
import { playTrack, playAll, toggleLike } from '../lib/playback'
import { userStore, useUser } from '../lib/userstore'
import { uiStore } from '../lib/ui'
import { artwork, genreLabel, uniqueArtwork } from '../lib/genres'
import { toSimplified } from '../lib/simplify'
import { openTrackMenu } from './Menus'
import { href, navigate } from '../lib/router'
import { IconPlay, IconPause, IconHeart, IconMore, IconSparkle, IconPlus, IconCheck } from './Icons'

/* ── 推荐理由 ─────────────────────────────────────────── */

export function RecommendationReason({
  text,
  basis,
  compact,
}: {
  text: string
  /** 依据（来自真实四轴 / 流派 / 行为记录） */
  basis?: { label: string; detail: string; match?: number }[]
  compact?: boolean
}) {
  return (
    <div className={`reason${compact ? ' reason--compact' : ''}`}>
      <span className="reason__icon">
        <IconSparkle size={compact ? 11 : 13} />
      </span>
      <div className="reason__body">
        <div className="reason__text">{toSimplified(text)}</div>
        {basis?.length ? (
          <div className="reason__basis">
            {basis.map((b) => (
              <span
                className="reason__chip"
                key={b.label}
                title={typeof b.match === 'number' ? `接近度 ${Math.round(b.match * 100)}` : b.detail}
              >
                {b.label} · {b.detail}
              </span>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  )
}

/* ── 单曲卡片 ─────────────────────────────────────────── */

export function SongCard({
  track,
  queue,
  reason,
  meta,
  badge,
  size = 'md',
  onOpen,
}: {
  track: Track
  queue: Track[]
  reason?: string
  /** 覆盖副标题（默认「艺人 · 流派」） */
  meta?: string
  badge?: string
  size?: 'sm' | 'md' | 'lg'
  /** 传入后点击标题进入自定义视图，否则只有播放 */
  onOpen?: () => void
}) {
  const ps = usePlayer()
  const profile = useProfile()
  const isCurrent = ps.current?.id === track.id
  const liked = profile.liked.includes(track.id)

  const play = () => (isCurrent ? player.toggle() : playTrack(track, queue))

  return (
    <article
      className={`songcard songcard--${size}${isCurrent ? ' songcard--playing' : ''}`}
      onClick={play}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => e.key === 'Enter' && play()}
    >
      <div className="songcard__cover">
        <img src={artwork(track.art, size === 'lg' ? 480 : 300)} alt="" loading="lazy" />
        {badge ? <span className="songcard__badge">{toSimplified(badge)}</span> : null}
        <button
          className={`songcard__play${isCurrent && ps.playing ? ' songcard__play--on' : ''}`}
          aria-label={isCurrent && ps.playing ? '暂停' : '播放'}
          onClick={(e) => {
            e.stopPropagation()
            play()
          }}
        >
          {isCurrent && ps.playing ? <IconPause size={18} /> : <IconPlay size={18} />}
        </button>
        <div className="songcard__hover">
          <button
            className={`iconbtn${liked ? ' iconbtn--on' : ''}`}
            aria-label={liked ? '取消收藏' : '收藏'}
            onClick={(e) => {
              e.stopPropagation()
              toggleLike(track)
            }}
          >
            <IconHeart size={15} filled={liked} />
          </button>
          <button
            className="iconbtn"
            aria-label="更多操作"
            onClick={(e) => openTrackMenu(e, track, queue)}
          >
            <IconMore size={15} />
          </button>
        </div>
      </div>
      <div className="songcard__texts">
        <div className="songcard__title" onClick={onOpen ? (e) => { e.stopPropagation(); onOpen() } : undefined}>
          {toSimplified(track.t)}
        </div>
        <div className="songcard__meta">{meta ?? `${toSimplified(track.ar)} · ${genreLabel(track.cg || track.g)}`}</div>
        {reason ? <div className="songcard__reason">{toSimplified(reason)}</div> : null}
      </div>
    </article>
  )
}

/* ── 专辑卡片 ─────────────────────────────────────────── */

export function AlbumCard({ album, queue }: { album: Album; queue?: Track[] }) {
  const ps = usePlayer()
  const playing = ps.playing && album.tracks.some((t) => t.id === ps.current?.id)
  return (
    <article
      className="songcard songcard--md albumcard"
      role="button"
      tabIndex={0}
      onClick={() => uiStore.openModal({ type: 'collection', title: album.name, desc: `${album.artist} · ${album.year || '—'}`, tracks: album.tracks })}
    >
      <div className="songcard__cover">
        <img src={artwork(album.art, 300)} alt="" loading="lazy" />
        <button
          className={`songcard__play${playing ? ' songcard__play--on' : ''}`}
          aria-label="播放专辑"
          onClick={(e) => {
            e.stopPropagation()
            if (playing) player.toggle()
            else playAll(album.tracks)
          }}
        >
          {playing ? <IconPause size={18} /> : <IconPlay size={18} />}
        </button>
      </div>
      <div className="songcard__texts">
        <div className="songcard__title">{toSimplified(album.name)}</div>
        <div className="songcard__meta">
          {toSimplified(album.artist)} · {album.tracks.length} 首
        </div>
      </div>
    </article>
  )
}

/* ── 推荐歌单卡片 ─────────────────────────────────────── */

export function RecoPlaylistCard({ item, queue }: { item: RecoCollection; queue?: Track[] }) {
  const ps = usePlayer()
  const user = useUser()
  const tracks = item.tracks
  const covers = uniqueArtwork(tracks, 180, 4)
  const playing = ps.playing && tracks.some((t) => t.id === ps.current?.id)
  const saved = user.playlists.some((p) => p.name === item.name)

  const save = () => {
    if (saved) {
      const target = userStore.getSnapshot().playlists.find((p) => p.name === item.name)
      if (target) {
        userStore.deletePlaylist(target.id)
        toast('已从我的歌单移除')
      }
      return
    }
    userStore.createPlaylist(item.name, item.reason, tracks)
    toast(`已收藏为歌单「${toSimplified(item.name)}」`)
  }

  const open = () => navigate(href.playlist(item.id))

  return (
    <article
      className="plcard"
      onClick={open}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => e.key === 'Enter' && open()}
      aria-label={`${toSimplified(item.name)}，${tracks.length} 首`}
    >
      <div className="plcard__cover">
        {covers.length >= 4 ? (
          <div className="plcard__mosaic">
            {covers.map((src, i) => (
              <img key={i} src={src} alt="" loading="lazy" />
            ))}
          </div>
        ) : (
          <img src={artwork(item.cover, 300)} alt={toSimplified(item.name)} loading="lazy" />
        )}
        <span className="plcard__kind">{item.kindLabel}</span>
        {typeof item.fit === 'number' && item.source !== 'editorial' ? (
          <span className="plcard__fit" title="由列表内曲目与偏好中心的四轴听感距离计算">
            贴合 {Math.round(item.fit * 100)}
          </span>
        ) : null}
        <button
          className={`plcard__play${playing ? ' plcard__play--on' : ''}`}
          aria-label="播放歌单"
          onClick={(e) => {
            e.stopPropagation()
            if (playing) player.toggle()
            else playAll(queue ?? tracks)
          }}
        >
          {playing ? <IconPause size={20} /> : <IconPlay size={20} />}
        </button>
      </div>
      <div className="plcard__body">
        <div className="plcard__name" title={toSimplified(item.name)}>
          {toSimplified(item.name)}
        </div>
        <div className="plcard__meta">
          {tracks.length} 首{item.genre ? ` · ${genreLabel(item.genre)}` : ''}
        </div>
        <div className="plcard__reason">{toSimplified(item.reason)}</div>
        <div className="plcard__actions">
          <button
            className="plcard__act"
            onClick={(e) => {
              e.stopPropagation()
              save()
            }}
          >
            {saved ? <IconCheck size={13} /> : <IconPlus size={13} />}
            {saved ? '已收藏' : '收藏'}
          </button>
          <button
            className="plcard__act"
            onClick={(e) => {
              e.stopPropagation()
              open()
            }}
          >
            查看详情
          </button>
        </div>
      </div>
    </article>
  )
}

/* ── 今日精选大卡 ─────────────────────────────────────── */

export function RecommendationCard({
  track,
  reason,
  queue,
  index,
  onSimilar,
}: {
  track: Track
  reason: string
  queue: Track[]
  index?: number
  onSimilar?: () => void
}) {
  const ps = usePlayer()
  const profile = useProfile()
  const isCurrent = ps.current?.id === track.id
  const liked = profile.liked.includes(track.id)

  return (
    <article className="recocard">
      <div className="recocard__cover" onClick={() => (isCurrent ? player.toggle() : playTrack(track, queue))}>
        <img src={artwork(track.art, 600)} alt="" />
        <button
          className="recocard__play"
          aria-label={isCurrent && ps.playing ? '暂停' : '播放'}
          onClick={(e) => {
            e.stopPropagation()
            if (isCurrent) player.toggle()
            else playTrack(track, queue)
          }}
        >
          {isCurrent && ps.playing ? <IconPause size={22} /> : <IconPlay size={22} />}
        </button>
      </div>
      <div className="recocard__body">
        <div className="recocard__eyebrow">
          <span className="recocard__rank">今日精选{index !== undefined ? ` · 0${index + 1}` : ''}</span>
          <span className="recocard__genre">{genreLabel(track.cg || track.g)}</span>
          {track.y ? <span className="recocard__genre">{track.y}</span> : null}
        </div>
        <h3 className="recocard__title">{toSimplified(track.t)}</h3>
        <div className="recocard__artist">{toSimplified(track.ar)}</div>
        <RecommendationReason text={reason} />
        <div className="recocard__actions">
          <button
            className="btn btn--primary btn--sm"
            onClick={() => (isCurrent ? player.toggle() : playTrack(track, queue))}
          >
            {isCurrent && ps.playing ? <IconPause size={14} /> : <IconPlay size={14} />}
            {isCurrent && ps.playing ? '暂停' : '立即播放'}
          </button>
          <button className={`btn btn--ghost btn--sm${liked ? ' btn--on' : ''}`} onClick={() => toggleLike(track)}>
            <IconHeart size={14} filled={liked} /> {liked ? '已收藏' : '收藏'}
          </button>
          {onSimilar ? (
            <button className="btn btn--ghost btn--sm" onClick={onSimilar}>
              <IconSparkle size={14} /> 相似歌曲
            </button>
          ) : null}
        </div>
      </div>
    </article>
  )
}

/* ── 今日精选卡片 ─────────────────────────────────────── */

/**
 * 封面 + 歌名 + 歌手常显；播放 / 收藏 / 更多在悬停或键盘聚焦时出现。
 * 推荐依据收进「为什么推荐」，默认不占版面。
 */
export function PickCard({
  track,
  queue,
  reason,
  detail,
  chips,
  order,
}: {
  track: Track
  queue: Track[]
  /** 短句理由，最多 20 字；空字符串表示无可验证依据 */
  reason: string
  /** 展开后的完整说明 */
  detail?: string
  /** 可核对依据 */
  chips?: { label: string; detail: string }[]
  order?: number
}) {
  const ps = usePlayer()
  const profile = useProfile()
  const isCurrent = ps.current?.id === track.id
  const liked = profile.liked.includes(track.id)
  const [why, setWhy] = useState(false)

  const play = () => (isCurrent ? player.toggle() : playTrack(track, queue))

  return (
    <article className={`pickcard${isCurrent ? ' pickcard--playing' : ''}`}>
      <div className="pickcard__cover" onClick={play} role="button" tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && play()}>
        <img src={artwork(track.art, 360)} alt="" loading="lazy" />
        {order !== undefined ? <span className="pickcard__order">{order + 1}</span> : null}
        <button
          className={`pickcard__play${isCurrent && ps.playing ? ' pickcard__play--on' : ''}`}
          aria-label={isCurrent && ps.playing ? '暂停' : '播放'}
          onClick={(e) => {
            e.stopPropagation()
            play()
          }}
        >
          {isCurrent && ps.playing ? <IconPause size={17} /> : <IconPlay size={17} />}
        </button>
        <div className="pickcard__actions">
          <button
            className={`iconbtn${liked ? ' iconbtn--on' : ''}`}
            aria-label={liked ? '取消收藏' : '收藏'}
            onClick={(e) => {
              e.stopPropagation()
              toggleLike(track)
            }}
          >
            <IconHeart size={15} filled={liked} />
          </button>
          <button
            className="iconbtn"
            aria-label="更多操作"
            onClick={(e) => openTrackMenu(e, track, queue)}
          >
            <IconMore size={15} />
          </button>
        </div>
      </div>
      <div className="pickcard__title" title={toSimplified(track.t)}>
        {toSimplified(track.t)}
      </div>
      <div className="pickcard__artist">{toSimplified(track.ar)}</div>
      {reason ? (
        <button className="pickcard__whybtn" aria-expanded={why} onClick={() => setWhy((v) => !v)}>
          为什么推荐
        </button>
      ) : null}
      {why && reason ? (
        <div className="pickcard__why">
          <div className="pickcard__whytext">{toSimplified(reason)}</div>
          {detail ? <div className="pickcard__whydetail">{toSimplified(detail)}</div> : null}
          {chips?.length ? (
            <div className="pickcard__whychips">
              {chips.map((c) => (
                <span key={c.label} className="reason__chip">
                  {c.label} · {toSimplified(c.detail)}
                </span>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </article>
  )
}

/* ── 区块容器 ─────────────────────────────────────────── */

export function Section({
  title,
  desc,
  action,
  children,
  className = '',
}: {
  title: string
  desc?: string
  action?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <section className={`section${className ? ` ${className}` : ''}`}>
      <div className="section__head">
        <div>
          <h3 className="section__title">{toSimplified(title)}</h3>
          {desc ? <p className="section__desc">{toSimplified(desc)}</p> : null}
        </div>
        {action}
      </div>
      {children}
    </section>
  )
}

export function ShelfRow({ children, wide }: { children: ReactNode; wide?: boolean }) {
  return <div className={`shelf shelf--cards${wide ? ' shelf--wide' : ''}`}>{children}</div>
}
