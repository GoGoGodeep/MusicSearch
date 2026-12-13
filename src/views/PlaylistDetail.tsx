import { useMemo } from 'react'
import type { Library, Track } from '../lib/types'
import type { Catalog } from '../lib/catalog'
import { formatTotal } from '../lib/catalog'
import { playlistRadio, prefsOf } from '../lib/engine'
import {
  editorialCollections,
  exploreCollections,
  fitOf,
  likedCollection,
  makeCtx,
  sceneCollections,
  similarCollections,
  tasteCollections,
} from '../lib/reco'
import { useProfile, usePlayer, toast } from '../lib/hooks'
import { useUser, userStore } from '../lib/userstore'
import { uiStore } from '../lib/ui'
import { player } from '../lib/audio'
import { playAll } from '../lib/playback'
import { genreLabel, familyColor, uniqueArtwork } from '../lib/genres'
import { toSimplified } from '../lib/simplify'
import { href, navigate } from '../lib/router'
import { TrackRow } from '../components/TrackList'
import { Empty } from '../components/States'
import {
  IconPlay,
  IconPause,
  IconShuffle,
  IconEdit,
  IconShare,
  IconNote,
  IconSparkle,
  IconPlus,
  IconWave,
} from '../components/Icons'

interface Props {
  lib: Library
  cat: Catalog
  id: string
}

export function PlaylistDetail({ lib, cat, id }: Props) {
  const profile = useProfile()
  const user = useUser()
  const ps = usePlayer()

  const recentTracks = useMemo(
    () => profile.recent.map((rid) => cat.byId.get(rid)).filter((t): t is Track => !!t),
    [profile.recent, cat]
  )
  const ctx = useMemo(
    () => makeCtx(profile, recentTracks, user.blockedArtists, cat),
    [profile, recentTracks, user.blockedArtists, cat]
  )

  const userPl = user.playlists.find((p) => p.id === id)
  /** Apple Music 导入歌单只作为推荐偏好来源：不提供整单播放能力 */
  const imported = !!userPl && (userPl.imported === true || userPl.desc.startsWith('从 Apple Music 导入'))
  const isMix = !userPl

  const generated = useMemo(() => {
    if (userPl) return null
    // 只按 id 前缀构建对应的一类集合，避免每次画像变化都全量重算
    let lists: ReturnType<typeof tasteCollections> = []
    if (id.startsWith('mix-')) lists = tasteCollections(cat, profile.taste, ctx, 8)
    else if (id.startsWith('gen-')) lists = exploreCollections(cat, profile.taste, ctx, 8)
    else if (id.startsWith('scene-')) lists = sceneCollections(cat, profile.taste, ctx, 5)
    else if (id.startsWith('ed-')) lists = editorialCollections(cat, profile.taste, 8)
    else if (id.startsWith('sim-')) lists = similarCollections(cat, profile.taste, ctx, user.playlists, 6)
    const hit = lists.find((c) => c.id === id)
    if (hit) return hit
    if (id === 'sim-liked') return likedCollection(cat, profile, profile.taste, ctx)
    if (id.startsWith('sim-')) {
      const pl = user.playlists.find((p) => p.id === id.slice(4))
      if (pl && pl.tracks.length) {
        const items = playlistRadio(pl.tracks, cat.tracks, 20, ctx, prefsOf(profile.taste))
        return {
          id,
          name: `从「${pl.name}」延伸`,
          desc: `${items.length} 首 · 未收录于该歌单`,
          reason: `聚合「${pl.name}」的听感推荐其中没有的作品`,
          source: 'similar' as const,
          kindLabel: '相似音乐',
          genre: pl.tracks[0]?.cg || '',
          tracks: items.map((i) => i.track),
          cover: items[0]?.track.art || '',
        }
      }
    }
    return null
  }, [userPl, cat, id, profile, ctx, user.playlists])

  const name = userPl?.name ?? generated?.name
  const desc = userPl?.desc ?? generated?.reason
  const tracks: Track[] = userPl?.tracks ?? generated?.tracks ?? []
  const isGenerating = !userPl && !generated

  const genre = useMemo(() => {
    if (!tracks.length) return ''
    const count = new Map<string, number>()
    for (const t of tracks) count.set(t.cg, (count.get(t.cg) || 0) + 1)
    return [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || tracks[0].cg
  }, [tracks])

  const fit = useMemo(() => fitOf(tracks, profile.taste), [tracks, profile.taste])

  /** 基于当前歌单的相似曲目：歌单未收录；只服务「歌单电台连播」 */
  const similarSongs = useMemo(() => {
    if (!tracks.length) return []
    return playlistRadio(tracks, lib.tracks, 14, ctx, prefsOf(profile.taste)).slice(0, 8)
  }, [tracks, lib.tracks, ctx, profile.taste])


  if (!name && !isGenerating) {
    return (
      <div className="view__inner">
        <Empty
          icon={<IconNote size={40} />}
          title="未找到该歌单"
          desc="它可能已被删除，或链接指向了不再存在的推荐批次。"
          action={
            <button className="btn btn--ghost btn--sm" onClick={() => navigate(href.playlists)}>
              返回歌单推荐
            </button>
          }
        />
      </div>
    )
  }

  if (isGenerating) {
    return (
      <div className="view__inner">
        <Empty
          icon={<IconSparkle size={36} />}
          title="这张推荐歌单今天没有足够样本"
          desc="推荐歌单每天按画像重算，可能因流派样本变化而暂时无法生成。"
          action={
            <button className="btn btn--ghost btn--sm" onClick={() => navigate(href.playlists)}>
              换一张歌单
            </button>
          }
        />
      </div>
    )
  }

  const playingThis = ps.playing && tracks.some((t) => t.id === ps.current?.id)
  const totalMs = tracks.reduce((s, t) => s + t.ms, 0)
  const coverArts = uniqueArtwork(tracks, 250, 4)
  const tint = familyColor(genre)

  return (
    <div>
      <div className="detailhead">
        <div
          className="detailhead__tint"
          style={{ background: `linear-gradient(180deg, ${tint}2e 0%, var(--bg) 78%)` }}
        />
        <div className={`detailhead__cover${coverArts.length >= 4 ? ' detailhead__cover--mosaic' : ''}`}>
          {coverArts.length >= 4 ? (
            coverArts.map((a, i) => <img key={i} src={a} alt="" />)
          ) : coverArts.length ? (
            <img src={coverArts[0]} alt={toSimplified(name!)} />
          ) : (
            <div className="detailhead__coverempty">
              <IconNote size={56} />
            </div>
          )}
        </div>
        <div className="detailhead__body">
          <div className="detailhead__type">
            {userPl
              ? imported
                ? '导入歌单 · 推荐偏好来源'
                : '我的歌单'
              : `Echo 生成 · ${generated?.kindLabel ?? '推荐歌单'}`}
            {genre ? ` · ${genreLabel(genre)}` : ''}
          </div>
          <h1 className="detailhead__title">{toSimplified(name!)}</h1>
          {desc ? <div className="detailhead__desc">{toSimplified(desc)}</div> : null}
          <div className="detailhead__meta">
            <strong>{userPl ? user.settings.displayName : 'Echo 推荐引擎'}</strong>
            <span>·</span>
            <span>{tracks.length} 首</span>
            {totalMs ? (
              <>
                <span>·</span>
                <span>{formatTotal(totalMs)}</span>
              </>
            ) : null}
            {tracks.length ? (
              <>
                <span>·</span>
                <span title="列表内曲目与偏好中心的四轴听感距离">听感贴合 {Math.round(fit * 100)}</span>
              </>
            ) : null}
            <span>·</span>
            <span>{userPl ? '本地存储' : '按画像每日更新'}</span>
          </div>
        </div>
      </div>

      <div className="actionbar">
        {imported ? (
          <span className="actionbar__note">
            <IconSparkle size={15} /> 导入歌单仅用于计算推荐，不提供整单播放
          </span>
        ) : (
          <>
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
          </>
        )}
        {userPl ? (
          <button
            className="iconbtn"
            aria-label="编辑歌单"
            onClick={() => uiStore.openModal({ type: 'editPlaylist', id: userPl.id })}
          >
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
        {imported && tracks.length ? (
          <button
            className="btn btn--ghost btn--sm actionbar__right"
            onClick={() => navigate(href.playlist(`sim-${userPl!.id}`))}
          >
            <IconSparkle size={14} /> 查看延伸推荐
          </button>
        ) : null}
        {userPl && tracks.length ? (
          <button className="btn btn--ghost btn--sm actionbar__right" onClick={() => playAll(similarSongs.map((s) => s.track).concat(tracks))}>
            <IconWave size={13} /> 歌单电台连播
          </button>
        ) : null}
      </div>

      <div className="detailbody">
        {tracks.length ? (
          <>
            <div className="rows__head">
              <span style={{ textAlign: 'center' }}>#</span>
              <span>标题</span>
              <span>专辑</span>
              <span style={{ textAlign: 'right' }}>时长</span>
              <span />
            </div>
            <div className="rows">
              {tracks.map((t, i) => (
                <TrackRow
                  key={t.id}
                  track={t}
                  index={i}
                  queue={tracks}
                  onRemove={
                    userPl
                      ? () => {
                          userStore.removeFromPlaylist(userPl.id, t.id)
                          toast('已从歌单移除')
                        }
                      : undefined
                  }
                />
              ))}
            </div>
          </>
        ) : (
          <Empty
            icon={<IconNote size={40} />}
            title="歌单还是空的"
            desc="在任意歌曲的更多菜单里选择「添加到歌单」，或回到歌单页新建一个。"
          />
        )}

      </div>
    </div>
  )
}
