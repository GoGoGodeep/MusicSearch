import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Library } from './lib/types'
import { fetchFreshLibrary, getCachedLibrary, primeLibrary } from './lib/api'
import { readCachedLibrary, writeCachedLibrary } from './lib/libcache'
import { mark } from './lib/perf'
import { installPrivacyLifecycle } from './lib/privacy'
import { backupApi } from './lib/backup'
import { installImageFallback } from './lib/img'
import { buildCatalog } from './lib/catalog'
import { buildGenreProfiles, radioFrom } from './lib/engine'
import { useProfile, usePlayer, useToastState, toast, toastStore } from './lib/hooks'
import { useUser, userStore, hydrateUserStore } from './lib/userstore'
import { profileStore, hydrateProfile } from './lib/profile'
import { player } from './lib/audio'
import { playTrack, toggleLike } from './lib/playback'
import { useRoute, href, navigate } from './lib/router'
import { useUI, uiStore } from './lib/ui'
import { artwork } from './lib/genres'
import { toSimplified } from './lib/simplify'
import { Sidebar, TopBar, MobileTabBar, MiniPlayer } from './components/Chrome'
import { PlayerBar } from './components/PlayerBar'
import { NowPlaying, LyricsOverlay } from './components/NowPlaying'
import { QueueContent } from './components/Queue'
import { TrackMenu, ModalRoot, registerMenuCatalog } from './components/Menus'
import { Empty, RowSkeletons } from './components/States'
import { Welcome, PreferenceWizard } from './components/Onboarding'
import { SearchOverlay, SearchView } from './components/Search'
import { Home } from './views/Home'
import { Explore } from './views/Explore'
import { Radio } from './views/Radio'
import { Liked } from './views/Liked'
import { Recent } from './views/Recent'
import { Artists } from './views/Artists'
import { Playlists } from './views/Playlists'
import { PlaylistDetail } from './views/PlaylistDetail'
import { Profile } from './views/Profile'

/** 非首屏重页面按需加载，减少首屏 JS 体积（画像页含 Canvas 海报生成） */
const Persona = lazy(() => import('./views/Persona').then((m) => ({ default: m.Persona })))
const Settings = lazy(() => import('./views/Settings').then((m) => ({ default: m.Settings })))
const AISearch = lazy(() => import('./views/AISearch').then((m) => ({ default: m.AISearch })))
import { IconWave, IconNote, IconHeart, IconClose, IconChevronDown } from './components/Icons'

/* 右侧面板：正在播放 */
function PanelPlaying() {
  const ps = usePlayer()
  const profile = useProfile()
  const track = ps.current
  if (!track) {
    return <Empty icon={<IconNote size={36} />} title="未在播放" desc="选择一首歌曲，这里会显示播放详情。" />
  }
  const liked = profile.liked.includes(track.id)
  const next = ps.queue[ps.index + 1]
  return (
    <div>
      <div className="np-card__cover" onClick={() => uiStore.openPlayer()}>
        <img src={artwork(track.art, 500)} alt={toSimplified(track.t)} />
      </div>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="np-card__title" onClick={() => uiStore.openPlayer()}>{toSimplified(track.t)}</div>
          <div className="np-card__artist">{toSimplified(track.ar)}</div>
        </div>
        <button className={`iconbtn${liked ? ' iconbtn--on' : ''}`} aria-label="收藏" onClick={() => toggleLike(track)}>
          <IconHeart size={17} filled={liked} />
        </button>
      </div>
      <button className="btn btn--ghost btn--sm" style={{ marginTop: 16, width: '100%' }} onClick={() => uiStore.openPlayer()}>
        <IconChevronDown size={14} style={{ transform: 'rotate(180deg)' }} /> 打开全屏播放器
      </button>
      {next ? (
        <div className="np-card__next">
          <div className="np-card__nextlabel">接下来</div>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', cursor: 'pointer' }} onClick={() => player.jumpTo(ps.index + 1)}>
            <img src={artwork(next.art, 80)} alt="" style={{ width: 40, height: 40, borderRadius: 6 }} />
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 'calc(13px * var(--fs))', fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{toSimplified(next.t)}</div>
              <div style={{ fontSize: 'calc(11.5px * var(--fs))', color: 'var(--text-2)' }}>{toSimplified(next.ar)}</div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}

const TITLES: Record<string, string> = {
  home: '首页推荐',
  explore: '音乐探索',
  radio: '智能电台',
  playlist: '歌单详情',
  playlists: '歌单',
  liked: '收藏',
  recent: '最近播放',
  artists: '关注歌手',
  profile: '个人中心',
  settings: '设置',
  persona: '听感画像',
  search: '搜索',
  ai: 'AI 搜索',
  prefs: '偏好设置',
}

/** 首屏骨架：导航、顶栏、播放器先渲染，曲库与目录在后台就绪后再换入真实内容 */
function BootSkeleton() {
  // 标记骨架确实渲染过：自动化验证与性能面板据此区分「骨架」与「空白」
  useEffect(() => {
    document.documentElement.dataset.bootSkeleton = '1'
    return () => {
      delete document.documentElement.dataset.bootSkeleton
    }
  }, [])
  return (
    <div className="view__inner boot-skel" aria-busy="true" aria-label="正在装载曲库">
      <div className="boot-skel__hero">
        <div className="boot-skel__lines">
          <div className="skeleton" style={{ height: 12, width: '38%' }} />
          <div className="skeleton" style={{ height: 34, width: '68%', marginTop: 14 }} />
          <div className="skeleton" style={{ height: 13, width: '46%', marginTop: 12 }} />
          <div className="boot-skel__btns">
            <div className="skeleton" style={{ height: 36, width: 92, borderRadius: 99 }} />
            <div className="skeleton" style={{ height: 36, width: 92, borderRadius: 99 }} />
          </div>
        </div>
        <div className="skeleton boot-skel__cover" />
      </div>
      <div className="boot-skel__chips">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="skeleton" style={{ height: 32, width: 74, borderRadius: 99 }} />
        ))}
      </div>
      <div className="boot-skel__grid">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="boot-skel__card">
            <div className="skeleton boot-skel__art" />
            <div className="skeleton" style={{ height: 12, width: '72%', marginTop: 10 }} />
            <div className="skeleton" style={{ height: 10, width: '44%', marginTop: 7 }} />
          </div>
        ))}
      </div>
      <div className="boot-skel__note">正在装载曲库与听感特征…可以先打开搜索或稍等片刻</div>
    </div>
  )
}

export default function App() {
  const [lib, setLib] = useState<Library | null>(() => getCachedLibrary())
  const [err, setErr] = useState<string | null>(null)
  const [fromCache, setFromCache] = useState(false)
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine))
  const [scrolled, setScrolled] = useState(false)
  const scrollRef = useRef<HTMLDivElement>(null)

  const route = useRoute()
  const ui = useUI()
  const profile = useProfile()
  const ps = usePlayer()
  const user = useUser()
  const { settings } = user
  const toastState = useToastState()
  const autoPanel = useRef(false)

  const routeKey = JSON.stringify(route)

  /**
   * 分两步装载：先读 IndexedDB 缓存立即渲染，再走网络校验。
   * 网络失败但有缓存时保持可用，只提示「离线/缓存」而不是整页报错。
   */
  const load = useCallback(() => {
    setErr(null)
    mark('boot:start')
    // 缓存与网络并行：缓存先到就先渲染，网络只在版本变化时替换，
    // 避免「先等 IndexedDB 再发请求」把冷启动串行化。
    let cached: Library | null = null
    /** 是否已经有内容上屏（缓存或网络），避免两条路径互相覆盖判断 */
    let shown = false
    const cacheTask = readCachedLibrary()
      .then((c) => {
        cached = c
        if (c && !shown) {
          shown = true
          primeLibrary(c)
          setLib(c)
          setFromCache(true)
          mark('lib:cache')
        }
        return c
      })
      .catch(() => null)

    const netTask = fetchFreshLibrary()
      .then((fresh) => {
        mark('lib:ready')
        return fresh
      })
      .catch((e: any) => {
        throw e
      })

    void (async () => {
      const c = await cacheTask
      try {
        const fresh = await netTask
        if (!shown || !c || c.builtAt !== fresh.builtAt) {
          shown = true
          setLib(fresh)
          setFromCache(false)
        }
        // 缓存写入放到空闲时段：2.5MB 的结构化克隆不应和首屏渲染抢主线程
        if (!userStore.getSnapshot().settings.privateSession) {
          const idle = (window as any).requestIdleCallback as ((cb: () => void, o?: { timeout: number }) => number) | undefined
          if (idle) idle(() => void writeCachedLibrary(fresh), { timeout: 3000 })
          else window.setTimeout(() => void writeCachedLibrary(fresh), 400)
        }
      } catch (e: any) {
        if (!c) setErr(e?.message || '曲库加载失败')
        else setFromCache(true)
      }
    })()
  }, [])

  useEffect(load, [])

  // 隐私生命周期与封面兜底
  useEffect(() => {
    installPrivacyLifecycle()
    installImageFallback()
  }, [])

  // 调试与自动化入口：只暴露只读性能报告与备份 API，不含任何凭据
  useEffect(() => {
    ;(window as any).__echo = { backup: backupApi, player, perf: () => (window as any).__echoPerf?.report() }
  }, [])

  // 离线状态：曲库有缓存时仍可浏览与播放已加载的试听地址
  useEffect(() => {
    const on = () => setOnline(true)
    const off = () => setOnline(false)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    return () => {
      window.removeEventListener('online', on)
      window.removeEventListener('offline', off)
    }
  }, [])

  // 骨架首帧与可交互阶段打点
  useEffect(() => {
    if (lib) return
    const id = requestAnimationFrame(() => mark('shell:painted'))
    return () => cancelAnimationFrame(id)
  }, [lib])

  // 启动时从 IndexedDB 镜像恢复：localStorage 被清理或换了浏览器时兜底
  useEffect(() => {
    let cancelled = false
    void (async () => {
      const restoredUser = await hydrateUserStore()
      const restoredProfile = await hydrateProfile()
      if (!cancelled && (restoredUser || restoredProfile)) {
        toast('已从本地镜像恢复数据')
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  // 主题与强调色
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: light)')
    const apply = () => {
      const resolved = settings.theme === 'system' ? (mq.matches ? 'light' : 'dark') : settings.theme
      document.documentElement.dataset.theme = resolved
      document.documentElement.dataset.accent = settings.accent
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', resolved === 'light' ? '#f6f6f7' : '#101010')
    }
    apply()
    mq.addEventListener('change', apply)
    return () => mq.removeEventListener('change', apply)
  }, [settings.theme, settings.accent])

  // 播放行为回流口味档案：附带实际收听毫秒与「是否自动播放」
  useEffect(() => {
    player.setFeedbackHandler((track, kind, ratio, extra) => {
      if (!userStore.getSnapshot().settings.privateSession) {
        profileStore.feedback(track, kind, ratio, { src: 'player', ms: extra.ms, auto: extra.auto })
      }
    })
  }, [])

  // 队列播完 → 自动续播相似歌曲
  useEffect(() => {
    if (!lib) return
    player.setAutoplayHandler((last) => {
      if (!userStore.getSnapshot().settings.autoplay) return
      const p = profileStore.getSnapshot()
      const ctx = { playCount: p.playCount, liked: new Set(p.liked), disliked: new Set(p.disliked) }
      const radio = radioFrom(last, lib.tracks, 20, ctx, p.taste)
      const tracks = radio.map((r) => r.track)
      if (tracks.length > 1) {
        playTrack(tracks[1], tracks)
        toast('已自动续播相似歌曲')
      }
    })
    return () => player.setAutoplayHandler(null)
  }, [lib])

  // 点击水波反馈：覆盖所有主要交互控件，纯 DOM 表现层，不参与状态与推荐计算
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null
      const host = target?.closest?.(
        'button.btn, button.iconbtn, button.playbtn, button.chip, .nav__item'
      ) as HTMLElement | null
      if (!host || (host as HTMLButtonElement).disabled) return
      const box = host.getBoundingClientRect()
      if (!box.width || !box.height) return
      const size = Math.max(box.width, box.height) * 1.7
      const ripple = document.createElement('span')
      ripple.className = 'tap-ripple'
      ripple.style.width = `${size}px`
      ripple.style.height = `${size}px`
      ripple.style.left = `${e.clientX - box.left - size / 2}px`
      ripple.style.top = `${e.clientY - box.top - size / 2}px`
      host.appendChild(ripple)
      ripple.addEventListener('animationend', () => ripple.remove(), { once: true })
      window.setTimeout(() => ripple.remove(), 700)
    }
    document.addEventListener('pointerdown', onPointerDown, { passive: true })
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [])

  /**
   * 全局键盘：空格播放/暂停，左右快进快退，上下调音量。
   * 输入框、文本域、可编辑区域与已有键盘控件（按钮 / 滑块）优先处理按键。
   */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null
      const inEditor = !!el?.closest?.(
        'input,textarea,select,[contenteditable="true"],[role="textbox"],[role="slider"],[role="combobox"]'
      )

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        uiStore.openSearch()
        return
      }
      if (inEditor) return
      if (e.metaKey || e.ctrlKey || e.altKey) return

      if (e.key === '/' && !el?.closest('button,a,[role="button"]')) {
        e.preventDefault()
        uiStore.openSearch()
        return
      }

      if (!player.getSnapshot().current) return

      if (e.key === ' ') {
        // 焦点在按钮或链接上时，交给原生键盘行为处理，避免双重触发
        if (el?.closest('button,a,[role="button"]')) return
        e.preventDefault()
        player.toggle()
        return
      }
      if (e.key === 'ArrowRight') {
        e.preventDefault()
        player.seekBy(5)
        return
      }
      if (e.key === 'ArrowLeft') {
        e.preventDefault()
        player.seekBy(-5)
        return
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault()
        player.setVolumeBy(0.05)
        return
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault()
        player.setVolumeBy(-0.05)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // 路由变化回到顶部
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 })
    setScrolled(false)
  }, [routeKey])

  // 宽屏下首次开始播放时展开队列；之后完全由用户控制，避免面板反复弹出
  useEffect(() => {
    if (autoPanel.current || !ps.current) return
    autoPanel.current = true
    if (!uiStore.getSnapshot().panel && window.matchMedia('(min-width: 1440px)').matches) {
      uiStore.setPanel('queue')
    }
  }, [ps.current])

  const cat = useMemo(() => {
    if (!lib) return null
    const c = buildCatalog(lib)
    mark('catalog:ready')
    return c
  }, [lib])

  // 曲目菜单需要曲库才能计算「多推荐类似 / 歌曲电台 / 为什么推荐」
  useEffect(() => {
    if (cat) registerMenuCatalog(cat)
  }, [cat])
  // 流派画像只在偏好向导里用到，不需要在首屏计算
  const profiles = useMemo(
    () => (lib && route.name === 'prefs' ? buildGenreProfiles(lib.tracks) : []),
    [lib, route.name]
  )

  if (err) {
    return (
      <div className="boot">
        <div className="boot__mark"><IconWave size={26} /></div>
        <div className="boot__err">
          {err}
          <br />
          <span style={{ color: 'var(--text-3)', fontSize: 'calc(12.5px * var(--fs))' }}>请确认服务端已启动（npm run dev），或重试。</span>
        </div>
        <button className="btn btn--primary btn--sm" onClick={load}>重新加载</button>
      </div>
    )
  }

  if (!lib || !cat) {
    return (
      <>
        <div className={`shell${settings.rail ? ' shell--rail' : ''}`}>
          <Sidebar route={route} />
          <div className="main">
            <TopBar title={TITLES[route.name] || 'Echo'} scrolled={false} />
            <div className="main-scroll">
              <BootSkeleton />
            </div>
          </div>
        </div>
        <PlayerBar />
        <MobileTabBar route={route} />
        <MiniPlayer />
      </>
    )
  }

  // 偏好设置：首次进入或从设置页重新进入
  if (route.name === 'prefs') {
    return (
      <PreferenceWizard
        cat={cat}
        profiles={profiles}
        edit={route.edit}
        onDone={() => navigate(profile.onboarded ? href.settings : href.home)}
        onCancel={() => navigate(profile.onboarded ? href.settings : href.home)}
      />
    )
  }

  // 首次访问：欢迎页（老用户直接跳过）
  if (!profile.onboarded) {
    return <Welcome cat={cat} />
  }

  let view: React.ReactNode = null
  switch (route.name) {
    case 'home':
      view = <Home lib={lib} cat={cat} profiles={profiles} />
      break
    case 'explore':
      view = <Explore lib={lib} cat={cat} initialGenre={route.genre} />
      break
    case 'radio':
      view = <Radio lib={lib} cat={cat} />
      break
    case 'liked':
      view = <Liked cat={cat} />
      break
    case 'recent':
      view = <Recent cat={cat} />
      break
    case 'artists':
      view = <Artists cat={cat} />
      break
    case 'search':
      view = <SearchView cat={cat} q={route.q} />
      break
    case 'ai':
      view = (
        <Suspense fallback={<RowSkeletons n={8} />}>
          <AISearch cat={cat} initial={route.q} />
        </Suspense>
      )
      break
    case 'playlists':
      view = <Playlists lib={lib} cat={cat} />
      break
    case 'playlist':
      view = <PlaylistDetail lib={lib} cat={cat} id={route.id} />
      break
    case 'profile':
      view = <Profile lib={lib} cat={cat} />
      break
    case 'settings':
      view = (
        <Suspense fallback={<RowSkeletons n={8} />}>
          <Settings />
        </Suspense>
      )
      break
    case 'persona':
      view = (
        <Suspense fallback={<RowSkeletons n={8} />}>
          <Persona lib={lib} cat={cat} />
        </Suspense>
      )
      break
  }

  return (
    <>
      <div className={`shell${ui.panel ? ' shell--panel' : ''}${settings.rail ? ' shell--rail' : ''}`}>
        <Sidebar route={route} />
        <div className="main">
          <TopBar title={TITLES[route.name] || 'Echo'} scrolled={scrolled} />
          <div
            className="main-scroll"
            ref={scrollRef}
            onScroll={(e) => setScrolled(e.currentTarget.scrollTop > 24)}
          >
            {!online ? (
              <div className="offline-note offline-note--warn">
                当前离线：曲库来自本地缓存，试听、歌词与在线搜索可能不可用；恢复网络后会自动继续。
              </div>
            ) : fromCache ? (
              <div className="offline-note">正在使用本地缓存的曲库，后台校验中…</div>
            ) : null}
            <div className="view" key={routeKey}>{view}</div>
          </div>
        </div>
        {ui.panel ? (
          <aside className="panel">
            <div className="panel__tabs">
              <button
                className={`panel__tab${ui.panel === 'queue' ? ' panel__tab--on' : ''}`}
                onClick={() => uiStore.setPanel('queue')}
              >
                队列
              </button>
              <button
                className={`panel__tab${ui.panel === 'playing' ? ' panel__tab--on' : ''}`}
                onClick={() => uiStore.setPanel('playing')}
              >
                正在播放
              </button>
              <button className="iconbtn panel__close" style={{ width: 28, height: 28 }} aria-label="收起面板" onClick={() => uiStore.setPanel(null)}>
                <IconClose size={15} />
              </button>
            </div>
            <div className="panel__body">
              {ui.panel === 'playing' ? <PanelPlaying /> : <QueueContent hideTitle />}
            </div>
          </aside>
        ) : null}
      </div>

      <PlayerBar />
      <MobileTabBar route={route} />
      <MiniPlayer />
      <NowPlaying lib={lib} />
      <LyricsOverlay />
      <TrackMenu />
      <ModalRoot />
      <SearchOverlay cat={cat} />
      {toastState.message ? (
        <div className={`toast${toastState.action ? ' toast--action' : ''}`} role="status">
          <IconNote size={14} style={{ color: 'var(--accent)', flex: '0 0 auto' }} />
          <span>{toastState.message}</span>
          {toastState.action ? (
            <button className="toast__action" onClick={() => toastStore.runAction()}>
              {toastState.actionLabel || '撤销'}
            </button>
          ) : null}
        </div>
      ) : null}
    </>
  )
}
