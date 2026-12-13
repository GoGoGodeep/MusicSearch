import { useEffect, useRef, useState } from 'react'
import { player } from '../lib/audio'
import { usePlayer, useProfile, useMediaQuery } from '../lib/hooks'
import { useUser } from '../lib/userstore'
import { uiStore, useUI } from '../lib/ui'
import { usePalette, rgbCss } from '../lib/colors'
import { toggleLike } from '../lib/playback'
import { href, navigate } from '../lib/router'
import { artwork } from '../lib/genres'
import { toSimplified } from '../lib/simplify'
import { Lyrics } from './Lyrics'
import { QueueContent } from './Queue'
import { Progress, Volume, RepeatButton } from './PlayerBar'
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
} from './Icons'

function useSwipe(onLeft: () => void, onRight: () => void) {
  const startX = useRef<number | null>(null)
  const [dx, setDx] = useState(0)
  return {
    dx,
    handlers: {
      onTouchStart: (e: React.TouchEvent) => {
        startX.current = e.touches[0].clientX
      },
      onTouchMove: (e: React.TouchEvent) => {
        if (startX.current === null) return
        setDx(Math.max(-90, Math.min(90, e.touches[0].clientX - startX.current)))
      },
      onTouchEnd: () => {
        if (dx < -60) onLeft()
        else if (dx > 60) onRight()
        startX.current = null
        setDx(0)
      },
    },
  }
}

/* ── 全屏播放器 ───────────────────────────────────────── */

export function NowPlaying() {
  const ui = useUI()
  const ps = usePlayer()
  const profile = useProfile()
  const { settings } = useUser()
  const [showLyrics, setShowLyrics] = useState(true)
  const track = ps.current
  const palette = usePalette(settings.dynamicBg ? track?.art : undefined)
  const isMobile = useMediaQuery('(max-width: 767px)')
  const swipe = useSwipe(
    () => player.next(),
    () => player.prev()
  )

  useEffect(() => {
    if (!ui.player) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (uiStore.getSnapshot().queue) uiStore.closeQueue()
        else uiStore.closePlayer()
      }
      if (e.key === ' ' && !(e.target as HTMLElement)?.closest('input,textarea,button')) {
        e.preventDefault()
        player.toggle()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [ui.player])

  if (!ui.player || !track) return null
  const liked = profile.liked.includes(track.id)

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
        <button className="iconbtn" aria-label="更多操作" onClick={(e) => openTrackMenu(e, track, ps.queue)}>
          <IconMore size={20} />
        </button>
      </div>

      <div
        className="np__stage"
        style={!showLyrics && !isMobile ? { gridTemplateColumns: 'minmax(0,1fr)' } : undefined}
      >
        <div className="np__left">
          <div
            className="np__cover np__cover--swipe"
            style={{ transform: swipe.dx ? `translateX(${swipe.dx}px) rotate(${swipe.dx / 30}deg)` : undefined }}
            {...swipe.handlers}
          >
            <img src={artwork(track.art, 600)} alt={toSimplified(track.t)} />
          </div>

          <div className="np__info">
            <div className="np__title">{toSimplified(track.t)}</div>
            <div className="np__artist">{toSimplified(track.ar)}</div>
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
                onClick={() => toggleLike(track)}
                aria-label="收藏"
              >
                <IconHeart size={18} filled={liked} />
              </button>
              <button
                className={`iconbtn${showLyrics ? ' iconbtn--on' : ''}`}
                onClick={() => (isMobile ? uiStore.openLyrics() : setShowLyrics((v) => !v))}
                aria-label="歌词"
              >
                <IconMic size={18} />
              </button>
              <button
                className={`iconbtn${ui.queue ? ' iconbtn--on' : ''}`}
                onClick={() => uiStore.toggleQueue()}
                aria-label="播放队列"
              >
                <IconQueue size={18} />
              </button>
              <span className="np__volume">
                <Volume />
              </span>
            </div>
          </div>
        </div>

        {showLyrics ? (
          <div className="np__right">
            <div className="np__lyricshead">
              <span className="np__lyricstitle">歌词</span>
              <span style={{ fontSize: 'calc(11px * var(--fs))', color: 'rgba(255,255,255,.4)' }}>完整歌词 · 来源 LRCLIB</span>
            </div>
            <Lyrics track={track} duration={ps.duration || 30} />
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
          <button className="np__play" style={{ width: 46, height: 46 }} onClick={() => player.toggle()} aria-label="播放或暂停">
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
