/**
 * 真实歌词
 * ---------------------------------------------------------------
 * 通过服务端 /api/lyrics（代理 LRCLIB）获取真实歌词。
 * 返回 LRC 时间轴文本或纯文本；试听为歌曲节选、起点未知，
 * 因此不做逐行时间同步，仅完整展示歌词内容。
 */
import type { Track } from './types'

export interface LyricLine {
  t: number
  text: string
}

export interface LyricsData {
  status: 'synced' | 'plain' | 'instrumental' | 'none' | 'error'
  /** 有时间轴的歌词行（t 为全曲时间，秒） */
  lines: LyricLine[]
  /** 纯文本歌词行 */
  plain: string[]
}

/** 解析 LRC：支持一行多时间戳、毫秒位、跳过元数据标签 */
export function parseLrc(lrc: string): LyricLine[] {
  const out: LyricLine[] = []
  const tagRe = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g
  for (const raw of String(lrc || '').split(/\r?\n/)) {
    const line = raw.trim()
    if (!line) continue
    tagRe.lastIndex = 0
    const stamps: number[] = []
    let m: RegExpExecArray | null
    while ((m = tagRe.exec(line))) {
      const min = Number(m[1])
      const sec = Number(m[2])
      const fracRaw = m[3] || '0'
      const frac = Number(fracRaw) / Math.pow(10, fracRaw.length)
      stamps.push(min * 60 + sec + frac)
    }
    if (!stamps.length) continue
    const text = line.replace(tagRe, '').trim()
    if (!text) continue
    // 跳过 [ar:xxx] 之类元数据（无时间戳的已被过滤，这里防 [00:00.00]ti:... 形式）
    if (/^(ti|ar|al|by|offset|re|ve|length|au|lrclib):/i.test(text)) continue
    for (const t of stamps) out.push({ t, text })
  }
  out.sort((a, b) => a.t - b.t)
  return out
}

const cache = new Map<number, Promise<LyricsData>>()

export function fetchLyrics(track: Track, force = false): Promise<LyricsData> {
  if (!force) {
    const hit = cache.get(track.id)
    if (hit) return hit
  }
  const p = (async (): Promise<LyricsData> => {
    try {
      const params = new URLSearchParams({
        title: track.t,
        artist: track.ar,
        album: track.al || '',
        duration: String(Math.round((track.ms || 0) / 1000)),
      })
      const res = await fetch('/api/lyrics?' + params.toString())
      if (!res.ok) return { status: 'error', lines: [], plain: [] }
      const json = await res.json()
      if (!json.found) return { status: 'none', lines: [], plain: [] }
      if (json.instrumental) return { status: 'instrumental', lines: [], plain: [] }
      if (json.synced) {
        const lines = parseLrc(json.synced)
        if (lines.length) return { status: 'synced', lines, plain: [] }
      }
      if (json.plain) {
        const plain = String(json.plain)
          .split(/\r?\n/)
          .map((s: string) => s.trim())
          .filter(Boolean)
        if (plain.length) return { status: 'plain', lines: [], plain }
      }
      return { status: 'none', lines: [], plain: [] }
    } catch {
      return { status: 'error', lines: [], plain: [] }
    }
  })()
  cache.set(track.id, p)
  // 失败结果不长期缓存，允许重试
  p.then((d) => {
    if (d.status === 'error') cache.delete(track.id)
  })
  return p
}