import type { Library, Track } from './types'

let libCache: Library | null = null
let inflight: Promise<Library> | null = null

export function getCachedLibrary(): Library | null {
  return libCache
}

export async function loadLibrary(): Promise<Library> {
  if (libCache) return libCache
  if (inflight) return inflight

  inflight = (async () => {
    const res = await fetch('/api/library')
    if (!res.ok) {
      let detail = `HTTP ${res.status}`
      try {
        const j = await res.json()
        if (j?.error) detail = j.error
      } catch {
        /* 忽略解析失败 */
      }
      throw new Error(detail)
    }
    const data = (await res.json()) as Library
    libCache = data
    return data
  })()

  try {
    return await inflight
  } finally {
    inflight = null
  }
}

export async function searchTracks(q: string, limit = 24): Promise<Track[]> {
  const term = q.trim()
  if (!term) return []
  const res = await fetch(`/api/search?q=${encodeURIComponent(term)}&limit=${limit}`)
  if (!res.ok) throw new Error('搜索服务暂时不可用')
  const json = await res.json()
  return (json.results || []) as Track[]
}
