/**
 * 浏览器本地数据库（IndexedDB）
 * ---------------------------------------------------------------
 * 作为 localStorage 的镜像层，解决两个问题：
 *   1. localStorage 上限约 5 MB，歌单/收藏累积后可能写入失败
 *   2. localStorage 被单独清理时，主数据会整份丢失
 *
 * 写入策略：localStorage 为主（同步、启动即读），IndexedDB 为镜像
 * （异步、容量大）。启动时若 localStorage 为空而镜像仍在，则自动回填。
 * 隐私模式下 IndexedDB 可能不可用，所有操作静默降级，不影响主流程。
 */

const DB_NAME = 'echo-local'
const DB_VERSION = 1
const STORE = 'kv'

let dbPromise: Promise<IDBDatabase> | null = null

function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise

  const attempt = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB 不可用'))
      return
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE)
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error ?? new Error('打开本地数据库失败'))
    req.onblocked = () => reject(new Error('本地数据库被其他标签页占用'))
  })

  // 失败时清掉缓存，下次调用可重试
  dbPromise = attempt.catch((err: unknown) => {
    dbPromise = null
    throw err
  })
  return dbPromise
}

export async function idbSet(key: string, value: unknown): Promise<boolean> {
  try {
    const db = await openDB()
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite')
      tx.objectStore(STORE).put(value, key)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
      tx.onabort = () => reject(tx.error)
    })
    return true
  } catch {
    return false
  }
}

export async function idbGet<T>(key: string): Promise<T | null> {
  try {
    const db = await openDB()
    return await new Promise<T | null>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly')
      const req = tx.objectStore(STORE).get(key)
      req.onsuccess = () => resolve((req.result as T) ?? null)
      req.onerror = () => reject(req.error)
    })
  } catch {
    return null
  }
}

export async function idbDel(key: string): Promise<void> {
  try {
    const db = await openDB()
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite')
      tx.objectStore(STORE).delete(key)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
  } catch {
    /* 忽略 */
  }
}

/** JSON 体积估算，用于在界面上展示存储占用 */
export function estimateBytes(value: unknown): number {
  try {
    return new Blob([JSON.stringify(value)]).size
  } catch {
    return 0
  }
}

export function formatBytes(n: number): string {
  if (!n) return '0 B'
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / 1024 / 1024).toFixed(2)} MB`
}
