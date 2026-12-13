import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { Track } from '../lib/types'
import { player } from '../lib/audio'
import { profileStore } from '../lib/profile'
import { userStore, useUser } from '../lib/userstore'
import { uiStore, useUI } from '../lib/ui'
import { toast } from '../lib/hooks'
import { toggleLike } from '../lib/playback'
import { albumKeyOf } from '../lib/catalog'
import type { Catalog } from '../lib/catalog'
import { href, navigate } from '../lib/router'
import { amFetch, getBridge, isLocalPage } from '../lib/bridge'
import { artwork } from '../lib/genres'
import { toSimplified } from '../lib/simplify'
import { AppleMusicModal } from './AppleMusicModal'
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

export function openTrackMenu(
  e: React.MouseEvent,
  track: Track,
  queue?: Track[],
  _playlistId?: string,
  onRemove?: () => void
) {
  e.stopPropagation()
  e.preventDefault()
  const x = Math.max(8, Math.min(e.clientX, window.innerWidth - 260))
  const y = Math.max(8, Math.min(e.clientY, window.innerHeight - 420))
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
    <div className="menu" style={{ left: state.x, top: state.y }} ref={ref}>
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
      <button className="menu__item" onClick={run(() => uiStore.openModal({ type: 'addToPlaylist', track }))}>
        <IconPlus size={16} /> 添加到歌单
      </button>
      <div className="menu__sep" />
      <button
        className="menu__item"
        onClick={run(() => {
          const text = `${toSimplified(track.t)} - ${toSimplified(track.ar)}`
          navigator.clipboard?.writeText(text).then(
            () => toast('歌曲信息已复制'),
            () => toast('复制失败')
          )
        })}
      >
        <IconShare size={16} /> 分享
      </button>
      {onRemove ? (
        <>
          <div className="menu__sep" />
          <button className="menu__item menu__item--danger" onClick={run(onRemove)}>
            <IconTrash size={16} /> 从此歌单移除
          </button>
        </>
      ) : null}
      <div className="menu__sep" />
      <button
        className="menu__item"
        onClick={run(() => {
          profileStore.feedback(track, 'dislike', 1)
          toast('已标记不喜欢，将减少类似推荐')
        })}
      >
        <IconClose size={16} /> 不喜欢此曲目
      </button>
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
        const pl = userStore.createPlaylist(name, desc, modal.track ? [modal.track] : [])
        toast(modal.track ? `已创建歌单并添加「${toSimplified(modal.track.t)}」` : '歌单已创建')
        navigate(href.playlist(pl.id))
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
                  userStore.addToPlaylist(pl.id, track)
                  toast(`已添加到「${toSimplified(pl.name)}」`)
                  close()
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
