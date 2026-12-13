/**
 * 首页 · 为你推荐
 * ---------------------------------------------------------------
 * 主视觉（240–320px）→ 为你推荐（宽屏每行 6 张）→ 数据驱动模块
 * （和你收藏的相似 / 经典）→ 歌单货架（相似音乐 / 编辑精选）。
 *
 * 页面只保留一个入口：为你推荐。场景、探索档位与此刻心情都已移除，
 * 排序只由听感画像决定，避免用户在同一条推荐流上反复做选择。
 * 新面孔 / 小众 / 跨流派 / 最近常听已整段删除，歌单形态的延伸改由
 * 「相似音乐」与「编辑精选」承担，它们从歌单页移入本页。
 *
 * 推荐批次是「一批到底」的：只有点「换一批」、切换曲库或改动屏蔽名单才会重算。
 * 播放、收藏、跳过不会让当前这一批曲目重排——列表在操作后保持原位。
 * 歌单货架与数据模块同样只在批次变化时重算，避免点赞触发整页重排。
 *
 * 页面上的每个数字都来自真实计算：候选数、模块的种子数量与播放次数。
 * 没有依据的模块直接隐藏，不用占位内容填充版面。
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import type { Library, Track } from '../lib/types'
import type { Catalog } from '../lib/catalog'
import type { GenreProfile } from '../lib/engine'
import type { ScoreContext } from '../lib/engine'
import { describePersona, radioFrom } from '../lib/engine'
import { sceneRecommend } from '../lib/scenes'
import type { SceneResult } from '../lib/scenes'
import { homeModules } from '../lib/modules'
import { recordRecommendation } from '../lib/recohistory'
import { mark } from '../lib/perf'
import {
  detailedReason,
  editorialCollections,
  greetingFor,
  likedCollection,
  makeCtx,
  pickHeroes,
  reasonBasisOf,
  similarCollections,
} from '../lib/reco'
import type { RecoCollection } from '../lib/reco'
import { sessionStore, useSession } from '../lib/session'
import { usePalette, rgbCss, themePalette } from '../lib/colors'
import { useProfile, usePlayer, toast } from '../lib/hooks'
import { useUser } from '../lib/userstore'
import { player } from '../lib/audio'
import { playTrack, toggleLike } from '../lib/playback'
import { artwork, genreLabel } from '../lib/genres'
import { toSimplified } from '../lib/simplify'
import { uiStore } from '../lib/ui'
import { PickCard, RecoPlaylistCard, Section, ShelfRow, SongCard } from '../components/Cards'
import { ListActions } from '../components/Lists'
import {
  IconPlay,
  IconPause,
  IconHeart,
  IconRefresh,
  IconSparkle,
  IconChevronLeft,
  IconChevronRight,
} from '../components/Icons'

interface Props {
  lib: Library
  cat: Catalog
  profiles: GenreProfile[]
}

const WEEK = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六']

function dateLine() {
  const d = new Date()
  return `${d.getMonth() + 1} 月 ${d.getDate()} 日 · ${WEEK[d.getDay()]}`
}

export function Home({ lib, cat, profiles }: Props) {
  const profile = useProfile()
  const user = useUser()
  const ps = usePlayer()
  const session = useSession()
  const [heroIndex, setHeroIndex] = useState(0)

  void profiles

  const recentTracks = useMemo(
    () => profile.recent.map((id) => cat.byId.get(id)).filter((t): t is Track => !!t),
    [profile.recent, cat]
  )
  const ctx = useMemo(
    () => makeCtx(profile, recentTracks, user.blockedArtists, cat),
    [profile, recentTracks, user.blockedArtists, cat]
  )

  /**
   * 批次冻结：批次的输入只有曲库、批次序号与屏蔽名单。
   * 画像与上下文用 ref 取「重算那一刻」的值，之后的点赞/播放不进入依赖，
   * 因此操作不会把当前这批歌重排成另一批。
   */
  const ctxRef = useRef<ScoreContext>(ctx)
  ctxRef.current = ctx
  const blockedKey = user.blockedArtists.join('|')
  const scene = useMemo<SceneResult>(
    () => sceneRecommend(cat, profile.taste, ctxRef.current, 'foryou', null, 28, session.reroll, 'balanced'),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cat, session.reroll, blockedKey]
  )

  // 不喜欢与屏蔽必须即时生效，其余排序保持原位
  const items = useMemo(
    () =>
      scene.items.filter(
        (i) => !profile.disliked.includes(i.track.id) && !user.blockedArtists.includes(i.track.ar)
      ),
    [scene.items, profile.disliked, user.blockedArtists]
  )
  const stream = useMemo(() => items.map((i) => i.track), [items])
  const picks = items.slice(0, 6)
  const heroPicks = useMemo(() => pickHeroes(items.slice(0, 6), 3), [items])
  const hero = heroPicks[Math.min(heroIndex, Math.max(0, heroPicks.length - 1))]

  useEffect(() => {
    setHeroIndex(0)
  }, [session.reroll])

  // 首屏可交互打点（只记第一次）
  useEffect(() => {
    mark('home:ready')
  }, [])

  // 推荐历史：记录真实的推荐批次（隐私模式由 recohistory 内部拦截）
  const recordedRef = useRef<string>('')
  useEffect(() => {
    const list = items.slice(0, 12).map((i) => i.track)
    if (!list.length) return
    const batch = `foryou:${session.reroll}:${list[0].id}:${list.length}`
    if (recordedRef.current === batch) return
    recordedRef.current = batch
    recordRecommendation({ kind: 'home', label: `为你推荐 · 第 ${session.reroll + 1} 批`, scene: 'foryou', tracks: list })
  }, [items, session.reroll])

  const themeFallback = useMemo(() => themePalette(), [user.settings.theme, user.settings.accent])
  const palette = usePalette(user.settings.dynamicBg && hero ? hero.track.art : undefined, themeFallback)

  // 跨模块去重：为你推荐出现过的曲目不再进入数据模块
  const shownIds = useMemo(() => new Set(items.slice(0, 16).map((i) => i.track.id)), [items])
  /**
   * 数据模块（新面孔 / 相似收藏 / 经典 / 小众 / 跨流派 / 最近常听）要额外跑六路召回，
   * 放在首帧之后用空闲时间计算，并且只跟随当前批次变化，不随单次点赞重算。
   */
  const [modules, setModules] = useState<ReturnType<typeof homeModules>>([])
  /**
   * 歌单货架：相似音乐与编辑精选从歌单页移到首页，和数据模块一起在首帧后的
   * 空闲时间计算，并且只跟随当前批次变化——点赞与播放不会让它们重排。
   */
  const [shelves, setShelves] = useState<{ similar: RecoCollection[]; editorial: RecoCollection[] }>({
    similar: [],
    editorial: [],
  })
  const profileRef = useRef(profile)
  profileRef.current = profile
  const playlistsKey = user.playlists.map((p) => `${p.id}:${p.tracks.length}`).join('|')
  const playlistsRef = useRef(user.playlists)
  playlistsRef.current = user.playlists
  useEffect(() => {
    let cancelled = false
    const reasons = new Set(items.slice(0, 16).map((i) => i.reason).filter(Boolean))
    const run = () => {
      if (cancelled) return
      const p = profileRef.current
      const next = homeModules(cat, p, p.taste, ctxRef.current, new Set(shownIds), reasons)
      const seedCollections = similarCollections(cat, p.taste, ctxRef.current, playlistsRef.current, 4)
      const liked = likedCollection(cat, p, p.taste, ctxRef.current)
      const similar =
        liked && !seedCollections.some((c) => c.id === liked.id)
          ? [...seedCollections, liked].slice(0, 4)
          : seedCollections
      const editorial = editorialCollections(cat, p.taste, 4)
      if (!cancelled) {
        setModules(next)
        setShelves({ similar, editorial })
      }
    }
    const idle = (window as any).requestIdleCallback as
      | ((cb: () => void, opts?: { timeout: number }) => number)
      | undefined
    const id = idle ? idle(run, { timeout: 900 }) : window.setTimeout(run, 60)
    return () => {
      cancelled = true
      if (!idle) window.clearTimeout(id)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cat, items, blockedKey, playlistsKey])

  const reroll = () => {
    sessionStore.reroll()
    toast('已换一批推荐')
  }

  const startRadio = (track: Track) => {
    const radio = radioFrom(track, lib.tracks, 25, ctx, profile.taste)
    const list = radio.map((r) => r.track)
    if (list.length < 2) {
      toast('曲库里相邻的作品不足，无法生成电台')
      return
    }
    playTrack(list[0], list, 'radio')
    toast(`已生成以「${toSimplified(track.t)}」为起点的电台`)
  }

  const persona = useMemo(
    () => describePersona(profile.taste, profile.events.length),
    [profile.taste, profile.events.length]
  )

  const liked = hero ? profile.liked.includes(hero.track.id) : false

  return (
    <div className="view__inner home">
      {hero ? (
        <header
          className="hero2"
          style={
            {
              '--hero-a': rgbCss(palette.a, 0.3),
              '--hero-b': rgbCss(palette.b, 0.22),
            } as CSSProperties
          }
        >
          <div className="hero2__tint" aria-hidden="true" />
          <div className="hero2__content">
            <div className="hero2__left">
              <div className="hero2__eyebrow">
                <span>{greetingFor()}</span>
                <span className="hero2__dot" />
                <span>{dateLine()}</span>
                <span className="hero2__dot" />
                <span>{persona.name}</span>
              </div>
              <h1 className="hero2__title">{toSimplified(hero.track.t)}</h1>
              <div className="hero2__artist">
                {toSimplified(hero.track.ar)}
                {hero.track.y ? ` · ${hero.track.y}` : ''}
                {` · ${genreLabel(hero.track.cg || hero.track.g)}`}
              </div>
              {detailedReason(hero, profile.taste, ctx) ? (
                <p className="hero2__why">{toSimplified(detailedReason(hero, profile.taste, ctx))}</p>
              ) : null}
              <div className="hero2__actions">
                <button
                  className="btn btn--primary"
                  onClick={() => (ps.current?.id === hero.track.id ? player.toggle() : playTrack(hero.track, stream, 'home'))}
                >
                  {ps.current?.id === hero.track.id && ps.playing ? <IconPause size={15} /> : <IconPlay size={15} />}
                  {ps.current?.id === hero.track.id && ps.playing ? '暂停' : '播放'}
                </button>
                <button className="btn btn--ghost" onClick={reroll}>
                  <IconRefresh size={15} /> 换一批
                </button>
                <button className={`btn btn--ghost${liked ? ' btn--on' : ''}`} onClick={() => toggleLike(hero.track)}>
                  <IconHeart size={15} filled={liked} /> {liked ? '已收藏' : '收藏'}
                </button>
              </div>
              <button className="hero2__more" onClick={() => startRadio(hero.track)}>
                用这首做电台起点 →
              </button>
            </div>

            <div className="hero2__right">
              <div className="hero2__cover" onClick={() => uiStore.openPlayer()}>
                <img src={artwork(hero.track.art, 640)} alt={toSimplified(hero.track.t)} />
              </div>
              <div className="hero2__switch">
                <button
                  className="iconbtn"
                  aria-label="上一首精选"
                  onClick={() => setHeroIndex((i) => (i - 1 + heroPicks.length) % heroPicks.length)}
                >
                  <IconChevronLeft size={16} />
                </button>
                <span>
                  {Math.min(heroIndex, heroPicks.length - 1) + 1} / {heroPicks.length}
                </span>
                <button
                  className="iconbtn"
                  aria-label="下一首精选"
                  onClick={() => setHeroIndex((i) => (i + 1) % heroPicks.length)}
                >
                  <IconChevronRight size={16} />
                </button>
              </div>
            </div>
          </div>
        </header>
      ) : (
        <div className="emptyline">曲库里暂时没有可推荐的曲目。</div>
      )}

      <Section
        title="为你推荐"
        desc={`按听感画像排序 · 候选 ${scene.poolSize} 首 · 队列 ${items.length} 首`}
        action={stream.length ? <ListActions tracks={stream} compact /> : null}
      >
        {picks.length ? (
          <div className="pickgrid" key={`picks-${session.reroll}`}>
            {picks.map((item, i) => {
              const basis = reasonBasisOf(item, profile.taste, ctx)
              return (
                <PickCard
                  key={item.track.id}
                  track={item.track}
                  queue={stream}
                  reason={basis.text}
                  detail={basis.detail}
                  chips={basis.basis}
                  order={i}
                />
              )
            })}
          </div>
        ) : (
          <div className="emptyline">当前没有可用推荐，点「换一批」再试一次。</div>
        )}
      </Section>

      {modules.map((m) => (
        <Section key={m.id} title={m.title} desc={m.desc}>
          <ShelfRow>
            {m.items.map((it) => (
              <SongCard
                key={it.track.id}
                track={it.track}
                queue={m.items.map((x) => x.track)}
                reason={it.reason}
              />
            ))}
          </ShelfRow>
        </Section>
      ))}

      {shelves.similar.length ? (
        <Section
          title="相似音乐"
          desc={
            user.playlists.some((p) => p.tracks.length >= 4)
              ? '以你已有的歌单为偏好中心，补齐其中没有的相邻作品'
              : '以「我喜欢的音乐」为偏好中心生成的相邻歌单'
          }
        >
          <ShelfRow wide>
            {shelves.similar.map((c) => (
              <RecoPlaylistCard key={c.id} item={c} />
            ))}
          </ShelfRow>
        </Section>
      ) : null}

      {shelves.editorial.length ? (
        <Section title="编辑精选" desc="不掺入个人偏好的曲库规则切片，用来校准推荐池的覆盖">
          <ShelfRow wide>
            {shelves.editorial.map((c) => (
              <RecoPlaylistCard key={c.id} item={c} />
            ))}
          </ShelfRow>
        </Section>
      ) : null}

      {!modules.length ? (
        <div className="home__coldline">
          <IconSparkle size={14} />
          播放、收藏与跳过会逐步校准画像；现在先按已有数据给你一批。
        </div>
      ) : null}
    </div>
  )
}
