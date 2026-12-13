/**
 * 歌曲信息与外部链接
 * ---------------------------------------------------------------
 * 复制、导出、外部搜索都在这里收敛。原则：
 *   · 只展示真实存在的目标（没有桥接时 Apple Music 走网页搜索，而不是假装能写入本机）
 *   · 浏览器拦截弹窗、剪贴板不可用、接口失败都要给可见反馈，不静默失败
 */
import type { Track } from './types'
import { amFetch, getBridge, isLocalPage } from './bridge'
import { toast } from './hooks'
import { genreLabel } from './genres'
import { toSimplified } from './simplify'

export function trackInfoText(track: Track): string {
  const lines = [
    `${toSimplified(track.t)} — ${toSimplified(track.ar)}`,
    `专辑：${toSimplified(track.al || '—')}`,
  ]
  const meta: string[] = []
  if (track.y) meta.push(String(track.y))
  meta.push(genreLabel(track.cg || track.g))
  if (track.ms) meta.push(`${Math.floor(track.ms / 60000)}:${String(Math.floor((track.ms % 60000) / 1000)).padStart(2, '0')}`)
  lines.push(meta.join(' · '))
  lines.push('30 秒官方试听 · 来自 Apple Music / iTunes 公开目录')
  return lines.join('\n')
}

export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    /* 落到 textarea 兜底 */
  }
  try {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.setAttribute('readonly', '')
    ta.style.position = 'fixed'
    ta.style.opacity = '0'
    document.body.appendChild(ta)
    ta.select()
    const ok = document.execCommand('copy')
    ta.remove()
    return ok
  } catch {
    return false
  }
}

export async function copyTrackInfo(track: Track): Promise<boolean> {
  const ok = await copyText(trackInfoText(track))
  toast(ok ? '歌曲信息已复制' : '复制失败，请手动选择文本')
  return ok
}

/** 导出歌单为可读 JSON：只含曲目元信息与试听地址，便于迁移或备份 */
export function exportPlaylist(name: string, tracks: Track[]): boolean {
  if (!tracks.length) {
    toast('这个列表里没有曲目')
    return false
  }
  const payload = {
    name,
    exportedAt: new Date().toISOString(),
    count: tracks.length,
    source: 'Echo · 30 秒官方试听',
    tracks: tracks.map((t) => ({
      id: t.id,
      title: t.t,
      artist: t.ar,
      album: t.al,
      year: t.y || null,
      genre: genreLabel(t.cg || t.g),
      durationMs: t.ms,
      preview: t.p || null,
    })),
  }
  try {
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${name.replace(/[\\/:*?"<>|]/g, '_') || 'echo-playlist'}.json`
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 4000)
    toast(`已导出 ${tracks.length} 首曲目信息`)
    return true
  } catch {
    toast('导出失败')
    return false
  }
}

export type ExternalProvider = 'spotify' | 'netease' | 'qq' | 'applemusic'

export const PROVIDER_LABEL: Record<ExternalProvider, string> = {
  spotify: 'Spotify',
  netease: '网易云音乐',
  qq: 'QQ 音乐',
  applemusic: 'Apple Music',
}

function queryOf(track: Track): string {
  return `${toSimplified(track.t)} ${toSimplified(track.ar)}`.trim()
}

export function externalUrl(provider: ExternalProvider, track: Track): string {
  const q = encodeURIComponent(queryOf(track))
  switch (provider) {
    case 'spotify':
      return `https://open.spotify.com/search/${q}`
    case 'netease':
      return `https://music.163.com/#/search/m/?s=${q}&type=1`
    case 'qq':
      return `https://y.qq.com/n/ryqq/search?w=${q}`
    case 'applemusic':
      return `https://music.apple.com/search?term=${q}`
  }
}

/** 打开外部搜索；被拦截时复制链接并提示，而不是无声失败 */
export function openExternal(provider: ExternalProvider, track: Track): void {
  const url = externalUrl(provider, track)
  let win: Window | null = null
  try {
    win = window.open(url, '_blank', 'noopener')
  } catch {
    win = null
  }
  if (!win) {
    void copyText(url).then((ok) => toast(ok ? '浏览器拦截了新窗口，链接已复制' : '浏览器拦截了新窗口，请手动允许弹窗'))
    return
  }
  toast(`已在 ${PROVIDER_LABEL[provider]} 打开搜索`)
}

/** Apple Music：本机可用时直接打开「音乐」App，否则退回网页搜索 */
export async function openInAppleMusic(track: Track): Promise<void> {
  const canNative = isLocalPage() || !!getBridge()
  if (!canNative) {
    openExternal('applemusic', track)
    return
  }
  try {
    const res = await amFetch('/api/applemusic/open', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: track.id }),
    })
    if (!res.ok) {
      const j = await res.json().catch(() => null)
      toast(j?.error ? `打开失败：${j.error}` : '本机「音乐」App 未响应，已改用网页搜索')
      openExternal('applemusic', track)
      return
    }
    toast('已在本机「音乐」App 中打开')
  } catch {
    toast('无法连接本机 Apple Music，已改用网页搜索')
    openExternal('applemusic', track)
  }
}
