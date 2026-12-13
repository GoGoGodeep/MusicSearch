import { useMemo, useState } from 'react'
import type { Library, Track } from '../lib/types'
import type { Catalog } from '../lib/catalog'
import { dailyMixes, trendingTracks } from '../lib/catalog'
import type { GenreProfile } from '../lib/engine'
import { recommend, describePersona, hashSeed, playlistRadio } from '../lib/engine'
import { useProfile, usePlayer } from '../lib/hooks'
import { useUser } from '../lib/userstore'
import { player } from '../lib/audio'
import { playTrack, playAll } from '../lib/playback'
import { genreLabel } from '../lib/genres'
import { toSimplified } from '../lib/simplify'
import { href, navigate } from '../lib/router'
import { TrackCard, TrackRow, PlaylistCard, Shelf } from '../components/TrackList'
import { UserAvatar } from '../components/Chrome'
import { IconPlay, IconPause, IconSparkle, IconRefresh, IconWave } from '../components/Icons'

interface Props {
  lib: Library
  cat: Catalog
  profiles: GenreProfile[]
}

function greeting() {
  const h = new Date().getHours()
  if (h < 6) return '夜深了'
  if (h < 11) return '早上好'
  if (h < 14) return '中午好'
  if (h < 18) return '下午好'
  return '晚上好'
}

function dateLine() {
  const d = new Date()
  const week = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'][d.getDay()]
  return `${d.getMonth() + 1} 月 ${d.getDate()} 日 · ${week}`
}

export function Home({ lib, cat, profiles }: Props) {
  const profile = useProfile()
  const user = useUser()
  const ps = usePlayer()
  const [reroll, setReroll] = useState(0)

  const recentTracks = useMemo(
    () => profile.recent.map((id) => cat.byId.get(id)).filter((t): t is Track => !!t),
    [profile.recent, cat]
  )

  const ctx = useMemo(
    () => ({
      playCount: profile.playCount,
      liked: new Set(profile.liked),
      disliked: new Set(profile.disliked),
      recent: recentTracks.slice(0, 12),
      likedTracks: profile.likedTracks || [],
    }),
    [profile.playCount, profile.liked, profile.disliked, recentTracks, profile.likedTracks]
  )

  const persona = useMemo(
    () => describePersona(profile.taste, profile.events.length),
    [profile.taste, profile.events.length]
  )

  const daily = useMemo(() => {
    const dayKey = new Date().toISOString().slice(0, 10)
    return recommend(lib.tracks, profile.taste, {
      limit: 30,
      ctx: { ...ctx, seed: hashSeed(dayKey + reroll) },
      sharpness: 0.62,
      genreLabel,
    })
  }, [lib.tracks, profile.taste, ctx, reroll])

  const dailyQueue = daily.map((d) => d.track)
  const hero = daily[0]
  const mixes = useMemo(() => dailyMixes(cat, profile.taste, ctx), [cat, profile.taste, ctx])
  const trending = useMemo(() => trendingTracks(cat, 10), [cat])
  const hasChart = trending.some((t) => t.chart)

  // 歌单电台：取曲目最多的用户歌单（或收藏）作为偏好种子
  const plRadio = useMemo(() => {
    const pl = [...user.playlists]
      .filter((p) => p.tracks.length >= 3)
      .sort((a, b) => b.tracks.length - a.tracks.length)[0]
    const seeds = pl ? pl.tracks : profile.likedTracks || []
    if (seeds.length < 3) return null
    const dayKey = new Date().toISOString().slice(0, 10)
    const items = playlistRadio(
      seeds,
      lib.tracks,
      10,
      { ...ctx, seed: hashSeed('plradio:' + dayKey) },
      genreLabel
    )
    if (items.length < 4) return null
    return { name: pl ? pl.name : '我喜欢的音乐', id: pl?.id || null, items }
  }, [user.playlists, profile.likedTracks, lib.tracks, ctx])

  const tiles = (recentTracks.length ? recentTracks : trending).slice(0, 6)
  const tileQueue = tiles

  const journey = useMemo(() => {
    const top = Object.entries(profile.taste.genres)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
    return top
      .map(([g]) => {
        const pool = lib.tracks.filter((t) => t.cg === g)
        if (pool.length < 6) return null
        const items = recommend(pool, profile.taste, { limit: 8, ctx, sharpness: 0.72, genreLabel })
        return items.length >= 4 ? { genre: g, items } : null
      })
      .filter((x): x is { genre: string; items: ReturnType<typeof recommend> } => !!x)
  }, [lib.tracks, profile.taste, ctx])

  const explore = useMemo(() => {
    const exploreTaste = {
      ...profile.taste,
      genres: {},
      tags: {},
      novelty: 1,
      spread: Math.min(0.44, profile.taste.spread + 0.1),
    }
    return recommend(lib.tracks, exploreTaste, {
      limit: 10,
      ctx: { ...ctx, excludePlayed: true },
      sharpness: 0.28,
      genreLabel,
    })
  }, [lib.tracks, profile.taste, ctx])

  const heroPlaying = ps.playing && hero && ps.current?.id === hero.track.id

  return (
    <div className="view__inner">
      <div className="pagehead">
        <div>
          <div className="pagehead__eyebrow">{dateLine()}</div>
          <h1 className="pagehead__title">{greeting()}，今天听点什么</h1>
          <p className="pagehead__desc">
            {profile.events.length > 0
              ? `已根据 ${profile.events.length} 次行为更新口味 · 当前人格「${persona.name}」`
              : `已从冷启动偏好建立初始坐标 · 当前人格「${persona.name}」`}
          </p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <button className="home-avatar" onClick={() => navigate(href.profile)} aria-label="个人中心">
            <UserAvatar size={38} />
          </button>
          <button className="btn btn--ghost btn--sm" onClick={() => setReroll((r) => r + 1)}>
            <IconRefresh size={14} /> 换一批
          </button>
        </div>
      </div>

      <div className="tiles">
        {tiles.map((t) => {
          const on = ps.playing && ps.current?.id === t.id
          return (
            <div key={t.id} className="tile" onClick={() => (on ? player.toggle() : playTrack(t, tileQueue))}>
              <img className="tile__cover" src={t.art} alt="" loading="lazy" />
              <span className="tile__name">{toSimplified(t.t)}</span>
              <button
                className="tile__play"
                aria-label="播放"
                onClick={(e) => {
                  e.stopPropagation()
                  if (on) player.toggle()
                  else playTrack(t, tileQueue)
                }}
              >
                {on ? <IconPause size={16} /> : <IconPlay size={16} />}
              </button>
            </div>
          )
        })}
      </div>

      {hero ? (
        <div className="hero">
          <div className="hero__bg">
            <img src={hero.track.art} alt="" />
          </div>
          <div className="hero__veil" />
          <div className="hero__inner">
            <div className="hero__cover">
              <img src={hero.track.art} alt="" />
            </div>
            <div className="hero__body">
              <div className="hero__eyebrow">
                <span className="hero__dot" />
                今日主打
              </div>
              <h2 className="hero__title">{toSimplified(hero.track.t)}</h2>
              <div className="hero__artist">
                {toSimplified(hero.track.ar)}
                {hero.track.cg ? ` · ${toSimplified(hero.track.cg)}` : ''}
                {hero.track.y ? ` · ${hero.track.y}` : ''}
              </div>
              <div className="hero__why">
                <IconSparkle size={13} />
                {toSimplified(hero.reason)}
              </div>
              <div className="hero__actions">
                <button
                  className="btn btn--primary"
                  onClick={() => {
                    if (heroPlaying) player.toggle()
                    else playTrack(hero.track, dailyQueue)
                  }}
                >
                  {heroPlaying ? <IconPause size={15} /> : <IconPlay size={15} />}
                  {heroPlaying ? '暂停' : '立即播放'}
                </button>
                <button className="btn btn--ghost" onClick={() => playAll(dailyQueue)}>
                  <IconWave size={15} /> 连播推荐
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      <Shelf title="为你推荐" desc="按听感邻近度排序，已避开重复艺人与同张专辑">
        {daily.slice(1, 13).map((item) => (
          <TrackCard key={item.track.id} track={item.track} queue={dailyQueue} subtitle={item.reason} />
        ))}
      </Shelf>

      {plRadio ? (
        <Shelf
          title={`从「${plRadio.name}」出发`}
          desc="歌单电台 · 聚合歌单听感为你挑的新歌"
          more="打开歌单"
          onMore={() => navigate(plRadio.id ? href.playlist(plRadio.id) : href.profile)}
        >
          {plRadio.items.map((it) => (
            <TrackCard
              key={it.track.id}
              track={it.track}
              queue={plRadio.items.map((x) => x.track)}
              subtitle={it.reason}
            />
          ))}
        </Shelf>
      ) : null}

      {mixes.length ? (
        <Shelf title="每日推荐歌单" desc="根据你的听歌习惯，每天更新一组专属歌单">
          {mixes.map((m) => (
            <PlaylistCard key={m.id} id={m.id} name={m.name} sub={m.desc} tracks={m.tracks} />
          ))}
        </Shelf>
      ) : null}

      <section className="section">
        <div className="section__head">
          <div>
            <h3 className="section__title">{hasChart ? '实时热榜' : '热门单曲'}</h3>
            <p className="section__desc">
              {hasChart ? 'Apple Music 榜单热单 · 曲库每日自动更新' : '全曲库主流度榜单'}
            </p>
          </div>
        </div>
        <div className="rows">
          {trending.slice(0, 6).map((t, i) => (
            <TrackRow key={t.id} track={t} index={i} queue={trending} />
          ))}
        </div>
      </section>

      {journey.map((block) => (
        <Shelf key={block.genre} title={`${genreLabel(block.genre)} · 口味延伸`} desc="在你最常听的类型里挑选的高匹配曲目">
          {block.items.map((it) => (
            <TrackCard key={it.track.id} track={it.track} queue={block.items.map((x) => x.track)} />
          ))}
        </Shelf>
      ))}

      {explore.length ? (
        <Shelf title="离开舒适区" desc="剥离流派偏好，只保留听感方向 —— 气质相近的新鲜声音">
          {explore.map((it) => (
            <TrackCard key={it.track.id} track={it.track} queue={explore.map((x) => x.track)} subtitle={it.track.cg} />
          ))}
        </Shelf>
      ) : null}
    </div>
  )
}
