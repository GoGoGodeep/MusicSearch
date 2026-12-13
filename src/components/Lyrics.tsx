/**
 * 真实歌词
 * ---------------------------------------------------------------
 * 来源 LRCLIB（经服务端代理），带时间轴时提供同步高亮与点击跳转。
 *
 * 关键约束：试听是 30 秒片段，除非曲目本身不足 45 秒（整曲都在片段内），
 * 否则片段在完整曲目中的起点未知。此时不猜测对齐，而是：
 *   · 默认静态展示，关闭不可靠的点击跳转
 *   · 允许用户用当前播放进度校准一次（「以当前进度对齐到此句」），
 *     偏移量按曲目存在本机，之后仍然可核对、可重置
 */
import { useEffect, useRef, useState } from 'react'
import type { Track } from '../lib/types'
import { fetchLyrics } from '../lib/lyrics'
import type { LyricLine, LyricsData } from '../lib/lyrics'
import { usePlayer, toast } from '../lib/hooks'
import { player } from '../lib/audio'
import { toSimplified } from '../lib/simplify'

const FULL_PREVIEW_MS = 45_000
const offsetKey = (id: number) => `echo.lyric.offset.${id}`

function readOffset(id: number): number | null {
  try {
    const raw = localStorage.getItem(offsetKey(id))
    if (raw === null) return null
    const n = Number(raw)
    return Number.isFinite(n) ? n : null
  } catch {
    return null
  }
}

function saveOffset(id: number, value: number) {
  try {
    localStorage.setItem(offsetKey(id), String(Math.round(value * 10) / 10))
  } catch {
    /* 隐私模式下忽略，仅当前会话有效 */
  }
}

function clearOffset(id: number) {
  try {
    localStorage.removeItem(offsetKey(id))
  } catch {
    /* 忽略 */
  }
}

function activeIndexOf(lines: LyricLine[], offset: number, time: number): number {
  let idx = -1
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].t + offset <= time + 0.12) idx = i
    else break
  }
  return idx
}

export function Lyrics({ track }: { track: Track; duration?: number }) {
  const ps = usePlayer()
  const [data, setData] = useState<LyricsData | null>(null)
  const [loading, setLoading] = useState(true)
  const [offset, setOffset] = useState<number | null>(() => readOffset(track.id))
  const [calibrating, setCalibrating] = useState(false)
  const activeRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    let alive = true
    setLoading(true)
    setData(null)
    setOffset(readOffset(track.id))
    setCalibrating(false)
    fetchLyrics(track).then((d) => {
      if (!alive) return
      setData(d)
      setLoading(false)
    })
    return () => {
      alive = false
    }
  }, [track.id])

  const duration = ps.duration || 30
  const time = ps.progress * duration
  const wholeTrackInPreview = (track.ms || 0) > 0 && (track.ms || 0) <= FULL_PREVIEW_MS
  const knownOffset = wholeTrackInPreview ? 0 : offset
  const synced = data?.status === 'synced'
  const lines = synced ? data.lines : []
  const active = synced && knownOffset !== null ? activeIndexOf(lines, knownOffset, time) : -1

  useEffect(() => {
    if (active < 0) return
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    activeRef.current?.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' })
  }, [active])

  const retry = () => {
    setLoading(true)
    fetchLyrics(track, true).then((d) => {
      setData(d)
      setLoading(false)
    })
  }

  const onLineClick = (line: LyricLine) => {
    if (!synced) return
    if (calibrating) {
      const next = time - line.t
      saveOffset(track.id, next)
      setOffset(next)
      setCalibrating(false)
      toast('已按当前播放进度校准歌词时间')
      return
    }
    if (knownOffset === null) {
      toast('试听片段起点未知，请先点「校准」')
      return
    }
    const target = line.t + knownOffset
    if (target < 0 || target > duration - 0.2) {
      toast('这一句不在 30 秒试听范围内')
      return
    }
    psSeek(target / duration)
  }

  const psSeek = (ratio: number) => {
    player.seek(ratio)
  }

  const resetCalibration = () => {
    clearOffset(track.id)
    setOffset(null)
    setCalibrating(false)
    toast('已清除该曲目的歌词校准')
  }

  if (loading) {
    return (
      <div className="lyrics lyrics--state">
        <div className="lyrics__state">
          <span className="lyrics__pulse" />
          正在查找歌词…
        </div>
      </div>
    )
  }

  if (!data || data.status === 'error') {
    return (
      <div className="lyrics lyrics--state">
        <div className="lyrics__state">
          <div>歌词服务暂时不可用</div>
          <button className="btn btn--ghost btn--sm" style={{ marginTop: 12 }} onClick={retry}>
            重试
          </button>
        </div>
      </div>
    )
  }

  if (data.status === 'none') {
    return (
      <div className="lyrics lyrics--state">
        <div className="lyrics__state">
          <div>暂无歌词</div>
          <div className="lyrics__statedesc">没有找到「{toSimplified(track.t)}」的歌词</div>
        </div>
      </div>
    )
  }

  if (data.status === 'instrumental') {
    return (
      <div className="lyrics lyrics--state">
        <div className="lyrics__state">
          <div>纯音乐，请欣赏</div>
          <div className="lyrics__statedesc">这首作品没有歌词</div>
        </div>
      </div>
    )
  }

  if (!synced) {
    return (
      <div className="lyrics lyrics--static">
        {data.plain.map((text, i) => (
          <div key={i} className="lyric">
            {toSimplified(text)}
          </div>
        ))}
        <div className="lyrics__note">纯文本歌词 · 来源 LRCLIB · 无时间轴，不提供跳转</div>
      </div>
    )
  }

  const canJump = knownOffset !== null

  return (
    <div className="lyrics lyrics--synced">
      <div className="lyrics__syncbar">
        {canJump ? (
          <span className="lyrics__syncstate">
            <span className="lyrics__dot" />
            {wholeTrackInPreview ? '整曲都在试听范围内，歌词按原时间轴同步' : '已按试听片段校准时间轴'}
          </span>
        ) : (
          <span className="lyrics__syncstate lyrics__syncstate--warn">
            试听片段起点未知，已关闭自动高亮与跳转；可点「校准」手动对齐一次
          </span>
        )}
        <span className="lyrics__synctools">
          {calibrating ? (
            <>
              <span className="lyrics__calhint">播放到你想对齐的位置，点击对应那一句</span>
              <button className="linkbtn" onClick={() => setCalibrating(false)}>
                取消
              </button>
            </>
          ) : (
            <>
              {!canJump || !wholeTrackInPreview ? (
                <button className="linkbtn" onClick={() => setCalibrating(true)}>
                  校准
                </button>
              ) : null}
              {offset !== null ? (
                <button className="linkbtn" onClick={resetCalibration}>
                  重置校准
                </button>
              ) : null}
            </>
          )}
        </span>
      </div>

      <div className={`lyrics__scroll${calibrating ? ' lyrics__scroll--cal' : ''}`}>
        {lines.map((line, i) => {
          const on = i === active
          const inRange = canJump
            ? line.t + (knownOffset as number) >= 0 && line.t + (knownOffset as number) <= duration - 0.2
            : false
          return (
            <div
              key={`${line.t}-${i}`}
              ref={on ? activeRef : undefined}
              className={`lyric${on ? ' lyric--on' : ''}${canJump && inRange ? ' lyric--jump' : ''}${calibrating ? ' lyric--cal' : ''}`}
              onClick={() => onLineClick(line)}
              role={canJump || calibrating ? 'button' : undefined}
              tabIndex={canJump || calibrating ? 0 : undefined}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  onLineClick(line)
                }
              }}
            >
              {toSimplified(line.text)}
            </div>
          )
        })}
        <div className="lyrics__note">
          来源 LRCLIB · 试听为 30 秒官方片段
          {canJump ? ' · 点击歌词可跳转' : ' · 未校准前不可跳转'}
        </div>
      </div>
    </div>
  )
}
