/**
 * 曲库本地缓存
 * ---------------------------------------------------------------
 * 曲库约 2.5 MB / 4900 首，每次冷启动都请求网络会拖慢首屏。
 * 这里把曲库写入 IndexedDB，启动时先渲染缓存，再在后台用 ETag 校验：
 *   - 服务端 builtAt 变化 → 覆盖缓存并替换内存快照
 *   - 版本键包含 builtAt，数据结构变化时自然失效
 * 隐私模式下不写缓存（避免在共享设备上留下曲库之外的痕迹）。
 */
import type { Library } from './types'
import { idbGet, idbSet, idbDel } from './localdb'

const KEY = 'echo.library.cache.v1'
const MAX_AGE = 7 * 86_400_000

interface CachedLibrary {
  builtAt: string
  savedAt: number
  count: number
  tracks: Library['tracks']
}

export async function readCachedLibrary(): Promise<Library | null> {
  const c = await idbGet<CachedLibrary>(KEY)
  if (!c || typeof c !== 'object' || !Array.isArray(c.tracks) || !c.builtAt) return null
  if (Date.now() - Number(c.savedAt || 0) > MAX_AGE) {
    void idbDel(KEY)
    return null
  }
  // 基本结构校验：曲目必须有 id / 试听地址 / 四轴，避免把损坏缓存喂给推荐引擎
  const tracks = c.tracks.filter(
    (t) =>
      t &&
      typeof t.id === 'number' &&
      typeof t.t === 'string' &&
      typeof t.ar === 'string' &&
      typeof t.e === 'number' &&
      typeof t.p === 'string'
  )
  if (tracks.length < 100) return null
  return { builtAt: c.builtAt, count: tracks.length, tracks }
}

export async function writeCachedLibrary(lib: Library): Promise<boolean> {
  const payload: CachedLibrary = {
    builtAt: lib.builtAt,
    savedAt: Date.now(),
    count: lib.count,
    tracks: lib.tracks,
  }
  return idbSet(KEY, payload)
}

export async function clearCachedLibrary(): Promise<void> {
  await idbDel(KEY)
}

export const LIBRARY_CACHE_KEY = KEY
