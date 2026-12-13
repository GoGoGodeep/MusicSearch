import { useEffect, useMemo, useRef, useState } from 'react'
import type { Library } from './lib/types'
import { loadLibrary } from './lib/api'
import { buildCatalog } from './lib/catalog'
import { buildGenreProfiles, radioFrom } from './lib/engine'
import { useProfile, usePlayer, useToast, toast } from './lib/hooks'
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
import { TrackMenu, ModalRoot } from './components/Menus'
import { Empty } from './components/States'
import { Onboarding } from './components/Onboarding'
import { Home } from './views/Home'
import { Playlists } from './views/Playlists'
import { PlaylistDetail } from './views/PlaylistDetail'
import { Profile } from './views/Profile'
import { Settings } from './views/Settings'
import { Persona } from './views/Persona'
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

export default function App() {
  const [lib, setLib] = useState<Library | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [scrolled, setScrolled] = useState(false)
  const scrollRef = useRef<HTMLDivElement>(null)

  const route = useRoute()
  const ui = useUI()
  const profile = useProfile()
  const { settings } = useUser()
  const toastMsg = useToast()

  const routeKey = JSON.stringify(route)

  const load = () => {
    setErr(null)
    loadLibrary()
      .then(setLib)
      .catch((e: any) => setErr(e?.message || '曲库加载失败'))
  }

  useEffect(load, [])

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

  // 播放行为回流口味档案
  useEffect(() => {
    player.setFeedbackHandler((track, kind, ratio) => {
      if (!userStore.getSnapshot().settings.privateSession) {
        profileStore.feedback(track, kind, ratio)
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
      const radio = radioFrom(last, lib.tracks, 20, ctx)
      const tracks = radio.map((r) => r.track)
      if (tracks.length > 1) {
        playTrack(tracks[1], tracks)
        toast('已自动续播相似歌曲')
      }
    })
    return () => player.setAutoplayHandler(null)
  }, [lib])

  // 全局空格播放 / 暂停
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== ' ') return
      if (uiStore.getSnapshot().player) return
      if ((e.target as HTMLElement)?.closest('input,textarea,button')) return
      e.preventDefault()
      player.toggle()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // 路由变化回到顶部
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 })
    setScrolled(false)
  }, [routeKey])

  const cat = useMemo(() => (lib ? buildCatalog(lib) : null), [lib])
  const profiles = useMemo(() => (lib ? buildGenreProfiles(lib.tracks) : []), [lib])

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
      <div className="boot">
        <div className="boot__mark"><IconWave size={26} /></div>
        <div className="boot__text">正在装载曲库与听感特征…</div>
      </div>
    )
  }

  if (!profile.onboarded) {
    return <Onboarding profiles={profiles} onDone={() => navigate(href.home)} />
  }

  const titles: Record<string, string> = {
    home: '推荐',
    playlists: '歌单',
    playlist: '歌单电台',
    profile: '我的',
    settings: '设置',
    persona: '听感画像',
  }

  let view: React.ReactNode = null
  switch (route.name) {
    case 'home':
      view = <Home lib={lib} cat={cat} profiles={profiles} />
      break
    case 'playlists':
      view = <Playlists />
      break
    case 'playlist':
      view = <PlaylistDetail lib={lib} cat={cat} id={route.id} />
      break
    case 'profile':
      view = <Profile cat={cat} />
      break
    case 'settings':
      view = <Settings />
      break
    case 'persona':
      view = <Persona lib={lib} />
      break
  }

  return (
    <>
      <div className={`shell${ui.panel ? ' shell--panel' : ''}`}>
        <Sidebar route={route} />
        <div className="main">
          <TopBar title={titles[route.name] || 'Echo'} scrolled={scrolled} />
          <div
            className="main-scroll"
            ref={scrollRef}
            onScroll={(e) => setScrolled(e.currentTarget.scrollTop > 24)}
          >
            <div className="view" key={routeKey}>{view}</div>
          </div>
        </div>
        {ui.panel ? (
          <aside className="panel">
            <div className="panel__tabs">
              <button
                className={`panel__tab${ui.panel === 'playing' ? ' panel__tab--on' : ''}`}
                onClick={() => uiStore.setPanel('playing')}
              >
                正在播放
              </button>
              <button
                className={`panel__tab${ui.panel === 'queue' ? ' panel__tab--on' : ''}`}
                onClick={() => uiStore.setPanel('queue')}
              >
                队列
              </button>
              <button className="iconbtn panel__close" style={{ width: 28, height: 28 }} aria-label="收起面板" onClick={() => uiStore.setPanel(null)}>
                <IconClose size={15} />
              </button>
            </div>
            <div className="panel__body">
              {ui.panel === 'playing' ? <PanelPlaying /> : <QueueContent />}
            </div>
          </aside>
        ) : null}
      </div>

      <PlayerBar />
      <MobileTabBar route={route} />
      <MiniPlayer />
      <NowPlaying />
      <LyricsOverlay />
      <TrackMenu />
      <ModalRoot />
      {toastMsg ? (
        <div className="toast">
          <IconNote size={14} style={{ color: 'var(--accent)', flex: '0 0 auto' }} />
          {toastMsg}
        </div>
      ) : null}
    </>
  )
}