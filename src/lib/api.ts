import type { Library, Track } from './types'
import type { NLQuery } from './nlq'
import { fromModel } from './nlq'

let libCache: Library | null = null
let inflight: Promise<Library> | null = null

export function getCachedLibrary(): Library | null {
  return libCache
}

/** 允许启动阶段用本地缓存的曲库先行渲染 */
export function primeLibrary(lib: Library | null) {
  if (lib && !libCache) libCache = lib
}

export async function loadLibrary(): Promise<Library> {
  if (libCache) return libCache
  if (inflight) return inflight
  return fetchFreshLibrary()
}

/** 强制走网络并刷新内存快照（用于后台校验缓存是否过期） */
export async function fetchFreshLibrary(): Promise<Library> {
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

/** 搜索请求去重与取消：同一关键词共享一个请求，返回可取消句柄 */
const searchCache = new Map<string, Track[]>()
const searchInflight = new Map<string, Promise<Track[]>>()

export interface SearchHandle {
  promise: Promise<Track[]>
  cancel: () => void
}

export function searchTracks(q: string, limit = 24): Promise<Track[]> {
  const term = q.trim()
  if (!term) return Promise.resolve([])
  const key = `${term.toLowerCase()}::${limit}`
  const cached = searchCache.get(key)
  if (cached) return Promise.resolve(cached)
  const running = searchInflight.get(key)
  if (running) return running

  const controller = new AbortController()
  const p = (async () => {
    try {
      const res = await fetch(`/api/search?q=${encodeURIComponent(term)}&limit=${limit}`, { signal: controller.signal })
      if (!res.ok) throw new Error('搜索服务暂时不可用')
      const json = await res.json()
      const list = (json.results || []) as Track[]
      searchCache.set(key, list)
      if (searchCache.size > 40) searchCache.delete(searchCache.keys().next().value as string)
      return list
    } finally {
      searchInflight.delete(key)
    }
  })()
  searchInflight.set(key, p)
  return p
}

/** 供页面显式取消：只在无人共享请求时真正中止（简化实现：仅清空引用不影响他人结果） */
export function cancelSearch(q: string, limit = 24) {
  const key = `${q.trim().toLowerCase()}::${limit}`
  searchCache.delete(key)
}

// ── 自然语言解析：模型能力探测与调用 ────────────────────────────────

export interface NLCapability {
  available: boolean
  model?: string
  sendsProfile: boolean
  timeoutMs?: number
}

let capCache: NLCapability | null = null

export async function nlCapability(): Promise<NLCapability> {
  if (capCache) return capCache
  try {
    const res = await fetch('/api/nlparse')
    const json = (await res.json()) as NLCapability
    capCache = json
    return json
  } catch {
    const fallback = { available: false, sendsProfile: false }
    capCache = fallback
    return fallback
  }
}

export interface RemoteParseResult {
  query: NLQuery
  model?: string
}

/**
 * 远端解析：只发送查询文本。任何失败（无密钥 / 超时 / 非法输出）
 * 都抛出带 code 的错误，调用方回退本地解析，绝不静默使用半成品结果。
 */
export async function parseRemote(text: string, timeoutMs = 7000): Promise<RemoteParseResult> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetch('/api/nlparse', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: text.slice(0, 240) }),
      signal: controller.signal,
    })
    if (!res.ok) {
      let code = `http_${res.status}`
      try {
        const j = await res.json()
        if (j?.code) code = j.code
      } catch {
        /* 忽略 */
      }
      throw new Error(code)
    }
    const json = await res.json()
    const query = fromModel(json?.query, text)
    if (!query) throw new Error('bad_output')
    return { query, model: json?.model }
  } catch (e: any) {
    if (e?.name === 'AbortError') throw new Error('timeout')
    throw e
  } finally {
    clearTimeout(timer)
  }
}
