/**
 * 本机桥接服务（隧道后端）
 * ---------------------------------------------------------------
 * Apple Music 相关能力依赖 AppleScript 读取/写入本机「音乐」App，
 * 只能在 macOS 上运行。云端版本要使用这些能力，就让本机跑一个
 * 桥接服务，再由隧道（cloudflared）把公网请求转进来。
 *
 * 与主服务 server/index.js 的差别只有两点：
 *   1. 独立端口（默认 3101），隧道指向它，主服务照旧只服务前端与曲库；
 *   2. 访问控制从「仅回环地址」换成「Bearer 令牌 + Origin 白名单」——
 *      隧道入口在公网，任何人都可能扫到地址，必须凭证才能操作音乐资料库。
 *
 * 令牌首次启动自动生成并写入 data/bridge-token.txt（权限 600）。
 */

import express from 'express'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { mountAppleMusic } from './applemusic.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const DATA = path.join(ROOT, 'data')
const LIB_PATH = path.join(DATA, 'library.json')
const TOKEN_PATH = path.join(DATA, 'bridge-token.txt')
const PORT = Number(process.env.ECHO_BRIDGE_PORT || 3101)
const VERBOSE = process.env.ECHO_BRIDGE_VERBOSE === '1'

// ── 访问令牌 ────────────────────────────────────────────────────────
function resolveToken() {
  const fromEnv = String(process.env.ECHO_BRIDGE_TOKEN || '').trim()
  if (fromEnv) return fromEnv
  try {
    const saved = fs.readFileSync(TOKEN_PATH, 'utf8').trim()
    if (saved) return saved
  } catch {
    /* 首次启动，走生成分支 */
  }
  const token = crypto.randomBytes(24).toString('hex')
  fs.mkdirSync(DATA, { recursive: true })
  fs.writeFileSync(TOKEN_PATH, token + '\n', { mode: 0o600 })
  return token
}

const TOKEN = resolveToken()

// ── 来源白名单 ──────────────────────────────────────────────────────
// 通配规则：* 匹配任意非斜杠字符，例如 https://*.app.workbuddy.host
const ORIGIN_RULES = String(
  process.env.ECHO_BRIDGE_ORIGINS ||
    [
      'https://echo-taste.app.workbuddy.host',
      'https://*.app.workbuddy.host',
      'http://localhost:*',
      'http://127.0.0.1:*',
    ].join(',')
)
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean)

const originMatchers = ORIGIN_RULES.map((rule) => {
  const escaped = rule.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*')
  return new RegExp('^' + escaped + '$', 'i')
})

const originAllowed = (origin) => originMatchers.some((re) => re.test(origin))

// ── 曲库（仅 /match 需要）───────────────────────────────────────────
let libCache = { mtime: 0, parsed: null }

function loadLibrary() {
  try {
    const stat = fs.statSync(LIB_PATH)
    if (libCache.parsed && libCache.mtime === stat.mtimeMs) return libCache.parsed
    const parsed = JSON.parse(fs.readFileSync(LIB_PATH, 'utf8'))
    parsed.__mtime = stat.mtimeMs
    libCache = { mtime: stat.mtimeMs, parsed }
    return parsed
  } catch {
    return libCache.parsed
  }
}

// ── 服务 ────────────────────────────────────────────────────────────
const app = express()
app.disable('x-powered-by')

app.use((req, res, next) => {
  const origin = req.headers.origin
  if (origin) {
    if (!originAllowed(origin)) {
      return res.status(403).json({ error: '来源未被允许', code: 'origin_denied' })
    }
    res.setHeader('Access-Control-Allow-Origin', origin)
    res.setHeader('Vary', 'Origin')
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type')
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
    res.setHeader('Access-Control-Max-Age', '600')
  }
  if (req.method === 'OPTIONS') return res.status(204).end()
  if (VERBOSE) console.log(`${req.method} ${req.path}${origin ? ' ← ' + origin : ''}`)
  next()
})

/** 常量时间比较，避免令牌被逐位试探 */
const requireToken = (req, res, next) => {
  const raw = String(req.headers.authorization || '')
  const m = /^Bearer\s+(\S+)$/i.exec(raw)
  if (!m) return res.status(401).json({ error: '缺少访问令牌', code: 'no_token' })
  const given = Buffer.from(m[1])
  const want = Buffer.from(TOKEN)
  const ok = given.length === want.length && crypto.timingSafeEqual(given, want)
  if (!ok) return res.status(401).json({ error: '访问令牌不正确', code: 'bad_token' })
  next()
}

// 探测端点：不校验令牌，也不泄露本机信息，仅用于确认隧道是否连通
app.get('/bridge/ping', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store')
  res.json({ ok: true, app: 'echo-bridge', platform: process.platform, at: Date.now() })
})

mountAppleMusic(app, loadLibrary, { guard: requireToken })

app.listen(PORT, '0.0.0.0', () => {
  const lib = loadLibrary()
  console.log(`▶ Echo 桥接服务已启动  http://0.0.0.0:${PORT}`)
  console.log(`  曲库 ${lib ? lib.count : 0} 首 · 平台 ${process.platform} · 令牌 ${TOKEN.slice(0, 6)}…`)
  if (process.platform !== 'darwin') {
    console.warn('  ⚠ 非 macOS 平台：Apple Music 相关接口将返回不可用')
  }
})
