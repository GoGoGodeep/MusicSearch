import { useEffect, useMemo, useRef, useState } from 'react'
import type { Library } from '../lib/types'
import { player } from '../lib/audio'
import { usePlayer, useProfile, useMediaQuery, toast } from '../lib/hooks'
import { useUser, userStore } from '../lib/userstore'
import { useSwipe } from '../lib/gestures'
import { profileStore } from '../lib/profile'
import { uiStore, useUI } from '../lib/ui'
import { usePalette, rgbCss } from '../lib/colors'
import { playTrack, toggleLike } from '../lib/playback'
import { blockArtistWithUndo, dislikeWithUndo, likeWithUndo } from '../lib/feedback'
import { radioFrom } from '../lib/engine'
import { basisText, makeCtx, similarToSeed } from '../lib/reco'
import { copyTrackInfo, exportPlaylist, openExternal, openInAppleMusic, PROVIDER_LABEL } from '../lib/links'
import { href, navigate } from '../lib/router'
import { artwork, genreLabel } from '../lib/genres'
import { toSimplified } from '../lib/simplify'
import { Lyrics } from './Lyrics'
import { QueueContent } from './Queue'
import { Progress, Volume, RepeatButton, fmtTime } from './PlayerBar'
import { openTrackMenu } from './Menus'
import {
  IconPlay,
  IconPause,
  IconNext,
  IconPrev,
  IconShuffle,
  IconHeart,
  IconMic,
  IconQueue,
  IconChevronDown,
  IconMore,
  IconSparkle,
  IconClose,
  IconRadio,
  IconShield,
  IconShare,
  IconDownload,
  IconApple,
} from './Icons'

/**
 * 封面左右滑动切歌：复用 lib/gestures（指针事件、边缘避让、主轴判定），
 * 位移只用于跟手动画；下一首 / 上一首按钮始终可用。
 */
function useCoverSwipe(onLeft: () => void, onRight: () => void) {
  const [dx, setDx] = useState(0)
  const g = useSwipe({
    onLeft,
    onRight,
    directions: ['left', 'right'],
    threshold: 56,
    onDrag: (x) => setDx(Math.max(-90, Math.min(90, x))),
    onDragEnd: () => setDx(0),
  })
  return { dx, handlers: g }
}

/* ── 全屏播放器 ───────────────────────────────────────── */

export function NowPlaying({ lib }: { lib: Library }) {
  const ui = useUI()
  const ps = usePlayer()
  const profile = useProfile()
  const user = useUser()
  const { settings } = useUser()
  const [showLyrics, setShowLyrics] = useState(true)
  const [tab, setTab] = useState<'lyrics' | 'similar' | 'details'>('lyrics')
  const [feedback, setFeedback] = useState<string | null>(null)
  const track = ps.current
  const palette = usePalette(settings.dynamicBg ? track?.art : undefined)
  const isMobile = useMediaQuery('(max-width: 767px)')
  const swipe = useCoverSwipe(
    () => player.next(),
    () => player.prev()
  )

  const recentTracks = useMemo(
    () => profile.recent.map((id) => lib.tracks.find((t) => t.id === id)).filter((t): t is NonNullable<typeof t> => !!t),
    [profile.recent, lib.tracks]
  )
  const ctx = useMemo(
    () => makeCtx(profile, recentTracks.slice(0, 12), user.blockedArtists),
    [profile, recentTracks, user.blockedArtists]
  )

  const similar = useMemo(
    () => (track ? similarToSeed(track, lib.tracks, 10, ctx) : []),
    [track, lib.tracks, ctx]
  )

  useEffect(() => {
    if (!ui.player) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (uiStore.getSnapshot().queue) uiStore.closeQueue()
        else uiStore.closePlayer()
      }
      // 空格与方向键由 App 的全局键盘统一处理，这里不再重复绑定
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [ui.player])

  // 反馈提示只在本曲内有效
  useEffect(() => {
    setFeedback(null)
    setTab('lyrics')
  }, [track?.id])

  if (!ui.player || !track) return null
  const liked = profile.liked.includes(track.id)
  const disliked = profile.disliked.includes(track.id)
  const blocked = user.blockedArtists.includes(track.ar)

  const markFeedback = (text: string) => {
    setFeedback(text)
    window.setTimeout(() => setFeedback((cur) => (cur === text ? null : cur)), 3200)
  }

  const doLike = () => {
    if (liked) {
      profileStore.feedback(track, 'unlike', ps.progress, { src: 'player' })
      markFeedback('已取消喜欢 · 该曲目的正向权重已回撤')
    } else {
      likeWithUndo(track, 'player')
      markFeedback('已记录喜欢 · 同艺人、同听感的作品权重提高')
    }
  }

  const doDislike = () => {
    dislikeWithUndo(track, 'player')
    // 保持正在播放的曲目连续：只记录反馈，不强制切歌
    markFeedback('已记录不喜欢 · 这首不会再进入推荐，可撤销')
  }

  const doBlockArtist = () => {
    const nowBlocked = blockArtistWithUndo(track, 'player')
    markFeedback(
      nowBlocked
        ? `已屏蔽 ${toSimplified(track.ar)} · 后续推荐不再包含其作品`
        : `已恢复推荐 ${toSimplified(track.ar)}`
    )
  }

  const doRadio = () => {
    const radio = radioFrom(track, lib.tracks, 20, ctx)
    const list = radio.map((r) => r.track)
    if (list.length < 2) {
      toast('曲库里没有足够的相邻曲目来生成电台')
      return
    }
    playTrack(list[1], list, 'radio')
    markFeedback(`已生成 ${list.length} 首的相似电台，队列已替换`)
  }

  const openSimilar = () => {
    if (isMobile) {
      uiStore.openModal({
        type: 'collection',
        title: `与《${toSimplified(track.t)}》相似`,
        desc: '按四轴听感、流派、标签与年代综合计算',
        tracks: similar.map((s) => s.track),
      })
      return
    }
    setTab('similar')
    setShowLyrics(true)
  }

  const similarQueue = similar.map((s) => s.track)
  // 队列抽屉占据右侧时收起歌词栏，避免文字被浮层从中间截断
  const hideRight = ui.queue && !isMobile

  /** 麦克风按钮 = 歌词开关；移动端对应歌词浮层，桌面端对应右侧栏 */
  const toggleLyrics = () => {
    if (isMobile) {
      if (ui.lyrics) uiStore.closeLyrics()
      else uiStore.openLyrics()
      return
    }
    if (!showLyrics) {
      // 队列抽屉会遮住右侧栏，展开歌词时先收起抽屉
      if (ui.queue) uiStore.closeQueue()
      setShowLyrics(true)
      setTab('lyrics')
    } else if (tab !== 'lyrics') {
      // 面板正在展示相似歌曲，先切回歌词而不是直接收起
      setTab('lyrics')
    } else {
      setShowLyrics(false)
    }
  }
  const lyricsOn = isMobile ? ui.lyrics : showLyrics && tab === 'lyrics'

  return (
    <div className="np">
      <div className="np__bg">
        <div
          className="np__blob np__blob--a"
          style={{ background: `radial-gradient(circle, ${rgbCss(palette.a, 0.85)}, transparent 68%)` }}
        />
        <div
          className="np__blob np__blob--b"
          style={{ background: `radial-gradient(circle, ${rgbCss(palette.b, 0.8)}, transparent 68%)` }}
        />
        <div className="np__veil" />
      </div>

      <div className="np__top">
        <button className="iconbtn" onClick={() => uiStore.closePlayer()} aria-label="收起播放器">
          <IconChevronDown size={22} />
        </button>
        <span className="np__label">正在播放 · 30 秒官方试听</span>
        {/* 队列与更多操作已统一放到下方控制区，这里只留占位保证标题居中 */}
        <span className="np__topspacer" aria-hidden="true" />
      </div>

      <div
        className="np__stage"
        style={(!showLyrics && !isMobile) || hideRight ? { gridTemplateColumns: 'minmax(0,1fr)' } : undefined}
      >
        <div className="np__left">
          <div
            className="np__cover np__cover--swipe"
            style={{ transform: swipe.dx ? `translateX(${swipe.dx}px) rotate(${swipe.dx / 30}deg)` : undefined }}
            {...swipe.handlers}
          >
            <img src={artwork(track.art, 800)} alt={toSimplified(track.t)} />
          </div>

          <div className="np__info">
            <div className="np__title">{toSimplified(track.t)}</div>
            <div className="np__artist">{toSimplified(track.ar)}</div>
            <div className="np__albumline">
              {toSimplified(track.al)}
              {track.y ? ` · ${track.y}` : ''}
              {track.cg ? ` · ${genreLabel(track.cg)}` : ''}
            </div>
          </div>

          <div className="np__controls">
            {ps.error ? (
              <div className="np__error">
                {ps.error}
                <button onClick={() => player.toggle()}>重试</button>
              </div>
            ) : null}
            <Progress />
            <div className="np__ctrls">
              <button
                className={`iconbtn${ps.shuffle ? ' iconbtn--on' : ''}`}
                onClick={() => player.toggleShuffle()}
                aria-label="随机播放"
              >
                <IconShuffle size={19} />
              </button>
              <button className="iconbtn" onClick={() => player.prev()} aria-label="上一首">
                <IconPrev size={24} />
              </button>
              <button className="np__play" onClick={() => player.toggle()} aria-label="播放或暂停">
                {ps.playing ? <IconPause size={24} /> : <IconPlay size={24} />}
              </button>
              <button className="iconbtn" onClick={() => player.next()} aria-label="下一首">
                <IconNext size={24} />
              </button>
              <RepeatButton size={19} />
            </div>

            <div className="np__extra">
              <button
                className={`iconbtn${liked ? ' iconbtn--on' : ''}`}
                onClick={doLike}
                aria-label={liked ? '取消喜欢' : '喜欢这首歌'}
                title="喜欢这首歌"
              >
                <IconHeart size={18} filled={liked} />
              </button>
              <button
                className={`iconbtn${lyricsOn ? ' iconbtn--on' : ''}`}
                onClick={toggleLyrics}
                aria-label={lyricsOn ? '关闭歌词' : '打开歌词'}
                aria-pressed={lyricsOn}
                title={lyricsOn ? '关闭歌词' : '打开歌词'}
              >
                <IconMic size={18} />
              </button>
              <button
                className={`iconbtn${ui.queue ? ' iconbtn--on' : ''}`}
                onClick={() => uiStore.toggleQueue()}
                aria-label="播放队列"
                title="播放队列"
              >
                <IconQueue size={18} />
              </button>
              <button
                className="iconbtn"
                aria-label="更多操作"
                title="更多操作"
                onClick={(e) => openTrackMenu(e, track, ps.queue)}
              >
                <IconMore size={18} />
              </button>
              <span className="np__volume">
                <Volume />
              </span>
            </div>
          </div>

          <div className="np__ai">
            <div className="np__ailabel">
              <IconSparkle size={12} /> 让推荐更准 · 反馈会写入听感画像
            </div>
            <div className="np__aiactions">
              <div className="np__airow">
                <span className="np__aigroup">反馈</span>
                <button className={`np__aibtn${liked ? ' np__aibtn--on' : ''}`} onClick={doLike}>
                  <IconHeart size={14} filled={liked} /> {liked ? '已喜欢' : '喜欢'}
                </button>
                <button className={`np__aibtn${disliked ? ' np__aibtn--danger' : ''}`} onClick={doDislike}>
                  <IconClose size={14} /> 不喜欢
                </button>
                <button className={`np__aibtn${blocked ? ' np__aibtn--danger' : ''}`} onClick={doBlockArtist}>
                  <IconShield size={14} /> {blocked ? '恢复该歌手' : '不再推荐该歌手'}
                </button>
              </div>
              <div className="np__airow">
                <span className="np__aigroup">发现</span>
                <button className="np__aibtn" onClick={openSimilar}>
                  <IconSparkle size={14} /> 推荐相似歌曲
                </button>
                <button className="np__aibtn np__aibtn--primary" onClick={doRadio}>
                  <IconRadio size={14} /> 生成相似电台
                </button>
              </div>
            </div>
            {feedback ? (
              <div className={`np__aistatus${disliked || blocked ? ' np__aistatus--negative' : ''}`}>{feedback}</div>
            ) : null}
          </div>
        </div>

        {showLyrics && !hideRight ? (
          <div className="np__right">
            <div className="np__lyricshead">
              <div className="np__tabs">
                <button
                  className={`np__tab${tab === 'lyrics' ? ' np__tab--on' : ''}`}
                  onClick={() => setTab('lyrics')}
                >
                  歌词
                </button>
                <button
                  className={`np__tab${tab === 'similar' ? ' np__tab--on' : ''}`}
                  onClick={() => setTab('similar')}
                >
                  相似歌曲 · {similar.length}
                </button>
                <button
                  className={`np__tab${tab === 'details' ? ' np__tab--on' : ''}`}
                  onClick={() => setTab('details')}
                >
                  歌曲详情
                </button>
              </div>
              <div className="np__lyricsheadright">
                <span className="np__sourcenote">
                  {tab === 'lyrics' ? '完整歌词 · 来源 LRCLIB' : tab === 'similar' ? '按四轴听感排序' : '曲目元信息'}
                </span>
                <button
                  className="iconbtn np__lyricsclose"
                  onClick={() => setShowLyrics(false)}
                  aria-label="关闭歌词"
                  title="关闭歌词"
                >
                  <IconClose size={16} />
                </button>
              </div>
            </div>
            {tab === 'lyrics' ? (
              <Lyrics track={track} duration={ps.duration || 30} />
            ) : tab === 'details' ? (
              <div className="np__details">
                <div className="np__detrow">
                  <span>曲目</span>
                  <strong>{toSimplified(track.t)}</strong>
                </div>
                <div className="np__detrow">
                  <span>歌手</span>
                  <strong>{toSimplified(track.ar)}</strong>
                </div>
                <div className="np__detrow">
                  <span>专辑</span>
                  <strong>{toSimplified(track.al || '—')}</strong>
                </div>
                <div className="np__detrow">
                  <span>年份 / 流派</span>
                  <strong>
                    {track.y || '—'} · {genreLabel(track.cg || track.g)}
                  </strong>
                </div>
                <div className="np__detrow">
                  <span>完整时长</span>
                  <strong>
                    {Math.floor((track.ms || 0) / 60000)}:
                    {String(Math.floor(((track.ms || 0) % 60000) / 1000)).padStart(2, '0')}
                  </strong>
                </div>
                <div className="np__detrow">
                  <span>可播放范围</span>
                  <strong>30 秒官方试听（片段 {fmtTime(ps.duration || 30)}）</strong>
                </div>
                <div className="np__detrow">
                  <span>曲库 ID</span>
                  <strong>{track.id}</strong>
                </div>
                <div className="np__detactions">
                  <button className="btn btn--ghost btn--sm" onClick={() => copyTrackInfo(track)}>
                    <IconShare size={13} /> 复制信息
                  </button>
                  <button className="btn btn--ghost btn--sm" onClick={() => exportPlaylist(`Echo · ${toSimplified(track.t)}`, ps.queue)}>
                    <IconDownload size={13} /> 导出队列
                  </button>
                  <button className="btn btn--ghost btn--sm" onClick={() => void openInAppleMusic(track)}>
                    <IconApple size={13} /> Apple Music
                  </button>
                </div>
                <div className="np__detlinks">
                  {(['spotify', 'netease', 'qq'] as const).map((p) => (
                    <button key={p} className="linkbtn" onClick={() => openExternal(p, track)}>
                      在 {PROVIDER_LABEL[p]} 搜索
                    </button>
                  ))}
                </div>
                <div className="np__detnote">
                  外部服务只做搜索跳转；本曲目的试听音频来自 Apple Music 公开目录，不含完整曲目。
                </div>
              </div>
            ) : (
              <div className="np__similar">
                <div className="np__similarhead">
                  <button
                    className="btn btn--ghost btn--sm"
                    disabled={!similarQueue.length}
                    onClick={() => playTrack(similarQueue[0], similarQueue, 'similar')}
                  >
                    <IconPlay size={13} /> 播放相似列表
                  </button>
                  <button className="linkbtn" onClick={() => navigate(href.home)}>
                    回到推荐首页
                  </button>
                </div>
                {similar.length ? (
                  similar.map((s) => (
                    <button
                      key={s.track.id}
                      className="np__simrow"
                      onClick={() => playTrack(s.track, similarQueue, 'similar')}
                    >
                      <img src={artwork(s.track.art, 120)} alt="" />
                      <span className="np__simtexts">
                        <span className="np__simtitle">{toSimplified(s.track.t)}</span>
                        <span className="np__simartist">{toSimplified(s.track.ar)}</span>
                        <span className="np__simbasis">
                          {s.basis.slice(0, 2).map((b) => (
                            <span key={b.label}>{basisText(b)}</span>
                          ))}
                        </span>
                      </span>
                      <IconPlay size={14} />
                    </button>
                  ))
                ) : (
                  <div className="np__similarmpty">曲库里暂时没有足够接近的作品。</div>
                )}
              </div>
            )}
          </div>
        ) : null}
      </div>

      {ui.queue ? (
        <div className="qdrawer">
          <div className="qdrawer__body">
            <QueueContent dark onClose={() => uiStore.closeQueue()} />
          </div>
        </div>
      ) : null}
    </div>
  )
}

/* ── 移动端歌词浮层 ───────────────────────────────────── */

export function LyricsOverlay() {
  const ui = useUI()
  const ps = usePlayer()
  const { settings } = useUser()
  const track = ps.current
  const palette = usePalette(settings.dynamicBg ? track?.art : undefined)

  useEffect(() => {
    if (!ui.lyrics) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && uiStore.closeLyrics()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [ui.lyrics])

  if (!ui.lyrics || !track) return null

  return (
    <div className="lyricsoverlay">
      <div className="np__bg">
        <div
          className="np__blob np__blob--a"
          style={{ background: `radial-gradient(circle, ${rgbCss(palette.a, 0.8)}, transparent 68%)` }}
        />
        <div
          className="np__blob np__blob--b"
          style={{ background: `radial-gradient(circle, ${rgbCss(palette.b, 0.75)}, transparent 68%)` }}
        />
        <div className="np__veil" />
      </div>

      <div className="lyricsoverlay__top" style={{ position: 'relative', zIndex: 1 }}>
        <button className="iconbtn" onClick={() => uiStore.closeLyrics()} aria-label="返回">
          <IconChevronDown size={22} />
        </button>
        <div className="lyricsoverlay__cover">
          <img src={artwork(track.art, 120)} alt="" />
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="lyricsoverlay__title">{toSimplified(track.t)}</div>
          <div className="lyricsoverlay__artist">{toSimplified(track.ar)}</div>
        </div>
      </div>

      <div style={{ position: 'relative', zIndex: 1, flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
        <Lyrics track={track} duration={ps.duration || 30} />
      </div>

      <div className="lyricsoverlay__progress" style={{ position: 'relative', zIndex: 1 }}>
        <Progress />
        <div style={{ display: 'flex', justifyContent: 'center', gap: 28, marginTop: 8 }}>
          <button className="iconbtn" onClick={() => player.prev()} aria-label="上一首">
            <IconPrev size={22} />
          </button>
          <button
            className="np__play"
            style={{ width: 46, height: 46 }}
            onClick={() => player.toggle()}
            aria-label="播放或暂停"
          >
            {ps.playing ? <IconPause size={20} /> : <IconPlay size={20} />}
          </button>
          <button className="iconbtn" onClick={() => player.next()} aria-label="下一首">
            <IconNext size={22} />
          </button>
        </div>
      </div>
    </div>
  )
}
