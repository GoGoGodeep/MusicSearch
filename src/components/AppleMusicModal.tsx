import { useEffect, useRef, useState } from 'react'
import type { Track } from '../lib/types'
import { userStore } from '../lib/userstore'
import { uiStore } from '../lib/ui'
import { toast } from '../lib/hooks'
import { href, navigate } from '../lib/router'
import { toSimplified } from '../lib/simplify'
import { amFetch, getBridge, isLocalPage } from '../lib/bridge'
import { IconApple, IconCheck, IconRefresh } from './Icons'

interface AMPlaylist {
  name: string
  count: number
  smart: boolean
}

type Phase = 'loading' | 'list' | 'importing' | 'done' | 'error'

interface RawTrack {
  t: string
  ar: string
  al: string
  ms?: number
}

interface MissItem extends RawTrack {
  pl: string
  reason: string
}

interface MatchResult {
  t: string
  ar: string
  track: Track | null
  reason?: string
}

const CHUNK = 20

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** 限流 / 网络类失败可以重试；not_found 是确定结论 */
const transient = (reason?: string) =>
  !!reason && (reason === 'rate_limited' || reason === 'network' || reason.startsWith('http_'))

const REASON_LABEL: Record<string, string> = {
  not_found: '曲名或艺人差异过大',
  no_result: '商店无此曲目',
  rate_limited: '被限流，可重试',
  network: '网络异常，可重试',
}

const reasonLabel = (reason: string) =>
  REASON_LABEL[reason] || (reason.startsWith('http_') ? `接口异常（${reason.slice(5)}），可重试` : reason)

const descFor = (hits: number, total: number) =>
  `从 Apple Music 导入 · ${new Date().toLocaleDateString('zh-CN')} · 匹配 ${hits}/${total} 首`

/** 匹配一批曲目；接口层失败重试一次，仍失败则整块标记为 network 交给外层重试 */
async function matchChunk(chunk: RawTrack[]): Promise<MatchResult[]> {
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt) await sleep(1500)
    try {
      const mr = await amFetch('/api/applemusic/match', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tracks: chunk }),
      })
      const mj = await mr.json()
      if (!mr.ok) throw new Error(mj.error || '匹配失败')
      return Array.isArray(mj.results) ? mj.results : []
    } catch {
      /* 继续下一次尝试 */
    }
  }
  return chunk.map((c) => ({ t: c.t, ar: c.ar, track: null, reason: 'network' }))
}

/**
 * Apple Music 链接：读取本机「音乐」App 歌单 → 匹配 Echo 曲库 → 生成歌单。
 * 导入的歌单参与「歌单电台」个性化推荐；数据仅保存在本机。
 */
export function AppleMusicModal() {
  const [phase, setPhase] = useState<Phase>('loading')
  const [errMsg, setErrMsg] = useState('')
  const [notRunning, setNotRunning] = useState(false)
  /** 线上页面还没有配置桥接地址与令牌 */
  const [needSetup, setNeedSetup] = useState(false)
  const [playlists, setPlaylists] = useState<AMPlaylist[]>([])
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [progress, setProgress] = useState({ pl: '', done: 0, total: 0, matched: 0, pass: 1 })
  const [summary, setSummary] = useState({ playlists: 0, matched: 0, total: 0, skipped: 0 })
  const [misses, setMisses] = useState<MissItem[]>([])
  const cancelled = useRef(false)
  /** 歌单名 → { 已创建歌单 id, 原曲目数 }，供「重试未匹配」时追加曲目 */
  const createdRef = useRef<Map<string, { id: string; total: number }>>(new Map())

  const close = () => uiStore.closeModal()

  const loadPlaylists = async (launch = false) => {
    setPhase('loading')
    setErrMsg('')
    try {
      const res = await amFetch('/api/applemusic/playlists' + (launch ? '?launch=1' : ''))
      const json = await res.json()
      if (!res.ok) {
        setNotRunning(false)
        setErrMsg(json.detail ? `${json.error}：${json.detail}` : json.error || '读取失败')
        setPhase('error')
        return
      }
      const list: AMPlaylist[] = json.playlists || []
      setPlaylists(list)
      setSelected(new Set(list.filter((p) => p.count > 0).map((p) => p.name)))
      setNotRunning(false)
      setPhase('list')
    } catch {
      setErrMsg('无法连接 Echo 服务端')
      setPhase('error')
    }
  }

  useEffect(() => {
    cancelled.current = false
    ;(async () => {
      const remote = !isLocalPage()
      if (remote && !getBridge()) {
        setNeedSetup(true)
        setErrMsg('云端版本尚未连接本机 Apple Music')
        setPhase('error')
        return
      }
      try {
        const res = await amFetch('/api/applemusic/status')
        const json = await res.json()
        if (!res.ok) {
          setErrMsg(json.error || `服务返回 ${res.status}`)
          setPhase('error')
          return
        }
        if (!json.available) {
          setErrMsg(json.reason || '此设备不可用')
          setPhase('error')
          return
        }
        if (!json.running) {
          setNotRunning(true)
          setPhase('error')
          setErrMsg('「音乐」App 尚未启动')
          return
        }
        await loadPlaylists()
      } catch {
        setErrMsg(
          remote
            ? '连不上本机桥接服务：隧道可能已重建，请到「设置 → 云端连接本机」更新最新地址'
            : '无法连接 Echo 服务端'
        )
        setPhase('error')
      }
    })()
    return () => {
      cancelled.current = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const toggle = (name: string) => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(name)) next.delete(name)
      else next.add(name)
      return next
    })
  }

  /**
   * 跑匹配：首轮全量，之后仅对限流 / 网络失败的曲目重试。
   * 返回去重后的曲目、命中数（含同 ID 重复）与未命中清单。
   */
  const matchAll = async (
    plName: string,
    items: RawTrack[],
    seen: Set<number>,
    passes: number,
    onProgress: (done: number, total: number, pass: number, hits: number) => void,
    /** 用户主动重试时，连 not_found / no_result 也再跑一轮（可能换了匹配策略） */
    force = false
  ) => {
    const tracks: Track[] = []
    const missList: MissItem[] = []
    let hits = 0
    let pending = items
    for (let pass = 0; pass < passes && pending.length; pass++) {
      if (pass > 0) await sleep(pass === 1 ? 3000 : 8000)
      const next: RawTrack[] = []
      for (let i = 0; i < pending.length; i += CHUNK) {
        if (cancelled.current) return { tracks, hits, misses: missList }
        const chunk = pending.slice(i, i + CHUNK)
        onProgress(Math.min(i + chunk.length, pending.length), pending.length, pass + 1, hits)
        const results = await matchChunk(chunk)
        results.forEach((r, idx) => {
          const src = chunk[idx] ?? { t: r.t, ar: r.ar, al: '' }
          if (r.track) {
            hits++
            if (!seen.has(r.track.id)) {
              seen.add(r.track.id)
              tracks.push(r.track)
            }
          } else if ((force || transient(r.reason)) && pass < passes - 1) {
            next.push(src)
          } else {
            missList.push({ ...src, pl: plName, reason: r.reason || 'not_found' })
          }
        })
      }
      pending = next
    }
    return { tracks, hits, misses: missList }
  }

  const startImport = async () => {
    const picked = playlists.filter((p) => selected.has(p.name) && p.count > 0)
    if (!picked.length) return
    setPhase('importing')
    cancelled.current = false
    createdRef.current = new Map()

    let totalMatched = 0
    let totalTracks = 0
    let created = 0
    let skipped = 0
    const allMisses: MissItem[] = []
    const existingNames = new Set(userStore.getSnapshot().playlists.map((p) => p.name))

    for (const pl of picked) {
      if (cancelled.current) break
      setProgress({ pl: pl.name, done: 0, total: 0, matched: 0, pass: 1 })
      try {
        const res = await amFetch('/api/applemusic/tracks', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: pl.name }),
        })
        const json = await res.json()
        if (!res.ok) throw new Error(json.detail || json.error || '读取失败')
        const raw: RawTrack[] = (json.tracks || []).map((x: any) => ({
          t: x.t,
          ar: x.ar,
          al: x.al,
          ms: x.ms,
        }))
        totalTracks += raw.length

        const seen = new Set<number>()
        const { tracks, hits, misses: missList } = await matchAll(
          pl.name,
          raw,
          seen,
          3,
          (done, total, pass, hitCount) =>
            setProgress({ pl: pl.name, done, total, matched: hitCount, pass })
        )
        if (cancelled.current) break
        allMisses.push(...missList)

        if (tracks.length) {
          let name = pl.name
          let n = 2
          while (existingNames.has(name)) name = `${pl.name} (${n++})`
          existingNames.add(name)
          const made = userStore.createPlaylist(name, descFor(hits, raw.length), tracks, true)
          createdRef.current.set(pl.name, { id: made.id, total: raw.length })
          created++
          totalMatched += hits
        } else {
          skipped++
          toast(`「${toSimplified(pl.name)}」没有匹配到曲目，已跳过`)
        }
      } catch (e: any) {
        toast(`「${toSimplified(pl.name)}」导入失败：${e?.message || '未知错误'}`)
      }
    }

    if (!cancelled.current) {
      userStore.setAmLink({ at: Date.now(), playlists: created, tracks: totalMatched })
      setSummary({ playlists: created, matched: totalMatched, total: totalTracks, skipped })
      setMisses(allMisses)
      setPhase('done')
    } else {
      close()
    }
  }

  /** 对完成页列出的未命中曲目再跑两轮，命中的追加进已创建的歌单 */
  const retryMisses = async () => {
    if (!misses.length) return
    setPhase('importing')
    cancelled.current = false

    const groups = new Map<string, MissItem[]>()
    for (const m of misses) {
      const arr = groups.get(m.pl)
      if (arr) arr.push(m)
      else groups.set(m.pl, [m])
    }

    const rest: MissItem[] = []
    let gained = 0
    for (const [plName, items] of groups) {
      if (cancelled.current) {
        rest.push(...items)
        continue
      }
      setProgress({ pl: plName, done: 0, total: items.length, matched: 0, pass: 1 })
      const info = createdRef.current.get(plName)
      const snapshot = userStore.getSnapshot().playlists.find((p) => p.id === info?.id)
      const seen = new Set<number>((snapshot?.tracks || []).map((t) => t.id))
      const { tracks, hits, misses: still } = await matchAll(
        plName,
        items,
        seen,
        2,
        (done, total, pass, hitCount) =>
          setProgress({ pl: plName, done, total, matched: hitCount, pass }),
        true
      )
      rest.push(...still)
      gained += hits
      if (tracks.length && snapshot) {
        userStore.updatePlaylist(snapshot.id, {
          tracks: [...snapshot.tracks, ...tracks],
          desc: descFor(snapshot.tracks.length + tracks.length, info?.total ?? snapshot.tracks.length),
        })
      }
    }

    const nextMatched = summary.matched + gained
    userStore.setAmLink({ at: Date.now(), playlists: summary.playlists, tracks: nextMatched })
    setSummary({ ...summary, matched: nextMatched })
    setMisses(rest)
    setPhase('done')
  }

  const pct = progress.total ? Math.round((progress.done / progress.total) * 100) : 0
  /** macOS 访问音乐资料库的「媒体与 Apple Music」权限缺失 */
  const permissionIssue = /权限违例|-10004|not permitted|not authorized/i.test(errMsg)

  return (
    <div className="modal" onPointerDown={(e) => e.target === e.currentTarget && phase !== 'importing' && close()}>
      <div className="modal__box" style={{ maxWidth: 460 }}>
        <div className="auth__brand">
          <span className="auth__mark auth__mark--am"><IconApple size={18} /></span>
          <div>
            <div className="modal__title" style={{ marginBottom: 2 }}>链接 Apple Music</div>
            <div className="modal__desc" style={{ marginBottom: 0 }}>
              读取本机「音乐」App 歌单，匹配曲库后用于个性化推荐
            </div>
          </div>
        </div>

        {phase === 'loading' ? (
          <div className="am__state"><span className="lyrics__pulse" /> 正在读取音乐 App…</div>
        ) : null}

        {phase === 'error' ? (
          <div className="am__state am__state--col">
            <div>{errMsg}</div>
            <div className="am__hint">
              {needSetup
                ? '在 Mac 上运行 npm run bridge，把终端输出的隧道地址与访问令牌填进「设置 → Apple Music → 云端连接本机」，再回来导入。'
                : permissionIssue
                  ? '在「系统设置 → 隐私与安全性 → 媒体与 Apple Music」中勾选运行桥接的终端，然后重启 npm run bridge。'
                  : notRunning
                    ? '启动「音乐」App 后即可读取已登录 Apple Music 账户的歌单。'
                    : '请确认 Echo 服务端运行在装有「音乐」App 的 Mac 上，且已允许自动化访问。'}
            </div>
            <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
              {needSetup ? (
                <button
                  className="btn btn--primary btn--sm"
                  onClick={() => {
                    close()
                    navigate(href.settings)
                  }}
                >
                  前往设置
                </button>
              ) : notRunning ? (
                <button className="btn btn--primary btn--sm" onClick={() => loadPlaylists(true)}>
                  启动并读取
                </button>
              ) : (
                <button className="btn btn--ghost btn--sm" onClick={() => loadPlaylists()}>
                  <IconRefresh size={14} /> 重试
                </button>
              )}
              <button className="btn btn--ghost btn--sm" onClick={close}>关闭</button>
            </div>
          </div>
        ) : null}

        {phase === 'list' ? (
          <>
            <div className="am__list">
              {playlists.length === 0 ? (
                <div className="am__hint">音乐 App 中还没有用户歌单。</div>
              ) : (
                playlists.map((p) => {
                  const disabled = p.count === 0
                  const on = selected.has(p.name)
                  return (
                    <button
                      key={p.name}
                      className={`am__item${on ? ' am__item--on' : ''}${disabled ? ' am__item--off' : ''}`}
                      disabled={disabled}
                      onClick={() => toggle(p.name)}
                    >
                      <span className="am__check">{on ? <IconCheck size={14} /> : null}</span>
                      <span style={{ flex: 1, minWidth: 0, textAlign: 'left' }}>
                        <span className="am__name">{toSimplified(p.name)}</span>
                        <span className="am__sub">
                          {p.count} 首{p.smart ? ' · 智能歌单' : ''}{disabled ? ' · 空歌单' : ''}
                        </span>
                      </span>
                    </button>
                  )
                })
              )}
            </div>
            <div className="am__hint" style={{ marginTop: 10 }}>
              导入将按曲目名称与艺人匹配 Echo 曲库（含 30 秒试听），繁简与多区商店都会比对；
              被限流或网络失败的曲目会自动重试，仍未匹配到的会在完成后列出。
            </div>
            <div className="modal__foot">
              <button className="btn btn--ghost" onClick={close}>取消</button>
              <button
                className="btn btn--primary"
                disabled={!playlists.some((p) => selected.has(p.name) && p.count > 0)}
                onClick={startImport}
              >
                导入所选歌单
              </button>
            </div>
          </>
        ) : null}

        {phase === 'importing' ? (
          <div className="am__state am__state--col">
            <div>正在导入「{toSimplified(progress.pl)}」</div>
            <div className="am__bar">
              <span className="am__fill" style={{ width: `${pct}%` }} />
            </div>
            <div className="am__hint">
              {progress.done}/{progress.total} 首 · 已匹配 {progress.matched} 首
              {progress.pass > 1 ? ` · 第 ${progress.pass} 轮（重试失败曲目）` : ''}
              {progress.total > 60 ? ' · 曲库外曲目需在线匹配，请耐心等待' : ''}
            </div>
            <button
              className="btn btn--ghost btn--sm"
              style={{ marginTop: 12 }}
              onClick={() => {
                cancelled.current = true
              }}
            >
              停止导入
            </button>
          </div>
        ) : null}

        {phase === 'done' ? (
          <div className="am__state am__state--col">
            <div className="am__done">
              <IconCheck size={18} /> 导入完成
            </div>
            <div className="am__hint">
              生成 {summary.playlists} 个歌单 · 匹配 {summary.matched}/{summary.total} 首
              {summary.skipped ? ` · ${summary.skipped} 个歌单无匹配已跳过` : ''}
              。导入歌单只作为推荐偏好来源，打开即可查看延伸推荐与歌单电台。
            </div>

            {misses.length ? (
              <>
                <div className="am__hint" style={{ marginTop: 10, textAlign: 'left' }}>
                  未匹配 {misses.length} 首（可重试）：
                </div>
                <div className="am__list" style={{ maxHeight: 170, textAlign: 'left' }}>
                  {misses.slice(0, 80).map((m, i) => (
                    <div key={`${m.pl}-${m.t}-${i}`} className="am__item" style={{ cursor: 'default', padding: '7px 10px' }}>
                      <span style={{ flex: 1, minWidth: 0 }}>
                        <span className="am__name">{toSimplified(m.t)}</span>
                        <span className="am__sub">
                          {toSimplified(m.ar)} · {toSimplified(m.pl)} · {reasonLabel(m.reason)}
                        </span>
                      </span>
                    </div>
                  ))}
                  {misses.length > 80 ? (
                    <div className="am__hint">…另有 {misses.length - 80} 首未列出</div>
                  ) : null}
                </div>
              </>
            ) : null}

            <div style={{ display: 'flex', gap: 8, marginTop: 12, justifyContent: 'center' }}>
              <button
                className="btn btn--primary btn--sm"
                onClick={() => {
                  close()
                  navigate(href.playlists)
                }}
              >
                查看歌单
              </button>
              {misses.length ? (
                <button className="btn btn--ghost btn--sm" onClick={retryMisses}>
                  <IconRefresh size={14} /> 重试未匹配
                </button>
              ) : null}
              <button className="btn btn--ghost btn--sm" onClick={close}>关闭</button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  )
}
