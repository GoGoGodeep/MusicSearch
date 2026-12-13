import { useEffect, useRef, useState } from 'react'
import type { Route } from '../lib/router'
import { href, navigate } from '../lib/router'
import { useUser, userStore } from '../lib/userstore'
import { useProfile, usePlayer } from '../lib/hooks'
import { uiStore } from '../lib/ui'
import { player } from '../lib/audio'
import { artwork } from '../lib/genres'
import { toSimplified } from '../lib/simplify'
import { PlaylistCover } from './TrackList'
import {
  IconHome,
  IconSearch,
  IconCompass,
  IconLibrary,
  IconUser,
  IconHeart,
  IconPlus,
  IconWave,
  IconSettings,
  IconChevronLeft,
  IconChevronRight,
  IconSun,
  IconMoon,
  IconPlay,
  IconPause,
  IconNext,
  IconCheck,
  IconSparkle,
  IconApple,
} from './Icons'

/* ── 桌面侧边栏 ───────────────────────────────────────── */

export function Sidebar({ route }: { route: Route }) {
  const user = useUser()
  const profile = useProfile()

  const nav = [
    { id: 'home', label: '推荐', icon: IconHome, to: href.home },
    { id: 'playlists', label: '歌单', icon: IconLibrary, to: href.playlists },
    { id: 'persona', label: '画像', icon: IconSparkle, to: href.persona },
  ]
  const activeId = route.name === 'playlist' ? 'playlists' : route.name

  return (
    <aside className="sidebar">
      <div className="brand" onClick={() => navigate(href.home)}>
        <div className="brand__mark">
          <IconWave size={18} />
        </div>
        <div className="brand__text">
          <div className="brand__name">Echo</div>
          <div className="brand__sub">音乐</div>
        </div>
      </div>

      <nav className="nav">
        {nav.map((n) => {
          const Icon = n.icon
          return (
            <button
              key={n.id}
              className={`nav__item${activeId === n.id ? ' nav__item--on' : ''}`}
              onClick={() => navigate(n.to)}
            >
              <Icon size={19} />
              <span className="nav__label">{n.label}</span>
            </button>
          )
        })}
      </nav>

      <div className="side__label">
        <span>我的音乐</span>
        <button aria-label="新建歌单" onClick={() => uiStore.openModal({ type: 'createPlaylist' })}>
          <IconPlus size={15} />
        </button>
      </div>

      <div className="side__scroll">
        <button
          className={`side__pl${route.name === 'profile' ? ' side__pl--on' : ''}`}
          onClick={() => navigate(href.profile)}
        >
          <span className="side__plcover side__plcover--liked">
            <IconHeart size={17} filled />
          </span>
          <span className="side__pltext">
            <span className="side__plname">我喜欢的音乐</span>
            <span className="side__plsub">已收藏 · {profile.liked.length} 首</span>
          </span>
        </button>

        {user.playlists.map((pl) => (
          <button
            key={pl.id}
            className={`side__pl${route.name === 'playlist' && route.id === pl.id ? ' side__pl--on' : ''}`}
            onClick={() => navigate(href.playlist(pl.id))}
          >
            <PlaylistCover tracks={pl.tracks} />
            <span className="side__pltext">
              <span className="side__plname">{toSimplified(pl.name)}</span>
              <span className="side__plsub">歌单 · {pl.tracks.length} 首</span>
            </span>
          </button>
        ))}

        {user.playlists.length === 0 ? (
          <div style={{ padding: '10px 12px', fontSize: 'calc(12px * var(--fs))', color: 'var(--text-3)', lineHeight: 1.8 }} className="side__pltext">
            链接 Apple Music 导入歌单，开启基于歌单的推荐。
          </div>
        ) : null}
      </div>

      <button
        className="nav__item"
        onClick={() => uiStore.openModal({ type: 'appleMusic' })}
      >
        <IconApple size={18} />
        <span className="nav__label">链接 Apple Music</span>
      </button>
      <button
        className={`nav__item${route.name === 'profile' ? ' nav__item--on' : ''}`}
        onClick={() => navigate(href.profile)}
      >
        <IconUser size={18} />
        <span className="nav__label">我的</span>
      </button>
      <button
        className={`nav__item${route.name === 'settings' ? ' nav__item--on' : ''}`}
        onClick={() => navigate(href.settings)}
      >
        <IconSettings size={18} />
        <span className="nav__label">设置</span>
      </button>
      <div className="side__foot">
        30 秒官方试听 · 歌词来自 LRCLIB<br />
        数据仅存本机
      </div>
    </aside>
  )
}

/* ── 用户头像（设置头像后显示图片，否则首字母占位） ───── */

export function UserAvatar({ size = 32, className = '' }: { size?: number; className?: string }) {
  const user = useUser()
  const letter = (user.settings.displayName || 'E').slice(0, 1).toUpperCase()
  if (user.settings.avatar) {
    return (
      <img
        className={`avatar ${className}`}
        src={user.settings.avatar}
        alt={user.settings.displayName}
        style={{ width: size, height: size, objectFit: 'cover' }}
      />
    )
  }
  return (
    <span className={`avatar ${className}`} style={{ width: size, height: size, fontSize: size * 0.4 }}>
      {letter}
    </span>
  )
}

/* ── 顶栏 ─────────────────────────────────────────────── */

export function TopBar({ title, scrolled }: { title: string; scrolled: boolean }) {
  const user = useUser()
  const [menuOpen, setMenuOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const theme = user.settings.theme

  useEffect(() => {
    if (!menuOpen) return
    const onDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setMenuOpen(false)
    }
    window.addEventListener('pointerdown', onDown)
    return () => window.removeEventListener('pointerdown', onDown)
  }, [menuOpen])

  const resolved =
    theme === 'system'
      ? window.matchMedia('(prefers-color-scheme: light)').matches
        ? 'light'
        : 'dark'
      : theme

  return (
    <div className={`topbar${scrolled ? ' topbar--scrolled' : ''}`}>
      <div className="topbar__nav">
        <button className="topbar__navbtn" onClick={() => window.history.back()} aria-label="后退">
          <IconChevronLeft size={17} />
        </button>
        <button className="topbar__navbtn" onClick={() => window.history.forward()} aria-label="前进">
          <IconChevronRight size={17} />
        </button>
      </div>
      <span className="topbar__title">{title}</span>
      <div className="topbar__spacer" />

      <button
        className="iconbtn"
        aria-label="切换主题"
        onClick={() => userStore.setSettings({ theme: resolved === 'dark' ? 'light' : 'dark' })}
      >
        {resolved === 'dark' ? <IconSun size={17} /> : <IconMoon size={17} />}
      </button>

      <div style={{ position: 'relative' }} ref={ref}>
        <button className="avatar-btn" onClick={() => setMenuOpen((v) => !v)} aria-label="用户菜单">
          <UserAvatar />
        </button>
        {menuOpen ? (
          <div className="menu" style={{ position: 'absolute', top: 'calc(100% + 10px)', right: 0, left: 'auto' }}>
            <button className="menu__item" onClick={() => { setMenuOpen(false); navigate(href.profile) }}>
              <IconUser size={16} /> 个人中心
            </button>
            <button className="menu__item" onClick={() => { setMenuOpen(false); navigate(href.persona) }}>
              <IconSparkle size={16} /> 听感画像
            </button>
            <button className="menu__item" onClick={() => { setMenuOpen(false); navigate(href.settings) }}>
              <IconSettings size={16} /> 设置
            </button>
            <div className="menu__sep" />
            <div className="menu__label">外观</div>
            {(['dark', 'light', 'system'] as const).map((t) => (
              <button
                key={t}
                className="menu__item"
                onClick={() => userStore.setSettings({ theme: t })}
              >
                {t === 'dark' ? <IconMoon size={16} /> : t === 'light' ? <IconSun size={16} /> : <IconSettings size={16} />}
                <span style={{ flex: 1 }}>{t === 'dark' ? '深色' : t === 'light' ? '浅色' : '跟随系统'}</span>
                {theme === t ? <IconCheck size={15} /> : null}
              </button>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  )
}

/* ── 移动端底部导航 ───────────────────────────────────── */

export function MobileTabBar({ route }: { route: Route }) {
  const tabs = [
    { id: 'home', label: '推荐', icon: IconHome, to: href.home },
    { id: 'playlists', label: '歌单', icon: IconLibrary, to: href.playlists },
    { id: 'persona', label: '画像', icon: IconSparkle, to: href.persona },
    { id: 'profile', label: '我的', icon: IconUser, to: href.profile },
  ]
  const activeId =
    route.name === 'playlist'
      ? 'playlists'
      : route.name === 'settings'
        ? 'profile'
        : route.name

  return (
    <nav className="mobilebar">
      <div className="mobilebar__items">
        {tabs.map((t) => {
          const Icon = t.icon
          return (
            <button
              key={t.id}
              className={`mobilebar__item${activeId === t.id ? ' mobilebar__item--on' : ''}`}
              onClick={() => navigate(t.to)}
            >
              <Icon size={21} />
              {t.label}
            </button>
          )
        })}
      </div>
    </nav>
  )
}

/* ── 移动端迷你播放器 ─────────────────────────────────── */

export function MiniPlayer() {
  const ps = usePlayer()
  const track = ps.current
  if (!track) return null
  return (
    <div className="miniplayer" onClick={() => uiStore.openPlayer()}>
      <div className="miniplayer__art">
        <img src={artwork(track.art, 120)} alt="" />
      </div>
      <div className="miniplayer__texts">
        <div className="miniplayer__title">{toSimplified(track.t)}</div>
        <div className="miniplayer__artist">{toSimplified(track.ar)}</div>
      </div>
      <button
        className="iconbtn"
        aria-label="播放或暂停"
        onClick={(e) => {
          e.stopPropagation()
          player.toggle()
        }}
      >
        {ps.playing ? <IconPause size={20} /> : <IconPlay size={20} />}
      </button>
      <button
        className="iconbtn"
        aria-label="下一首"
        onClick={(e) => {
          e.stopPropagation()
          player.next()
        }}
      >
        <IconNext size={20} />
      </button>
      <div className="miniplayer__progress">
        <div className="miniplayer__progressfill" style={{ width: `${ps.progress * 100}%` }} />
      </div>
    </div>
  )
}
