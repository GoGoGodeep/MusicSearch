import { useMemo } from 'react'
import type { Library, Track } from '../lib/types'
import type { Catalog } from '../lib/catalog'
import { formatTotal } from '../lib/catalog'
import { recommend, playlistRadio, hashSeed } from '../lib/engine'
import { useProfile, usePlayer, toast } from '../lib/hooks'
import { useUser, userStore } from '../lib/userstore'
import { uiStore } from '../lib/ui'
import { player } from '../lib/audio'
import { playAll } from '../lib/playback'
import { genreLabel, artwork } from '../lib/genres'
import { toSimplified } from '../lib/simplify'
import { href, navigate } from '../lib/router'
import { TrackRow } from '../components/TrackList'
import { Empty } from '../components/States'
import { IconPlay, IconPause, IconShuffle, IconEdit, IconShare, IconNote, IconSparkle } from '../components/Icons'

interface Props {
  lib: Library
  cat: Catalog
  id: string
}

export function PlaylistDetail({ lib, cat, id }: Props) {
  const profile = useProfile()
  const user = useUser()
  const ps = usePlayer()

  const ctx = useMemo(
    () => ({
      playCount: profile.playCount,
      liked: new Set(profile.liked),
      disliked: new Set(profile.disliked),
    }),
    [profile.playCount, profile.liked, profile.disliked]
  )

  const isMix = id.startsWith('mix-')
  const userPl = user.playlists.find((p) => p.id === id)

  const mix = useMemo(() => {
    if (!isMix) return null
    const genre = id.slice(4)
    const pool = cat.tracks.filter((t) => t.cg === genre)
    if (pool.length < 8) return null
    const dayKey = new Date().toISOString().slice(0, 10)
    const items = recommend(pool, profile.taste, {
      limit: 25,
      ctx: { ...ctx, seed: hashSeed(dayKey + genre) },
      sharpness: 0.72,
      genreLabel,
    })
    if (items.length < 6) return null
    return {
      name: `${genreLabel(genre)} 每日推荐`,
      desc: `根据口味每天更新 · ${dayKey.slice(5).replace('-', ' 月 ')} 日`,
      tracks: items.map((i) => i.track),
    }
  }, [isMix, id, cat, profile.taste, ctx])

  const name = isMix ? mix?.name : userPl?.name
  const desc = isMix ? mix?.desc : userPl?.desc
  const tracks: Track[] = isMix ? mix?.tracks || [] : userPl?.tracks || []

  const suggestions = useMemo(() => {
    if (isMix || !userPl) return []
    if (tracks.length) {
      // 聚合整个歌单的听感特征推荐，而非仅第一首
      return playlistRadio(tracks, lib.tracks, 12, ctx, genreLabel).map((i) => i.track)
    }
    return recommend(lib.tracks, profile.taste, { limit: 12, ctx, sharpness: 0.6, genreLabel })
      .map((i) => i.track)
      .slice(0, 8)
  }, [isMix, userPl, tracks, lib.tracks, ctx, profile.taste])

  if (!name) {
    return (
      <div className="view__inner">
        <Empty
          icon={<IconNote size={40} />}
          title="未找到该歌单"
          desc="它可能已被删除。"
          action={<button className="btn btn--ghost btn--sm" onClick={() => navigate(href.playlists)}>返回歌单</button>}
        />
      </div>
    )
  }

  const playingThis = ps.playing && tracks.some((t) => t.id === ps.current?.id)
  const totalMs = tracks.reduce((s, t) => s + t.ms, 0)
  const coverArts = tracks.slice(0, 4).map((t) => artwork(t.art, 250))

  return (
    <div>
      <div className="detailhead">
        <div className="detailhead__tint" style={{ ['--tint' as string]: 'rgba(69,39,160,.4)' }} />
        <div className={`detailhead__cover${coverArts.length >= 4 ? ' detailhead__cover--mosaic' : ''}`}>
          {coverArts.length >= 4 ? (
            coverArts.map((a, i) => <img key={i} src={a} alt="" />)
          ) : coverArts.length ? (
            <img src={coverArts[0]} alt={toSimplified(name)} />
          ) : (
            <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'linear-gradient(135deg,#4527a0,#1ed760)', color: '#fff' }}>
              <IconNote size={64} />
            </div>
          )}
        </div>
        <div className="detailhead__body">
          <div className="detailhead__type">{isMix ? '每日推荐歌单' : '歌单'}</div>
          <h1 className="detailhead__title">{toSimplified(name)}</h1>
          {desc ? <div className="detailhead__desc">{toSimplified(desc)}</div> : null}
          <div className="detailhead__meta" style={{ marginTop: 10 }}>
            <strong>{isMix ? 'Echo 推荐' : user.settings.displayName}</strong>
            <span>·</span>
            <span>{tracks.length} 首</span>
            {totalMs ? (
              <>
                <span>·</span>
                <span>{formatTotal(totalMs)}</span>
              </>
            ) : null}
          </div>
        </div>
      </div>

      <div className="actionbar">
        <button
          className="bigplay"
          aria-label="播放全部"
          disabled={!tracks.length}
          style={!tracks.length ? { opacity: 0.4, pointerEvents: 'none' } : undefined}
          onClick={() => (playingThis ? player.toggle() : playAll(tracks))}
        >
          {playingThis ? <IconPause size={22} /> : <IconPlay size={22} />}
        </button>
        <button
          className="iconbtn"
          aria-label="随机播放"
          disabled={!tracks.length}
          onClick={() => playAll(tracks, true)}
        >
          <IconShuffle size={22} />
        </button>
        {!isMix && userPl ? (
          <button className="iconbtn" aria-label="编辑歌单" onClick={() => uiStore.openModal({ type: 'editPlaylist', id: userPl.id })}>
            <IconEdit size={20} />
          </button>
        ) : null}
        <button
          className="iconbtn"
          aria-label="分享"
          onClick={() => {
            const url = `${location.origin}${location.pathname}${href.playlist(id)}`
            navigator.clipboard?.writeText(url).then(
              () => toast('链接已复制'),
              () => toast('复制失败')
            )
          }}
        >
          <IconShare size={20} />
        </button>
      </div>

      <div className="detailbody">
        {tracks.length ? (
          <div className="rows">
            {tracks.map((t, i) => (
              <TrackRow
                key={t.id}
                track={t}
                index={i}
                queue={tracks}
                onRemove={
                  !isMix && userPl
                    ? () => {
                        userStore.removeFromPlaylist(userPl.id, t.id)
                        toast('已从歌单移除')
                      }
                    : undefined
                }
              />
            ))}
          </div>
        ) : (
          <Empty
            icon={<IconNote size={40} />}
            title="歌单还是空的"
            desc="从下方推荐中添加，或在任意歌曲的更多菜单里选择「添加到歌单」。"
          />
        )}

        {!isMix && suggestions.length ? (
          <section className="section" style={{ marginTop: 36 }}>
            <div className="section__head">
              <div>
                <h3 className="section__title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <IconSparkle size={17} style={{ color: 'var(--accent)' }} /> 歌单电台
                </h3>
                <p className="section__desc">
                  {tracks.length
                    ? `聚合歌单内 ${tracks.length} 首的听感推荐 · 已避开歌单内曲目`
                    : '根据口味推荐 · 点击播放，更多菜单中可加入歌单'}
                </p>
              </div>
              <button className="btn btn--ghost btn--sm" onClick={() => playAll(suggestions)}>
                <IconPlay size={14} /> 连播推荐
              </button>
            </div>
            <div className="rows">
              {suggestions.map((t) => (
                <TrackRow key={t.id} track={t} queue={suggestions} />
              ))}
            </div>
          </section>
        ) : null}
      </div>
    </div>
  )
}
