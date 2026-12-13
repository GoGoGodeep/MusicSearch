/**
 * 应用外壳
 * ---------------------------------------------------------------
 * 侧栏：发现（首页推荐 / 智能电台 / 听感画像）
 *       音乐库（收藏 / 歌单）
 *       底部（平台连接 / 个人中心 / 设置）
 * 桌面侧栏可折叠为图标栏；顶栏 64px，保留前进后退、全局搜索、主题与头像。
 */
import { useEffect, useRef, useState } from 'react'
import type { ComponentType } from 'react'
import type { Route } from '../lib/router'
import { href, navigate, navIdOf } from '../lib/router'
import { useUser, userStore } from '../lib/userstore'
import { useProfile, usePlayer } from '../lib/hooks'
import { uiStore } from '../lib/ui'
import { player } from '../lib/audio'
import { useSwipe } from '../lib/gestures'
import { artwork } from '../lib/genres'
import { toSimplified } from '../lib/simplify'
import {
  IconHome,
  IconSearch,
  IconLibrary,
  IconUser,
  IconHeart,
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
  IconRadio,
  IconPanelLeft,
} from './Icons'

/* ── 桌面侧边栏 ───────────────────────────────────────── */

interface NavItem {
  id: string
  label: string
  icon: ComponentType<{ size?: number }>
  to: string
  count?: number
}

export function Sidebar({ route }: { route: Route }) {
  const user = useUser()
  const profile = useProfile()
  const active = navIdOf(route)
  const rail = user.settings.rail

  const groups: { label: string; items: NavItem[] }[] = [
    {
      label: '发现',
      items: [
        { id: 'home', label: '首页推荐', icon: IconHome, to: href.home },
        { id: 'radio', label: '智能电台', icon: IconRadio, to: href.radio },
        { id: 'persona', label: '听感画像', icon: IconSparkle, to: href.persona },
      ],
    },
    {
      label: '音乐库',
      items: [
        { id: 'liked', label: '收藏', icon: IconHeart, to: href.liked, count: profile.liked.length },
        { id: 'playlists', label: '歌单', icon: IconLibrary, to: href.playlists, count: user.playlists.length },
      ],
    },
  ]

  return (
    <aside className={`sidebar${rail ? ' sidebar--rail' : ''}`}>
      <div className="brand">
        <button
          className="brand__mark"
          onClick={() => navigate(href.home)}
          aria-label="Echo 首页"
          title="Echo"
        >
          <img src="/app-icon.png" alt="" />
        </button>
        {!rail ? (
          <div className="brand__text">
            <div className="brand__name">Echo</div>
            <div className="brand__sub">音乐发现</div>
          </div>
        ) : null}
        <button
          className="sidebar__collapse"
          onClick={() => userStore.setSettings({ rail: !rail })}
          aria-label={rail ? '展开侧栏' : '收起侧栏'}
          title={rail ? '展开侧栏' : '收起侧栏'}
        >
          <IconPanelLeft size={16} />
        </button>
      </div>

      {/* 导航与底部入口放在同一列里，桌面端整列水平居中（见 app.css v15 段） */}
      <div className="side__col">
        <nav className="nav">
          {groups.map((g) => (
            <div className="nav__group" key={g.label}>
              {!rail ? <div className="nav__grouplabel">{g.label}</div> : <div className="nav__groupsep" />}
              {g.items.map((n) => {
                const Icon = n.icon
                return (
                  <button
                    key={n.id}
                    className={`nav__item${active === n.id ? ' nav__item--on' : ''}`}
                    onClick={() => navigate(n.to)}
                    title={rail ? n.label : undefined}
                    aria-current={active === n.id ? 'page' : undefined}
                  >
                    <Icon size={23} />
                    {!rail ? (
                      // 标签与计数收进同一个行内块：磁贴模式下两者一起居中，行内模式下计数仍被推到最右
                      <span className="nav__labelwrap">
                        <span className="nav__label">{n.label}</span>
                        {n.count ? <span className="nav__count">{n.count}</span> : null}
                      </span>
                    ) : null}
                  </button>
                )
              })}
            </div>
          ))}
        </nav>

        <div className="side__bottom">
          <button
            className={`nav__item nav__item--plain${user.amLink ? ' nav__item--linked' : ''}`}
            onClick={() => uiStore.openModal({ type: 'appleMusic' })}
            title={rail ? '平台连接' : undefined}
          >
            <IconApple size={21} />
            {!rail ? (
              <>
                <span className="nav__label">平台连接</span>
                <span className={`side__status${user.amLink ? ' side__status--on' : ''}`}>
                  {user.amLink ? '已连接' : '未连接'}
                </span>
              </>
            ) : null}
          </button>
          <button
            className={`usercard${active === 'profile' ? ' usercard--on' : ''}`}
            onClick={() => navigate(href.profile)}
            aria-label="个人中心"
            title={rail ? '个人中心' : undefined}
          >
            <UserAvatar size={32} />
            {!rail ? (
              <span className="usercard__texts">
                <span className="usercard__name">{toSimplified(user.settings.displayName)}</span>
                <span className="usercard__sub">个人中心</span>
              </span>
            ) : null}
          </button>
          <button
            className={`nav__item${active === 'settings' ? ' nav__item--on' : ''}`}
            onClick={() => navigate(href.settings)}
            title={rail ? '设置' : undefined}
          >
            <IconSettings size={21} />
            {!rail ? <span className="nav__label">设置</span> : null}
          </button>
        </div>
      </div>
    </aside>
  )
}

/* ── 用户头像 ─────────────────────────────────────────── */

export function UserAvatar({ size = 38, className = '' }: { size?: number; className?: string }) {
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

      <button className="topbar__search" onClick={() => uiStore.openSearch()} aria-label="全局搜索">
        <IconSearch size={16} />
        <span className="topbar__searchtext">搜索歌曲、歌手、专辑、流派</span>
        <span className="topbar__kbd">/</span>
      </button>

      <div className="topbar__spacer" />
      <span className="topbar__title">{title}</span>

      <button
        className="iconbtn"
        aria-label="切换主题"
        onClick={() => userStore.setSettings({ theme: resolved === 'dark' ? 'light' : 'dark' })}
        title={resolved === 'dark' ? '切换到浅色' : '切换到深色'}
      >
        {resolved === 'dark' ? <IconSun size={20} /> : <IconMoon size={20} />}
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
              <button key={t} className="menu__item" onClick={() => userStore.setSettings({ theme: t })}>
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
  const active = navIdOf(route)
  // 底部五栏，听感画像固定在正中：首页 / 智能电台 / 画像 / 歌单 / 我的。
  // 收藏、设置与平台连接仍收进「我的」。
  const tabs: (NavItem & { center?: boolean })[] = [
    { id: 'home', label: '首页', icon: IconHome, to: href.home },
    { id: 'radio', label: '智能电台', icon: IconRadio, to: href.radio },
    { id: 'persona', label: '听感画像', icon: IconSparkle, to: href.persona, center: true },
    { id: 'playlists', label: '歌单', icon: IconLibrary, to: href.playlists },
    { id: 'profile', label: '我的', icon: IconUser, to: href.profile },
  ]
  // 只有「我的」下的二级页需要归并；歌单详情由 navIdOf 归到 playlists，
  // 画像是一级入口，不能被归并到「我的」，否则点歌单/画像时高亮不跟随。
  const MINE = new Set(['liked', 'settings'])
  const TAB_IDS = new Set(tabs.map((t) => t.id))
  const activeId = MINE.has(active) ? 'profile' : TAB_IDS.has(active) ? active : ''

  return (
    <nav className="mobilebar">
      <div className="mobilebar__items">
        {tabs.map((t) => {
          const Icon = t.icon
          return (
            <button
              key={t.id}
              className={`mobilebar__item${t.center ? ' mobilebar__item--center' : ''}${activeId === t.id ? ' mobilebar__item--on' : ''}`}
              onClick={() => navigate(t.to)}
              aria-current={activeId === t.id ? 'page' : undefined}
              aria-label={t.label}
            >
              <Icon size={22} />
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
  // 上滑进入全屏、左右滑动切歌；点击等价入口保留（上滑不是唯一方式）
  const swipe = useSwipe({
    onUp: () => uiStore.openPlayer(),
    onTap: () => uiStore.openPlayer(),
    onLeft: () => player.next(),
    onRight: () => player.prev(),
    threshold: 34,
  })
  if (!track) return null
  return (
    <div
      className="miniplayer"
      aria-label="迷你播放器：点击或上滑进入全屏，左右滑动切歌"
      onPointerDown={swipe.onPointerDown}
      onPointerMove={swipe.onPointerMove}
      onPointerUp={swipe.onPointerUp}
      onPointerCancel={swipe.onPointerCancel}
      onClick={swipe.guardClick(() => uiStore.openPlayer())}
    >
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
