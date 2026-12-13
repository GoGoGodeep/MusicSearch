import { useEffect, useRef, useState } from 'react'
import { player } from '../lib/audio'
import { usePlayer, useProfile, toast } from '../lib/hooks'
import { uiStore, useUI } from '../lib/ui'
import { toggleLike } from '../lib/playback'
import { href, navigate } from '../lib/router'
import { artwork } from '../lib/genres'
import { toSimplified } from '../lib/simplify'
import { openTrackMenu } from './Menus'
import {
  IconPlay,
  IconPause,
  IconNext,
  IconPrev,
  IconShuffle,
  IconRepeat,
  IconRepeatOne,
  IconHeart,
  IconVolume,
  IconMute,
  IconQueue,
  IconMic,
  IconDevices,
  IconChevronDown,
  IconNote,
  IconMonitor,
  IconPhone,
  IconSpeaker,
  IconMore,
} from './Icons'

export function fmtTime(sec: number) {
  if (!Number.isFinite(sec) || sec < 0) return '0:00'
  return `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`
}

/* ── 进度条 ───────────────────────────────────────────── */

export function Progress() {
  const ps = usePlayer()
  const ref = useRef<HTMLDivElement>(null)
  const dur = ps.duration || 30

  const seek = (clientX: number) => {
    const el = ref.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    if (rect.width <= 0) return
    player.seek(Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)))
  }

  return (
    <div className="progress">
      <span className="progress__time">{fmtTime(ps.progress * dur)}</span>
      <div
        className="progress__bar"
        ref={ref}
        onPointerDown={(e) => {
          seek(e.clientX)
          const move = (ev: PointerEvent) => seek(ev.clientX)
          const up = () => {
            window.removeEventListener('pointermove', move)
            window.removeEventListener('pointerup', up)
          }
          window.addEventListener('pointermove', move)
          window.addEventListener('pointerup', up)
        }}
      >
        <div className="progress__track">
          <div className="progress__fill" style={{ width: `${ps.progress * 100}%` }}>
            <span className="progress__knob" />
          </div>
        </div>
      </div>
      <span className="progress__time progress__time--r">{fmtTime(dur)}</span>
    </div>
  )
}

/* ── 音量 ─────────────────────────────────────────────── */

export function Volume() {
  const ps = usePlayer()
  const ref = useRef<HTMLDivElement>(null)
  const set = (clientX: number) => {
    const el = ref.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    player.setVolume(Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)))
  }
  return (
    <div className="volume">
      <button className="iconbtn" onClick={() => player.toggleMute()} aria-label="静音">
        {ps.muted || ps.volume === 0 ? <IconMute size={16} /> : <IconVolume size={16} level={ps.volume} />}
      </button>
      <div
        className="volume__bar"
        ref={ref}
        onPointerDown={(e) => {
          set(e.clientX)
          const move = (ev: PointerEvent) => set(ev.clientX)
          const up = () => {
            window.removeEventListener('pointermove', move)
            window.removeEventListener('pointerup', up)
          }
          window.addEventListener('pointermove', move)
          window.addEventListener('pointerup', up)
        }}
      >
        <div className="volume__track">
          <div className="volume__fill" style={{ width: `${ps.muted ? 0 : ps.volume * 100}%` }} />
        </div>
      </div>
    </div>
  )
}

/* ── 设备切换 ─────────────────────────────────────────── */

const DEVICES = [
  { id: 'web', name: '此电脑 · 网页播放器', icon: IconMonitor, hint: '正在播放' },
  { id: 'phone', name: 'iPhone 15 Pro', icon: IconPhone, hint: 'Echo 应用' },
  { id: 'speaker', name: '客厅音箱', icon: IconSpeaker, hint: 'Wi-Fi 连接' },
]

export function DevicesPopover({ dark }: { dark?: boolean }) {
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState('web')
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    window.addEventListener('pointerdown', onDown)
    return () => window.removeEventListener('pointerdown', onDown)
  }, [open])

  return (
    <div style={{ position: 'relative' }} ref={ref}>
      <button
        className={`iconbtn${active !== 'web' ? ' iconbtn--on' : ''}`}
        onClick={() => setOpen((v) => !v)}
        aria-label="设备切换"
      >
        <IconDevices size={16} />
      </button>
      {open ? (
        <div
          className="menu"
          style={{
            position: 'absolute',
            bottom: 'calc(100% + 10px)',
            right: 0,
            left: 'auto',
            top: 'auto',
            ...(dark ? { background: '#282828', color: '#fff', borderColor: 'rgba(255,255,255,.1)' } : {}),
          }}
        >
          <div className="menu__label" style={dark ? { color: 'rgba(255,255,255,.5)' } : undefined}>
            连接到设备
          </div>
          {DEVICES.map((d) => {
            const Icon = d.icon
            const on = active === d.id
            return (
              <button
                key={d.id}
                className="menu__item"
                style={on ? { color: 'var(--accent)' } : dark ? { color: '#fff' } : undefined}
                onClick={() => {
                  setActive(d.id)
                  setOpen(false)
                  toast(d.id === 'web' ? '已切换到此电脑' : `已连接到「${d.name}」（演示）`)
                }}
              >
                <Icon size={16} />
                <span style={{ flex: 1 }}>
                  {d.name}
                  <span style={{ display: 'block', fontSize: 'calc(10.5px * var(--fs))', color: on ? 'var(--accent)' : 'var(--text-3)' }}>
                    {on ? '正在播放' : d.hint}
                  </span>
                </span>
              </button>
            )
          })}
        </div>
      ) : null}
    </div>
  )
}

/* ── 循环按钮 ─────────────────────────────────────────── */

export function RepeatButton({ size = 16 }: { size?: number }) {
  const ps = usePlayer()
  return (
    <button
      className={`iconbtn${ps.repeat !== 'off' ? ' iconbtn--on' : ''}`}
      onClick={() => {
        player.toggleRepeat()
        const next = player.getSnapshot().repeat
        toast(next === 'off' ? '循环已关闭' : next === 'all' ? '列表循环' : '单曲循环')
      }}
      aria-label="循环模式"
      style={{ position: 'relative' }}
    >
      {ps.repeat === 'one' ? <IconRepeatOne size={size} /> : <IconRepeat size={size} />}
    </button>
  )
}

/* ── 桌面底部播放栏 ───────────────────────────────────── */

export function PlayerBar() {
  const ps = usePlayer()
  const profile = useProfile()
  const ui = useUI()
  const track = ps.current
  const liked = track ? profile.liked.includes(track.id) : false

  // 试听加载 / 播放失败时给出可见提示
  useEffect(() => {
    if (ps.error) toast(ps.error)
  }, [ps.error])

  return (
    <div className="playerbar">
      <div className="playerbar__now" onClick={() => track && uiStore.openPlayer()}>
        <div className={`playerbar__art${track ? '' : ' playerbar__art--empty'}`}>
          {track ? <img src={artwork(track.art, 120)} alt="" /> : <IconNote size={20} />}
        </div>
        <div className="playerbar__info">
          <div className="playerbar__title">{track ? toSimplified(track.t) : '未在播放'}</div>
          <div className="playerbar__artist">
            {track ? toSimplified(track.ar) : '选择一首开始'}
          </div>
        </div>
        {track ? (
          <button
            className={`iconbtn${liked ? ' iconbtn--on' : ''}`}
            style={{ width: 30, height: 30 }}
            aria-label="收藏"
            onClick={(e) => {
              e.stopPropagation()
              toggleLike(track)
            }}
          >
            <IconHeart size={15} filled={liked} />
          </button>
        ) : null}
      </div>

      <div className="playerbar__center">
        <div className="playerbar__ctrls">
          <button
            className={`iconbtn${ps.shuffle ? ' iconbtn--on' : ''}`}
            onClick={() => player.toggleShuffle()}
            aria-label="随机播放"
          >
            <IconShuffle size={16} />
          </button>
          <button className="iconbtn" onClick={() => player.prev()} aria-label="上一首">
            <IconPrev size={18} />
          </button>
          <button
            className="playbtn"
            onClick={() => (track ? player.toggle() : undefined)}
            aria-label="播放或暂停"
            style={!track ? { opacity: 0.4, pointerEvents: 'none' } : undefined}
          >
            {ps.playing ? <IconPause size={16} /> : <IconPlay size={16} />}
          </button>
          <button className="iconbtn" onClick={() => player.next()} aria-label="下一首">
            <IconNext size={18} />
          </button>
          <RepeatButton />
        </div>
        <Progress />
      </div>

      <div className="playerbar__right">
        <button
          className="iconbtn playerbar__panelbtn"
          onClick={() => track && uiStore.openPlayer()}
          aria-label="歌词"
          style={!track ? { opacity: 0.4, pointerEvents: 'none' } : undefined}
        >
          <IconMic size={16} />
        </button>
        <button
          className={`iconbtn playerbar__panelbtn${ui.panel === 'playing' ? ' iconbtn--on' : ''}`}
          onClick={() => uiStore.togglePanel('playing')}
          aria-label="正在播放面板"
        >
          <IconNote size={16} />
        </button>
        <button
          className={`iconbtn${ui.panel === 'queue' ? ' iconbtn--on' : ''}`}
          onClick={() => {
            // 宽屏切换右侧面板；中屏 / 窄屏打开全屏播放器的队列抽屉
            if (window.matchMedia('(min-width: 1440px)').matches) uiStore.togglePanel('queue')
            else {
              uiStore.openPlayer()
              uiStore.openQueue()
            }
          }}
          aria-label="播放队列"
        >
          <IconQueue size={16} />
        </button>
        <Volume />
        <button
          className="iconbtn"
          onClick={() => track && uiStore.openPlayer()}
          aria-label="展开播放器"
          style={!track ? { opacity: 0.4, pointerEvents: 'none' } : undefined}
        >
          <IconChevronDown size={17} style={{ transform: 'rotate(180deg)' }} />
        </button>
        {track ? (
          <button
            className="iconbtn"
            aria-label="更多"
            onClick={(e) => openTrackMenu(e, track, ps.queue)}
          >
            <IconMore size={16} />
          </button>
        ) : null}
      </div>
    </div>
  )
}
