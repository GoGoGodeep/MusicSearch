/**
 * Apple Music 桥接客户端
 * ---------------------------------------------------------------
 * Apple Music 能力（读写本机「音乐」App）只能在 macOS 本机执行。
 * 云端页面的做法是：本机跑 server/bridge.js + 隧道，页面拿到隧道
 * 地址与访问令牌后，把 /api/applemusic/* 请求发到本机。
 *
 * 两种环境自动切换：
 *   · 页面本身来自回环地址（本机开发 / 本机使用）→ 同源请求，无需配置；
 *   · 页面来自线上域名 → 必须已配置桥接，否则请求会落到线上服务端，
 *     由 localOnly 拒绝（这是刻意的，线上服务端读不到任何人的音乐资料库）。
 */

export interface BridgeConfig {
  url: string
  token: string
}

export interface BridgeTestResult {
  ok: boolean
  message: string
}

const STORAGE_KEY = 'echo.bridge.v1'

let cache: BridgeConfig | null | undefined
const listeners = new Set<() => void>()

const emit = () => listeners.forEach((fn) => fn())

export function normalizeUrl(input: string): string {
  let s = String(input || '').trim().replace(/\/+$/, '')
  if (!s) return ''
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s
  return s
}

export function getBridge(): BridgeConfig | null {
  if (cache !== undefined) return cache
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) {
      cache = null
    } else {
      const p = JSON.parse(raw) as Partial<BridgeConfig> | null
      const url = normalizeUrl(String(p?.url || ''))
      const token = String(p?.token || '').trim()
      cache = url && token ? { url, token } : null
    }
  } catch {
    cache = null
  }
  return cache
}

export function setBridge(cfg: BridgeConfig): void {
  const next = { url: normalizeUrl(cfg.url), token: cfg.token.trim() }
  cache = next
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
  } catch {
    /* 隐私模式下写入失败：本次会话仍可用 */
  }
  emit()
}

export function clearBridge(): void {
  cache = null
  try {
    localStorage.removeItem(STORAGE_KEY)
  } catch {
    /* ignore */
  }
  emit()
}

export function subscribeBridge(fn: () => void): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

/** 页面是否运行在本机回环地址 */
export function isLocalPage(): boolean {
  return /^(localhost|127\.0\.0\.1|\[::1\]|::1)$/.test(location.hostname)
}

/** 线上页面且未配置桥接：Apple Music 入口应提示「未连接本机」 */
export function needsBridge(): boolean {
  return !isLocalPage() && !getBridge()
}

const timeout = (ms: number): { signal?: AbortSignal } => {
  try {
    return typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
      ? { signal: AbortSignal.timeout(ms) }
      : {}
  } catch {
    return {}
  }
}

/**
 * 统一的 Apple Music 请求入口。
 * 本机页面 → 同源；线上页面 → 隧道（带 Bearer 令牌）。
 */
export function amFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const cfg = getBridge()
  if (!cfg || isLocalPage()) return fetch(path, init)
  const headers = new Headers(init.headers || {})
  headers.set('Authorization', `Bearer ${cfg.token}`)
  return fetch(cfg.url + path, { ...init, headers })
}

/** 设备上是否装有 / 可访问 Apple Music（含桥接连通性） */
export async function testBridge(cfg: BridgeConfig): Promise<BridgeTestResult> {
  const url = normalizeUrl(cfg.url)
  const token = cfg.token.trim()
  if (!url || !token) return { ok: false, message: '地址与令牌都需要填写' }

  try {
    const ping = await fetch(url + '/bridge/ping', timeout(8000))
    if (!ping.ok) return { ok: false, message: `隧道返回 ${ping.status}，请确认地址正确` }
    const meta = await ping.json().catch(() => null)
    if (!meta?.ok) return { ok: false, message: '该地址不是 Echo 桥接服务' }
    if (meta.platform && meta.platform !== 'darwin') {
      return { ok: false, message: '桥接服务不在 macOS 上，无法访问「音乐」App' }
    }
  } catch {
    return { ok: false, message: '连不上隧道地址，请确认本机桥接与隧道都已启动' }
  }

  try {
    const res = await fetch(url + '/api/applemusic/status', {
      headers: { Authorization: `Bearer ${token}` },
      ...timeout(15000),
    })
    if (res.status === 401) return { ok: false, message: '访问令牌不正确' }
    const json = await res.json().catch(() => null)
    if (!res.ok) return { ok: false, message: json?.error || `服务返回 ${res.status}` }
    if (!json?.available) return { ok: false, message: json?.reason || '本机 Apple Music 不可用' }
    return {
      ok: true,
      message: json.running ? '已连通，音乐 App 正在运行' : '已连通，但「音乐」App 未启动',
    }
  } catch {
    return { ok: false, message: '令牌校验没有完成，请重试' }
  }
}
