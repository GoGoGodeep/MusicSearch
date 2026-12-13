import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { Track } from '../lib/types'
import { player } from '../lib/audio'
import { profileStore } from '../lib/profile'
import { userStore, useUser } from '../lib/userstore'
import { uiStore, useUI } from '../lib/ui'
import { toast } from '../lib/hooks'
import { toggleLike } from '../lib/playback'
import { confirmSave } from '../lib/privacy'
import { albumKeyOf } from '../lib/catalog'
import type { Catalog } from '../lib/catalog'
import { makeCtx, similarToSeed } from '../lib/reco'
import { radioFrom, scoreTrack } from '../lib/engine'
import { buildReason } from '../lib/reason'
import { blockArtistWithUndo, dislikeWithUndo, markPlaylistAdd, reduceSimilarWithUndo } from '../lib/feedback'
import { href, navigate } from '../lib/router'
import { amFetch, getBridge, isLocalPage } from '../lib/bridge'
import { artwork, formatDuration, genreLabel } from '../lib/genres'
import { toSimplified } from '../lib/simplify'
import { playAll, playTrack } from '../lib/playback'
import { copyTrackInfo, exportPlaylist, openExternal, openInAppleMusic, PROVIDER_LABEL } from '../lib/links'
import { AppleMusicModal } from './AppleMusicModal'
import { Empty } from './States'
import {
  IconNext,
  IconQueue,
  IconHeart,
  IconPlus,
  IconDownload,
  IconDisc,
  IconUser,
  IconShare,
  IconTrash,
  IconClose,
  IconCheck,
  IconApple,
  IconShield,
  IconPlay,
  IconArrowUpRight,
  IconChevronDown,
  IconRefresh,
  IconSparkle,
  IconRadio,
} from './Icons'

/* ── 曲目上下文菜单 ───────────────────────────────────── */

interface MenuState {
  x: number
  y: number
  track: Track
  queue?: Track[]
  onRemove?: () => void
}

let menuState: MenuState | null = null
const menuListeners = new Set<() => void>()
const notifyMenu = () => menuListeners.forEach((l) => l())

/** 曲库引用：由 App 在装载后注册，供「多推荐类似 / 歌曲电台 / 为什么推荐」使用 */
let menuCatalog: Catalog | null = null
export function registerMenuCatalog(cat: Catalog) {
  menuCatalog = cat
}

/** 用当前档案即时生成上下文，保证菜单里的推荐与首页同口径 */
function menuCtx() {
  const profile = profileStore.getSnapshot()
  const user = userStore.getSnapshot()
  if (!menuCatalog) return null
  const recent = profile.recent
    .map((id) => menuCatalog!.byId.get(id))
    .filter((t): t is NonNullable<typeof t> => !!t)
  return { profile, ctx: makeCtx(profile, recent, user.blockedArtists, menuCatalog) }
}

export function openTrackMenu(
  e: React.MouseEvent,
  track: Track,
  queue?: Track[],
  _playlistId?: string,
  onRemove?: () => void
) {
  e.stopPropagation()
  e.preventDefault()
  // 这里只记住锚点；真正的落点由 TrackMenu 量出菜单高度后再夹取，
  // 否则写死 480 的预留高度会让菜单底部（外部服务搜索、不喜欢、屏蔽歌手）被视窗裁掉。
  const x = Math.max(8, Math.min(e.clientX, window.innerWidth - 260))
  const y = Math.max(8, e.clientY)
  menuState = { x, y, track, queue, onRemove }
  notifyMenu()
}

export function closeTrackMenu() {
  menuState = null
  notifyMenu()
}

function subscribeMenu(fn: () => void) {
  menuListeners.add(fn)
  return () => menuListeners.delete(fn)
}

export function TrackMenu() {
  const state = useSyncExternalStore(subscribeMenu, () => menuState)
  const ref = useRef<HTMLDivElement>(null)
  /** 量出真实尺寸后的落点；未量出前先隐藏，避免出现在错误位置再跳一次 */
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)

  /**
   * 菜单条目较多（新增「不喜欢这首歌」后已接近满屏），必须在挂载后按实际边框尺寸夹取落点：
   * 上下各留 8px，超出视窗的部分交给 .menu 的 max-height + 内部滚动，保证底部条目始终可达。
   */
  useLayoutEffect(() => {
    const el = ref.current
    if (!state || !el) {
      setPos(null)
      return
    }
    const pad = 8
    const w = el.offsetWidth
    const h = el.offsetHeight
    setPos({
      left: Math.max(pad, Math.min(state.x, window.innerWidth - w - pad)),
      top: Math.max(pad, Math.min(state.y, window.innerHeight - h - pad)),
    })
  }, [state])

  useEffect(() => {
    if (!state) return
    const onDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) closeTrackMenu()
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && closeTrackMenu()
    window.addEventListener('pointerdown', onDown)
    window.addEventListener('keydown', onKey)
    window.addEventListener('hashchange', closeTrackMenu)
    return () => {
      window.removeEventListener('pointerdown', onDown)
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('hashchange', closeTrackMenu)
    }
  }, [state])

  if (!state) return null
  const { track, queue, onRemove } = state
  const liked = profileStore.getSnapshot().liked.includes(track.id)

  const run = (fn: () => void) => () => {
    fn()
    closeTrackMenu()
  }

  return (
    <div
      className="menu"
      style={{
        left: pos?.left ?? state.x,
        top: pos?.top ?? state.y,
        visibility: pos ? 'visible' : 'hidden',
      }}
      ref={ref}
    >
      <button className="menu__item" onClick={run(() => { player.playNext(track); toast('将在下一首播放') })}>
        <IconNext size={16} /> 下一首播放
      </button>
      <button className="menu__item" onClick={run(() => { player.enqueue(track); toast('已添加到播放队列') })}>
        <IconQueue size={16} /> 添加到播放队列
      </button>
      <div className="menu__sep" />
      <button className="menu__item" onClick={run(() => toggleLike(track))}>
        <IconHeart size={16} filled={liked} /> {liked ? '从我喜欢的音乐移除' : '添加到我喜欢的音乐'}
      </button>
      <button
        className="menu__item"
        onClick={run(() => dislikeWithUndo(track, 'menu'))}
      >
        <IconClose size={16} /> 不喜欢这首歌
      </button>
      <button
        className="menu__item"
        onClick={run(() => {
          const base = menuCtx()
          if (!base || !menuCatalog) {
            toast('曲库尚未就绪，稍后再试')
            return
          }
          const items = similarToSeed(track, menuCatalog.tracks, 20, base.ctx)
          if (!items.length) {
            toast('曲库里没有足够接近的作品')
            return
          }
          uiStore.openModal({
            type: 'collection',
            title: `与《${toSimplified(track.t)}》相似`,
            desc: `按四轴听感、流派、标签与年代综合计算 · ${items.length} 首`,
            tracks: items.map((i) => i.track),
            source: '相似推荐',
          })
        })}
      >
        <IconSparkle size={16} /> 多推荐类似歌曲
      </button>
      <button
        className="menu__item"
        onClick={run(() => {
          if (!menuCatalog) return
          const base = menuCtx()
          if (!base) return
          const radio = radioFrom(track, menuCatalog.tracks, 25, base.ctx, base.profile.taste)
          const list = radio.map((r) => r.track)
          if (list.length < 2) {
            toast('曲库里相邻作品不足，无法生成电台')
            return
          }
          playTrack(list[1] ?? list[0], list, 'radio')
          toast(`已开启 ${list.length} 首的歌曲电台`)
        })}
      >
        <IconRadio size={16} /> 开启歌曲电台
      </button>
      <button className="menu__item" onClick={run(() => uiStore.openModal({ type: 'addToPlaylist', track }))}>
        <IconPlus size={16} /> 添加到歌单
      </button>
      <button
        className="menu__item"
        onClick={run(() => {
          const base = menuCtx()
          if (!base) return
          const scored = scoreTrack(track, base.profile.taste, base.ctx)
          // 曲目被屏蔽 / 不喜欢时 scoreTrack 返回 null：此时如实说明「已被过滤」，
          // 其余情况用不含特征的空壳继续生成文案，避免把「没算过」误报成「没证据」。
          const filtered = !scored
          const item = scored || { track, score: 0, parts: {}, weights: {}, reason: '' }
          const reason = filtered
            ? {
                text: '该曲目已被你的反馈过滤',
                detail: '你标记过不喜欢、或屏蔽了这位歌手，因此它不会进入推荐。撤销后即可恢复。',
                basis: [],
              }
            : buildReason({ item, taste: base.profile.taste, ctx: base.ctx })
          uiStore.openModal({
            type: 'why',
            title: `为什么推荐《${toSimplified(track.t)}》`,
            text: reason?.text || '当前没有足够的可验证信号',
            detail:
              reason?.detail ||
              '该曲目还没有进入过推荐计算，因此没有排序依据。播放几首后，推荐理由会基于真实行为生成。',
            basis: reason?.basis || [],
          })
        })}
      >
        <IconSparkle size={16} /> 为什么推荐
      </button>
      <div className="menu__sep" />
      <button className="menu__item" onClick={run(() => void copyTrackInfo(track))}>
        <IconShare size={16} /> 复制歌曲信息
      </button>
      <button
        className="menu__item"
        onClick={run(() => exportPlaylist(`Echo · 当前队列`, queue && queue.length ? queue : [track]))}
      >
        <IconDownload size={16} /> 导出当前队列
      </button>
      <button className="menu__item" onClick={run(() => void openInAppleMusic(track))}>
        <IconApple size={16} /> 在 Apple Music 打开
      </button>
      <div className="menu__label">在外部服务搜索</div>
      {(['spotify', 'netease', 'qq', 'applemusic'] as const).map((p) => (
        <button key={p} className="menu__item" onClick={run(() => openExternal(p, track))}>
          <IconArrowUpRight size={15} /> {PROVIDER_LABEL[p]}
        </button>
      ))}
      {onRemove ? (
        <>
          <div className="menu__sep" />
          <button className="menu__item menu__item--danger" onClick={run(onRemove)}>
            <IconTrash size={16} /> 从此歌单移除
          </button>
        </>
      ) : null}
      <div className="menu__sep" />
      <button className="menu__item" onClick={run(() => reduceSimilarWithUndo(track, 'menu'))}>
        <IconChevronDown size={16} /> 减少此类推荐
      </button>
      <button className="menu__item" onClick={run(() => void blockArtistWithUndo(track, 'menu'))}>
        <IconShield size={16} /> 不再推荐该歌手
      </button>
      {profileStore.canUndo() ? (
        <button
          className="menu__item"
          onClick={run(() => {
            const label = profileStore.undoLabel()
            profileStore.undoLast()
            toast(label ? `已撤销：${label}` : '已撤销上一次反馈')
          })}
        >
          <IconRefresh size={16} /> 撤销上一次反馈
        </button>
      ) : null}
    </div>
  )
}

/* ── 添加到 Apple Music 真实歌单 ───────────────────────── */

function AppleMusicTargets({ track }: { track: Track }) {
  const [lists, setLists] = useState<{ name: string; count: number }[] | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const [done, setDone] = useState<Record<string, 'added' | 'exists' | 'missing'>>({})

  useEffect(() => {
    let on = true
    amFetch('/api/applemusic/playlists')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('unavailable'))))
      .then((j) => {
        if (on) setLists(((j.playlists || []) as { name: string; count: number; smart: boolean }[]).filter((p) => !p.smart))
      })
      .catch(() => {
        if (!on) return
        setError(!isLocalPage() && !getBridge() ? '尚未连接本机 Apple Music' : '无法读取本机「音乐」App')
      })
    return () => {
      on = false
    }
  }, [])

  const add = async (name: string) => {
    if (busy) return
    setBusy(name)
    try {
      const r = await amFetch('/api/applemusic/add', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ playlist: name, tracks: [{ t: track.t, ar: track.ar, al: track.al, id: track.id }] }),
      })
      const j = await r.json()
      const st = j.results?.[0]?.status as 'added' | 'exists' | 'missing' | undefined
      if (!r.ok) toast(j.error || '添加失败')
      else if (st === 'added') {
        setDone((d) => ({ ...d, [name]: 'added' }))
        toast(`已加入 Apple Music「${toSimplified(name)}」`)
      } else if (st === 'exists') {
        setDone((d) => ({ ...d, [name]: 'exists' }))
        toast('该曲目已在此歌单中')
      } else {
        setDone((d) => ({ ...d, [name]: 'missing' }))
        toast('本机资料库没有这首歌，可点「打开」在 Music 中手动添加')
      }
    } catch {
      toast('添加失败')
    }
    setBusy('')
  }

  const openInMusic = () => {
    amFetch('/api/applemusic/open', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: track.id }),
    }).catch(() => toast('打开 Music 失败'))
  }

  return (
    <div style={{ marginTop: 14 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 'calc(12.5px * var(--fs))', fontWeight: 600, color: 'var(--text-2)', padding: '0 4px 6px' }}>
        <IconApple size={14} /> Apple Music 歌单
        <span style={{ fontWeight: 400, color: 'var(--text-3)', fontSize: 'calc(11px * var(--fs))' }}>写入本机「音乐」App</span>
      </div>
      {error ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 'calc(12px * var(--fs))', color: 'var(--text-3)', padding: '6px 4px' }}>
          {error}
          <button className="btn btn--ghost btn--sm" onClick={() => uiStore.openModal({ type: 'appleMusic' })}>去链接</button>
        </div>
      ) : lists === null ? (
        <div style={{ fontSize: 'calc(12px * var(--fs))', color: 'var(--text-3)', padding: '6px 4px' }}>读取中…</div>
      ) : lists.length === 0 ? (
        <div style={{ fontSize: 'calc(12px * var(--fs))', color: 'var(--text-3)', padding: '6px 4px' }}>本机没有可写入的歌单</div>
      ) : (
        lists.map((pl) => {
          const st = done[pl.name]
          return (
            <button key={pl.name} className="menu__item" onClick={() => add(pl.name)}>
              <IconApple size={15} style={{ color: 'var(--text-3)' }} />
              <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{toSimplified(pl.name)}</span>
              {busy === pl.name ? (
                <span style={{ fontSize: 'calc(11px * var(--fs))', color: 'var(--text-3)' }}>添加中…</span>
              ) : st === 'missing' ? (
                <span
                  className="btn btn--ghost btn--sm"
                  style={{ padding: '2px 8px' }}
                  onClick={(e) => {
                    e.stopPropagation()
                    openInMusic()
                  }}
                >
                  打开
                </span>
              ) : st === 'added' || st === 'exists' ? (
                <IconCheck size={15} style={{ color: 'var(--accent)' }} />
              ) : (
                <span style={{ fontSize: 'calc(11px * var(--fs))', color: 'var(--text-3)' }}>{pl.count} 首</span>
              )}
            </button>
          )
        })
      )}
    </div>
  )
}

/* ── 全局弹窗 ─────────────────────────────────────────── */

export function ModalRoot() {
  const ui = useUI()
  const user = useUser()
  const modal = ui.modal
  const [name, setName] = useState('')
  const [desc, setDesc] = useState('')

  useEffect(() => {
    if (modal?.type === 'createPlaylist') {
      setName('')
      setDesc('')
    } else if (modal?.type === 'editPlaylist') {
      const pl = userStore.getSnapshot().playlists.find((p) => p.id === modal.id)
      setName(pl?.name || '')
      setDesc(pl?.desc || '')
    }
  }, [modal])

  useEffect(() => {
    if (!modal) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && uiStore.closeModal()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [modal])

  if (!modal) return null

  const close = () => uiStore.closeModal()

  if (modal.type === 'appleMusic') {
    return <AppleMusicModal />
  }

  if (modal.type === 'confirm') {
    return (
      <div className="modal" onPointerDown={(e) => e.target === e.currentTarget && close()}>
        <div className="modal__box">
          <div className="modal__title">{modal.title}</div>
          {modal.desc ? <div className="modal__desc">{modal.desc}</div> : null}
          <div className="modal__foot">
            <button className="btn btn--ghost" onClick={close}>取消</button>
            <button
              className={`btn ${modal.danger ? 'btn--ghost btn--danger' : 'btn--primary'}`}
              onClick={() => {
                modal.action()
                close()
              }}
            >
              确认
            </button>
          </div>
        </div>
      </div>
    )
  }

  if (modal.type === 'createPlaylist' || modal.type === 'editPlaylist') {
    const isEdit = modal.type === 'editPlaylist'
    const save = () => {
      if (!name.trim()) return
      if (isEdit) {
        userStore.updatePlaylist(modal.id, { name: name.trim(), desc: desc.trim() })
        toast('歌单已更新')
      } else {
        const create = () => {
          const pl = userStore.createPlaylist(name, desc, modal.track ? [modal.track] : [])
          if (modal.track) markPlaylistAdd(modal.track)
          toast(modal.track ? `已创建歌单并添加「${toSimplified(modal.track.t)}」` : '歌单已创建')
          navigate(href.playlist(pl.id))
        }
        // 隐私模式下「创建歌单并加入曲目」属于长期保存，先确认
        if (modal.track) confirmSave('playlist', '加入歌单', create)
        else create()
      }
      close()
    }
    return (
      <div className="modal" onPointerDown={(e) => e.target === e.currentTarget && close()}>
        <div className="modal__box">
          <div className="modal__title">{isEdit ? '编辑歌单' : '新建歌单'}</div>
          <div className="modal__desc">{isEdit ? '修改歌单名称与简介' : '给你的歌单起个名字'}</div>
          <div className="field">
            <label className="field__label">名称</label>
            <input
              autoFocus
              value={name}
              maxLength={40}
              placeholder="例如：深夜电台"
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && save()}
            />
          </div>
          <div className="field">
            <label className="field__label">简介（可选）</label>
            <textarea
              rows={3}
              value={desc}
              maxLength={120}
              placeholder="描述这个歌单的氛围…"
              onChange={(e) => setDesc(e.target.value)}
            />
          </div>
          <div className="modal__foot">
            {isEdit ? (
              <button
                className="btn btn--ghost btn--danger"
                style={{ marginRight: 'auto' }}
                onClick={() =>
                  uiStore.openModal({
                    type: 'confirm',
                    title: '删除歌单？',
                    desc: '删除后无法恢复，歌单内的曲目不会从曲库移除。',
                    danger: true,
                    action: () => {
                      userStore.deletePlaylist(modal.id)
                      toast('歌单已删除')
                      navigate(href.playlists)
                    },
                  })
                }
              >
                <IconTrash size={15} /> 删除
              </button>
            ) : null}
            <button className="btn btn--ghost" onClick={close}>取消</button>
            <button className="btn btn--primary" disabled={!name.trim()} onClick={save}>
              {isEdit ? '保存' : '创建'}
            </button>
          </div>
        </div>
      </div>
    )
  }

  // 推荐集合曲目清单
  if (modal.type === 'collection') {
    const tracks = modal.tracks
    const existing = user.playlists.find((p) => p.name === modal.title)
    return (
      <div className="modal" onPointerDown={(e) => e.target === e.currentTarget && close()}>
        <div className="modal__box modal__box--wide">
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12, marginBottom: 12 }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="modal__title">{toSimplified(modal.title)}</div>
              {modal.desc ? <div className="modal__desc" style={{ marginBottom: 6 }}>{toSimplified(modal.desc)}</div> : null}
              <div className="modal__meta">
                {tracks.length} 首
                {tracks.length ? ` · ${genreLabel(tracks[0].cg || tracks[0].g)}` : ''}
                {modal.source ? ` · ${modal.source}` : ''}
              </div>
            </div>
            <button className="iconbtn" onClick={close} aria-label="关闭">
              <IconClose size={16} />
            </button>
          </div>

          <div className="modal__actions">
            <button className="btn btn--primary btn--sm" onClick={() => playAll(tracks)} disabled={!tracks.length}>
              <IconPlay size={13} /> 播放全部
            </button>
            <button
              className="btn btn--ghost btn--sm"
              disabled={!tracks.length}
              onClick={() => {
                if (existing) {
                  userStore.deletePlaylist(existing.id)
                  toast('已从我的歌单移除')
                  return
                }
                userStore.createPlaylist(modal.title, modal.desc || '', tracks)
                toast(`已收藏为歌单「${toSimplified(modal.title)}」`)
              }}
            >
              {existing ? <IconCheck size={13} /> : <IconPlus size={13} />}
              {existing ? '已在我的歌单' : '收藏为歌单'}
            </button>
          </div>

          <div className="modal__list">
            {tracks.length ? (
              tracks.map((t, i) => {
                const isCurrent = player.getSnapshot().current?.id === t.id
                return (
                  <button
                    key={t.id}
                    className={`modal__track${isCurrent ? ' modal__track--on' : ''}`}
                    onClick={() => playTrack(t, tracks)}
                  >
                    <span className="modal__trackidx">{i + 1}</span>
                    <img src={artwork(t.art, 80)} alt="" />
                    <span className="modal__tracktexts">
                      <span className="modal__tracktitle">{toSimplified(t.t)}</span>
                      <span className="modal__trackartist">{toSimplified(t.ar)}</span>
                    </span>
                    <span className="modal__trackdur">{formatDuration(t.ms)}</span>
                  </button>
                )
              })
            ) : (
              <div style={{ padding: '24px 4px', color: 'var(--text-3)', fontSize: 'calc(12.5px * var(--fs))' }}>
                这个集合暂时没有曲目。
              </div>
            )}
          </div>

          <div className="modal__foot">
            <button className="btn btn--ghost" onClick={close}>
              关闭
            </button>
          </div>
        </div>
      </div>
    )
  }

  // 为什么推荐
  if (modal.type === 'why') {
    return (
      <div className="modal" onPointerDown={(e) => e.target === e.currentTarget && close()}>
        <div className="modal__box">
          <div className="modal__title">{modal.title}</div>
          <div className="whymodal__text">{toSimplified(modal.text)}</div>
          <p className="whymodal__detail">{toSimplified(modal.detail)}</p>
          {modal.basis.length ? (
            <div className="whymodal__basis">
              {modal.basis.map((b) => (
                <span className="reason__chip" key={b.label}>
                  {b.label} · {toSimplified(b.detail)}
                </span>
              ))}
            </div>
          ) : null}
          <div className="whymodal__note">
            理由只使用可核对的记录：显式偏好、收藏、播放次数、近期行为与曲目元数据。没有证据时不生成理由。
          </div>
          <div className="modal__foot">
            <button className="btn btn--ghost" onClick={close}>
              关闭
            </button>
          </div>
        </div>
      </div>
    )
  }

  // addToPlaylist
  const track = modal.track
  return (
    <div className="modal" onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <div className="modal__box">
        <div className="modal__title">添加到歌单</div>
        <div className="modal__desc" style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          <img src={artwork(track.art, 80)} alt="" style={{ width: 40, height: 40, borderRadius: 6 }} />
          <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {toSimplified(track.t)} · {toSimplified(track.ar)}
          </span>
        </div>
        <button
          className="menu__item"
          style={{ border: '1px dashed var(--line)', borderRadius: 10, marginBottom: 8 }}
          onClick={() => uiStore.openModal({ type: 'createPlaylist', track })}
        >
          <IconPlus size={16} /> 新建歌单
        </button>
        {user.playlists.length === 0 ? (
          <div style={{ fontSize: 'calc(12.5px * var(--fs))', color: 'var(--text-3)', padding: '12px 4px' }}>
            还没有歌单，先创建一个吧。
          </div>
        ) : (
          user.playlists.map((pl) => {
            const has = pl.tracks.some((t) => t.id === track.id)
            return (
              <button
                key={pl.id}
                className="menu__item"
                onClick={() => {
                  if (has) {
                    toast('该曲目已在此歌单中')
                    return
                  }
                  confirmSave('playlist', '加入歌单', () => {
                    userStore.addToPlaylist(pl.id, track)
                    markPlaylistAdd(track)
                    toast(`已添加到「${toSimplified(pl.name)}」`)
                    close()
                  })
                }}
              >
                <img
                  src={artwork(pl.tracks[0]?.art || track.art, 80)}
                  alt=""
                  style={{ width: 36, height: 36, borderRadius: 6, objectFit: 'cover' }}
                />
                <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {toSimplified(pl.name)}
                </span>
                <span style={{ fontSize: 'calc(11px * var(--fs))', color: 'var(--text-3)' }}>
                  {has ? <IconCheck size={15} /> : `${pl.tracks.length} 首`}
                </span>
              </button>
            )
          })
        )}
        <AppleMusicTargets track={track} />
        <div className="modal__foot">
          <button className="btn btn--ghost" onClick={close}>关闭</button>
        </div>
      </div>
    </div>
  )
}
