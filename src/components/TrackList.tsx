import type { ReactNode } from 'react'
import type { Track } from '../lib/types'
import type { Album, Artist } from '../lib/catalog'
import { albumKeyOf } from '../lib/catalog'
import { player } from '../lib/audio'
import { usePlayer, useProfile } from '../lib/hooks'
import { playTrack, playAll, toggleLike } from '../lib/playback'
import { formatDuration, artwork } from '../lib/genres'
import { toSimplified } from '../lib/simplify'
import { href, navigate } from '../lib/router'
import { openTrackMenu } from './Menus'
import {
  IconPlay,
  IconPause,
  IconHeart,
  IconMore,
  Equalizer,
} from './Icons'

/* ── 曲目行 ───────────────────────────────────────────── */

interface RowProps {
  track: Track
  index?: number
  queue: Track[]
  reason?: string
  hideAlbum?: boolean
  onRemove?: () => void
}

export function TrackRow({ track, index, queue, reason, hideAlbum, onRemove }: RowProps) {
  const ps = usePlayer()
  const profile = useProfile()
  const isCurrent = ps.current?.id === track.id
  const liked = profile.liked.includes(track.id)

  const onPlay = () => {
    if (isCurrent) player.toggle()
    else playTrack(track, queue)
  }

  return (
    <div
      className={`row${reason ? ' row--reason' : ''}${isCurrent ? ' row--playing' : ''}`}
      onClick={onPlay}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => e.key === 'Enter' && onPlay()}
    >
      <span className="row__idx">
        {isCurrent ? (
          <Equalizer paused={!ps.playing} />
        ) : index !== undefined ? (
          index + 1
        ) : (
          '·'
        )}
      </span>
      <span className="row__play">
        {isCurrent && ps.playing ? <IconPause size={15} /> : <IconPlay size={15} />}
      </span>

      <div className="row__main">
        <img className="row__art" src={artwork(track.art, 80)} alt="" loading="lazy" />
        <div className="row__texts">
          <div className="row__title">
            {toSimplified(track.t)}
            {track.ex ? <span className="row__badge">E</span> : null}
          </div>
          <div className="row__artist">
            {toSimplified(track.ar)}
          </div>
        </div>
      </div>

      {reason ? (
        <>
          <span className="row__album">
            {hideAlbum ? '' : toSimplified(track.al)}
          </span>
          <span className="row__reason" title={toSimplified(reason)}>
            {toSimplified(reason)}
          </span>
        </>
      ) : (
        <span className="row__album">
          {hideAlbum ? '' : toSimplified(track.al)}
        </span>
      )}

      <span className="row__dur">{formatDuration(track.ms)}</span>

      <span className="row__actions" onClick={(e) => e.stopPropagation()}>
        <button
          className={`iconbtn row__like${liked ? ' row__like--on' : ''}`}
          style={{ width: 28, height: 28 }}
          aria-label={liked ? '取消收藏' : '收藏'}
          onClick={() => toggleLike(track)}
        >
          <IconHeart size={15} filled={liked} />
        </button>
        <button
          className="iconbtn row__more"
          style={{ width: 28, height: 28 }}
          aria-label="更多操作"
          onClick={(e) => openTrackMenu(e, track, queue, undefined, onRemove)}
        >
          <IconMore size={15} />
        </button>
      </span>
    </div>
  )
}

/* ── 卡片 ─────────────────────────────────────────────── */

export function TrackCard({
  track,
  queue,
  subtitle,
}: {
  track: Track
  queue: Track[]
  subtitle?: string
}) {
  const ps = usePlayer()
  const isCurrent = ps.current?.id === track.id
  return (
    <div className="card" onClick={() => (isCurrent ? player.toggle() : playTrack(track, queue))}>
      <div className="card__cover">
        <img src={artwork(track.art, 300)} alt={toSimplified(track.t)} loading="lazy" />
        <button
          className={`card__play${isCurrent && ps.playing ? ' card__play--on' : ''}`}
          aria-label="播放"
          onClick={(e) => {
            e.stopPropagation()
            if (isCurrent) player.toggle()
            else playTrack(track, queue)
          }}
        >
          {isCurrent && ps.playing ? <IconPause size={19} /> : <IconPlay size={19} />}
        </button>
      </div>
      <div className="card__title">{toSimplified(track.t)}</div>
      <div className="card__sub">{toSimplified(subtitle ?? track.ar)}</div>
    </div>
  )
}

export function PlaylistCover({ tracks, size }: { tracks: Track[]; size?: number }) {
  const arts = tracks.slice(0, 4).map((t) => artwork(t.art, 150))
  if (arts.length >= 4) {
    return (
      <div className="side__plcover" style={size ? { width: size, height: size } : undefined}>
        {arts.map((a, i) => (
          <img key={i} src={a} alt="" loading="lazy" />
        ))}
      </div>
    )
  }
  return (
    <div
      className="side__plcover side__plcover--single"
      style={size ? { width: size, height: size } : undefined}
    >
      {arts[0] ? <img src={arts[0]} alt="" loading="lazy" /> : null}
    </div>
  )
}

export function PlaylistCard({
  id,
  name,
  sub,
  tracks,
}: {
  id: string
  name: string
  sub: string
  tracks: Track[]
}) {
  const ps = usePlayer()
  const playingThis = ps.playing && tracks.some((t) => t.id === ps.current?.id)
  return (
    <div className="card" onClick={() => navigate(href.playlist(id))}>
      <div className="card__cover">
        {tracks.length >= 4 ? (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', width: '100%', height: '100%' }}>
            {tracks.slice(0, 4).map((t) => (
              <img key={t.id} src={artwork(t.art, 150)} alt="" loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
            ))}
          </div>
        ) : (
          <img src={artwork(tracks[0]?.art || '', 300)} alt={toSimplified(name)} loading="lazy" />
        )}
        <button
          className={`card__play${playingThis ? ' card__play--on' : ''}`}
          aria-label="播放歌单"
          onClick={(e) => {
            e.stopPropagation()
            if (playingThis) player.toggle()
            else playAll(tracks)
          }}
        >
          {playingThis ? <IconPause size={19} /> : <IconPlay size={19} />}
        </button>
      </div>
      <div className="card__title">{toSimplified(name)}</div>
      <div className="card__sub">{toSimplified(sub)}</div>
    </div>
  )
}

/* ── 区块 ─────────────────────────────────────────────── */

export function Shelf({
  title,
  desc,
  more,
  onMore,
  children,
}: {
  title: string
  desc?: string
  more?: string
  onMore?: () => void
  children: ReactNode
}) {
  return (
    <section className="section">
      <div className="section__head">
        <div>
          <h3 className="section__title">{toSimplified(title)}</h3>
          {desc ? <p className="section__desc">{toSimplified(desc)}</p> : null}
        </div>
        {more ? (
          <button className="section__more" onClick={onMore}>
            {toSimplified(more)}
          </button>
        ) : null}
      </div>
      <div className="shelf">{children}</div>
    </section>
  )
}
