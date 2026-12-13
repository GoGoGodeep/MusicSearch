import { useEffect, useState } from 'react'
import type { Track } from '../lib/types'
import { fetchLyrics } from '../lib/lyrics'
import type { LyricsData } from '../lib/lyrics'
import { toSimplified } from '../lib/simplify'

/**
 * 真实歌词展示（来源 LRCLIB，经服务端代理）。
 * 试听为 30 秒歌曲节选、起点未知，无法与全曲时间轴对齐，
 * 因此完整展示歌词供浏览，不做虚假的逐行高亮。
 */
export function Lyrics({ track }: { track: Track; duration?: number }) {
  const [data, setData] = useState<LyricsData | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let alive = true
    setLoading(true)
    setData(null)
    fetchLyrics(track).then((d) => {
      if (!alive) return
      setData(d)
      setLoading(false)
    })
    return () => {
      alive = false
    }
  }, [track.id])

  const retry = () => {
    setLoading(true)
    fetchLyrics(track, true).then((d) => {
      setData(d)
      setLoading(false)
    })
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

  const texts =
    data.status === 'synced' ? data.lines.map((l) => l.text) : data.plain

  return (
    <div className="lyrics lyrics--static">
      {texts.map((text, i) => (
        <div key={i} className="lyric">
          {toSimplified(text)}
        </div>
      ))}
      <div className="lyrics__note">
        {data.status === 'synced'
          ? '完整歌词 · 试听为歌曲节选，不与播放进度对齐'
          : '纯文本歌词'}
        {' · 来源 LRCLIB'}
      </div>
    </div>
  )
}