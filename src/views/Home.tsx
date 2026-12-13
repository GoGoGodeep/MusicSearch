/**
 * 首页
 * ---------------------------------------------------------------
 * 主视觉（240–320px）→ 场景栏 → 今日精选（宽屏每行 5–6 张）→ 猜你喜欢（紧凑列表）
 * → 数据驱动模块（新面孔 / 相似收藏 / 经典 / 小众 / 跨流派 / 最近常听）。
 *
 * 页面上的每个数字都来自真实计算：候选数、场景池大小、模块的种子数量与播放次数。
 * 没有依据的模块直接隐藏，不用占位内容填充版面。
 */
import { useEffect, useMemo, useState } from 'react'
import type { CSSProperties, ComponentType } from 'react'
import type { Library, Track } from '../lib/types'
import type { Catalog } from '../lib/catalog'
import type { GenreProfile } from '../lib/engine'
import { MOOD_PRESETS, describePersona, radioFrom } from '../lib/engine'
import type { ExploreMode } from '../lib/engine'
import { HOME_SCENES, SCENES, sceneDef, sceneRecommend, sceneTaste, shortSceneHint } from '../lib/scenes'
import { homeModules } from '../lib/modules'
import { recordRecommendation } from '../lib/recohistory'
import { mark } from '../lib/perf'
import { detailedReason, greetingFor, makeCtx, pickHeroes, reasonBasisOf } from '../lib/reco'
import { sessionStore, useSession } from '../lib/session'
import type { MoodId } from '../lib/session'
import { MOOD_ORDER } from '../lib/session'
import { usePalette, rgbCss, themePalette } from '../lib/colors'
import { useProfile, usePlayer, toast } from '../lib/hooks'
import { useUser } from '../lib/userstore'
import { player } from '../lib/audio'
import { playTrack, toggleLike } from '../lib/playback'
import { artwork, genreLabel } from '../lib/genres'
import { toSimplified } from '../lib/simplify'
import { uiStore } from '../lib/ui'
import { PickCard, Section, ShelfRow, SongCard } from '../components/Cards'
import { ListActions, TrackTable } from '../components/Lists'
import {
  IconPlay,
  IconPause,
  IconHeart,
  IconRefresh,
  IconSparkle,
  IconChevronLeft,
  IconChevronRight,
  IconChevronDown,
  IconClose,
  IconMoon,
  IconSun,
  IconFlame,
  IconCloud,
  IconCompass,
  IconWave,
} from '../components/Icons'

interface Props {
  lib: Library
  cat: Catalog
  profiles: GenreProfile[]
}

const WEEK = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六']

/** 探索控件：前三档有明确的目标占比，随机档只打乱候选池 */
const EXPLORE_OPTIONS: { id: ExploreMode; label: string; hint: string }[] = [
  { id: 'familiar', label: '熟悉', hint: '约 10% 探索项，其余按已有偏好' },
  { id: 'balanced', label: '均衡', hint: '约 30% 探索项' },
  { id: 'explore', label: '探索', hint: '约 60% 探索项' },
  { id: 'random', label: '随机', hint: '打乱候选池，仍过滤不喜欢与屏蔽歌手' },
]

const MOOD_ICON: Record<string, ComponentType<{ size?: number }>> = {
  calm: IconCloud,
  focus: IconCompass,
  relax: IconWave,
  warm: IconSun,
  melancholy: IconMoon,
  energetic: IconFlame,
  dreamy: IconSparkle,
  groove: IconPlay,
}

function dateLine() {
  const d = new Date()
  return `${d.getMonth() + 1} 月 ${d.getDate()} 日 · ${WEEK[d.getDay()]}`
}

function MoodMenu() {
  const session = useSession()
  const [open, setOpen] = useState(false)
  const current = session.mood ? MOOD_PRESETS.find((m) => m.id === session.mood) : null

  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      const el = e.target as HTMLElement | null
      if (!el?.closest('.moodmenu')) setOpen(false)
    }
    window.addEventListener('pointerdown', onDown)
    return () => window.removeEventListener('pointerdown', onDown)
  }, [open])

  return (
    <div className="moodmenu">
      <button className={`moodmenu__btn${current ? ' moodmenu__btn--on' : ''}`} onClick={() => setOpen((v) => !v)}>
        <IconSparkle size={13} />
        {current ? `此刻：${current.label}` : '此刻心情'}
        <IconChevronDown size={12} />
      </button>
      {open ? (
        <div className="menu moodmenu__pop">
          <div className="menu__label">只影响本次浏览，不写入口味档案</div>
          {MOOD_ORDER.map((id) => {
            const preset = MOOD_PRESETS.find((m) => m.id === id)
            if (!preset) return null
            const Icon = MOOD_ICON[id] || IconSparkle
            return (
              <button
                key={id}
                className="menu__item"
                onClick={() => {
                  sessionStore.setMood(id as MoodId)
                  setOpen(false)
                  toast(`已按「${preset.label}」调整本次推荐`)
                }}
              >
                <Icon size={15} />
                <span style={{ flex: 1 }}>{preset.label}</span>
                {session.mood === id ? <IconSparkle size={13} style={{ color: 'var(--accent)' }} /> : null}
              </button>
            )
          })}
          <div className="menu__sep" />
          <button
            className="menu__item"
            onClick={() => {
              sessionStore.setMood(null)
              setOpen(false)
              toast('已清除会话心情')
            }}
          >
            <IconClose size={15} /> 清除
          </button>
        </div>
      ) : null}
    </div>
  )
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
  const persona = useMemo(
    () => describePersona(profile.taste, profile.events.length),
    [profile.taste, profile.events.length]
  )

  const scene = useMemo(
    () => sceneRecommend(cat, profile.taste, ctx, session.scene, session.mood, 28, session.reroll, session.explore),
    [cat, profile.taste, ctx, session.scene, session.mood, session.reroll, session.explore]
  )

  const items = scene.items
  const stream = useMemo(() => items.map((i) => i.track), [items])
  const picks = items.slice(0, 6)
  const more = items.slice(6, 16).map((i) => i.track)
  const heroPicks = useMemo(() => pickHeroes(items.slice(0, 6), 3), [items])
  const hero = heroPicks[Math.min(heroIndex, Math.max(0, heroPicks.length - 1))]

  useEffect(() => {
    setHeroIndex(0)
  }, [session.scene, session.reroll])

  // 首屏可交互打点（只记第一次）
  useEffect(() => {
    mark('home:ready')
  }, [])

  // 推荐历史：记录真实的推荐批次（隐私模式由 recohistory 内部拦截）
  useEffect(() => {
    const list = scene.items.slice(0, 12).map((i) => i.track)
    if (!list.length) return
    recordRecommendation({
      kind: 'home',
      label: `${scene.scene.label} · 第 ${session.reroll + 1} 批`,
      scene: session.scene,
      tracks: list,
    })
  }, [scene, session.reroll, session.scene])

  const themeFallback = useMemo(() => themePalette(), [user.settings.theme, user.settings.accent])
  const palette = usePalette(user.settings.dynamicBg && hero ? hero.track.art : undefined, themeFallback)

  // 跨模块去重：今日精选 / 猜你喜欢 出现过的曲目不再进入数据模块
  const shownIds = useMemo(() => new Set(items.slice(0, 16).map((i) => i.track.id)), [items])
  /**
   * 数据模块（新面孔 / 相似收藏 / 经典 / 小众 / 跨流派 / 最近常听）要额外跑六路召回，
   * 放在首帧之后用空闲时间计算：先让主视觉与精选可交互，模块稍后补齐。
   */
  const [modules, setModules] = useState<ReturnType<typeof homeModules>>([])
  useEffect(() => {
    let cancelled = false
    const reasons = new Set(items.slice(0, 16).map((i) => i.reason).filter(Boolean))
    const run = () => {
      if (cancelled) return
      const next = homeModules(cat, profile, profile.taste, ctx, new Set(shownIds), reasons)
      if (!cancelled) setModules(next)
    }
    const idle = (window as any).requestIdleCallback as
      | ((cb: () => void, opts?: { timeout: number }) => number)
      | undefined
    const id = idle ? idle(run, { timeout: 900 }) : window.setTimeout(run, 60)
    return () => {
      cancelled = true
      if (!idle) window.clearTimeout(id)
    }
  }, [cat, profile, ctx, shownIds, items])

  const sceneMeta = SCENES.find((s) => s.id === session.scene) || sceneDef('foryou')

  const reroll = () => {
    sessionStore.reroll()
    toast('已按当前场景重算一批')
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
                {session.mood ? <span className="hero2__tag">{MOOD_PRESETS.find((m) => m.id === session.mood)?.label}</span> : null}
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
        <div className="emptyline">{shortSceneHint(scene)}</div>
      )}

      <div className="scenebar">
        <div className="scenebar__chips" role="tablist" aria-label="场景">
          {HOME_SCENES.map((id) => {
            const s = sceneDef(id)
            return (
              <button
                key={id}
                role="tab"
                aria-selected={session.scene === id}
                className={`scenebar__chip${session.scene === id ? ' scenebar__chip--on' : ''}`}
                onClick={() => sessionStore.setScene(id)}
                title={s.hint}
              >
                {s.label}
              </button>
            )
          })}
        </div>
        <div className="scenebar__meta">
          <div className="explorectrl" role="group" aria-label="探索程度">
            <span className="explorectrl__label">探索</span>
            {EXPLORE_OPTIONS.map((o) => (
              <button
                key={o.id}
                className={`explorectrl__btn${session.explore === o.id ? ' explorectrl__btn--on' : ''}`}
                onClick={() => sessionStore.setExplore(o.id)}
                title={o.hint}
                aria-pressed={session.explore === o.id}
                data-qa={`explore-${o.id}`}
              >
                {o.label}
              </button>
            ))}
          </div>
          <MoodMenu />
        </div>
      </div>

      <Section
        title="今日精选"
        desc={
          (session.scene === 'foryou'
            ? `按六项特征加权排序 · 候选 ${scene.poolSize} 首`
            : `${sceneMeta.label}场景 · ${sceneMeta.hint} · 候选 ${scene.poolSize} 首`) +
          ` · 本批探索 ${Math.round(scene.exploreShare * 100)}%` +
          (scene.exploreRatio !== null && ctx.hasTaste !== false
            ? `/目标 ${Math.round(scene.exploreRatio * 100)}%`
            : scene.exploreRatio === null
              ? '（随机打乱）'
              : '（暂无偏好，按多样化取歌）')
        }
        action={stream.length ? <ListActions tracks={stream} compact /> : null}
      >
        {scene.short ? <div className="notice notice--warn">{shortSceneHint(scene)}</div> : null}
        {picks.length ? (
          <div className="pickgrid" key={`picks-${session.scene}-${session.reroll}`}>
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
          <div className="emptyline">当前场景没有可用推荐，换个场景试试。</div>
        )}
      </Section>

      {more.length ? (
        <Section
          title="猜你喜欢"
          desc={`继续按听感展开 · 已避开同一艺人连续出现`}
          action={<ListActions tracks={more} queue={stream} compact />}
        >
          <TrackTable tracks={more} queue={stream} src="home" />
        </Section>
      ) : null}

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

      {!modules.length ? (
        <div className="home__coldline">
          <IconSparkle size={14} />
          播放、收藏与跳过会解锁更多个性化模块；现在先用场景和心情探索曲库。
        </div>
      ) : null}
    </div>
  )
}
