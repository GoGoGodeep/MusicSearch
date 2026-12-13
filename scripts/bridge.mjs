#!/usr/bin/env node
/**
 * 一条命令拉起「本机桥接服务 + 公网隧道」
 * ---------------------------------------------------------------
 * 用途：让线上 Echo 能读写本机「音乐」App 的歌单。
 *
 *   1. server/bridge.js —— 把 Apple Music 能力暴露在 127.0.0.1:3101（令牌保护）
 *   2. 隧道           —— 把该端口映射成一个公网 https 地址
 *
 * 隧道两选一（默认 localhost.run，可用 --tunnel= 切换）：
 *   localhost.run 无需安装任何东西，走系统自带 ssh，地址形如 https://xxx.app.lhr.life
 *   cloudflared   需先放 tools/cloudflared，地址形如 https://xxx.trycloudflare.com
 *
 * 隧道断开会自动重连（新地址会重新打印，届时在设置里更新一次）。
 * 跑完把终端打印的「地址 + 令牌」粘到线上 设置 → Apple Music → 云端连接本机。
 */

import { execFile, spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const DATA = path.join(ROOT, 'data')
const TOKEN_PATH = path.join(DATA, 'bridge-token.txt')
const URL_PATH = path.join(DATA, 'bridge-url.txt')
const PORT = Number(process.env.ECHO_BRIDGE_PORT || 3101)
const CLOUDFLARED = process.env.CLOUDFLARED_PATH || path.join(ROOT, 'tools', 'cloudflared')

const tunnelFlag = process.argv.find((a) => a.startsWith('--tunnel='))
const asked = String(tunnelFlag ? tunnelFlag.split('=')[1] : process.env.ECHO_TUNNEL || '')
  .trim()
  .toLowerCase()
const hasCloudflared = fs.existsSync(CLOUDFLARED)

function pickTunnel() {
  if (asked === 'none' || asked === 'off') return 'none'
  if (asked === 'cloudflared') {
    if (!hasCloudflared) {
      console.error(`\n指定了 cloudflared，但找不到二进制：${CLOUDFLARED}\n`)
      process.exit(1)
    }
    return 'cloudflared'
  }
  if (asked === 'localhostrun' || asked === 'localhost.run' || asked === 'ssh') return 'localhostrun'
  // 默认走 localhost.run：零安装、已实测；cloudflared 需显式 --tunnel=cloudflared
  return 'localhostrun'
}

const PROVIDER = pickTunnel()

const children = []
let stopping = false

function stop(code = 0) {
  if (stopping) return
  stopping = true
  for (const child of children) {
    try {
      child.kill('SIGTERM')
    } catch {
      /* 已退出 */
    }
  }
  setTimeout(() => process.exit(code), 400)
}

process.on('SIGINT', () => {
  console.log('\n· 正在停止桥接与隧道…')
  stop(0)
})
process.on('SIGTERM', () => stop(0))

// ── 1. 桥接服务 ────────────────────────────────────────────────────
const bridge = spawn(process.execPath, [path.join(ROOT, 'server', 'bridge.js')], {
  cwd: ROOT,
  env: { ...process.env, ECHO_BRIDGE_PORT: String(PORT) },
  stdio: ['ignore', 'pipe', 'pipe'],
})
children.push(bridge)
bridge.stdout.on('data', (d) => process.stdout.write('[bridge] ' + d))
bridge.stderr.on('data', (d) => process.stderr.write('[bridge] ' + d))
bridge.on('exit', (code) => {
  if (!stopping) {
    console.error(`\n桥接服务已退出（exit ${code}）`)
    stop(1)
  }
})

function readToken() {
  if (process.env.ECHO_BRIDGE_TOKEN) return process.env.ECHO_BRIDGE_TOKEN.trim()
  try {
    return fs.readFileSync(TOKEN_PATH, 'utf8').trim()
  } catch {
    return ''
  }
}

let announced = false
let reconnectAttempts = 0
/** 当前隧道子进程，供连通性自检使用 */
let currentTunnel = null

/**
 * 隧道打印出地址，并不代表边缘已能回源。
 * localhost.run 重连后常出现「no tunnel」：本地 ssh 活着，公网 502。
 * 因此拿到地址后先快检一次，之后每 60 秒巡一次，连续两次失败就重建隧道。
 */
let healthTimer = null

function startHealthCheck(url, tunnel) {
  if (healthTimer) clearInterval(healthTimer)
  let fails = 0
  healthTimer = setInterval(async () => {
    if (stopping) return
    try {
      const res = await fetch(url + '/bridge/ping', { signal: AbortSignal.timeout(10000) })
      if (res.ok) {
        fails = 0
        return
      }
      fails += 1
    } catch {
      fails += 1
    }
    if (fails >= 2) {
      console.error('[健康检查] 隧道连续不可用，正在重建…')
      clearInterval(healthTimer)
      healthTimer = null
      try {
        tunnel.kill('SIGTERM')
      } catch {
        /* 已退出 */
      }
    }
  }, 60000)
  if (typeof healthTimer.unref === 'function') healthTimer.unref()
}

function verifyTunnel(url, tunnel) {
  setTimeout(async () => {
    if (stopping) return
    try {
      const res = await fetch(url + '/bridge/ping', { signal: AbortSignal.timeout(10000) })
      const json = await res.json().catch(() => null)
      if (res.ok && json?.ok) {
        startHealthCheck(url, tunnel)
        return
      }
      throw new Error('HTTP ' + res.status)
    } catch (err) {
      console.error(
        `[自检] 隧道暂不可用（${String(err && err.message).slice(0, 50)}），正在重建…`
      )
      try {
        tunnel.kill('SIGTERM')
      } catch {
        /* 已退出 */
      }
    }
  }, 4000)
}

function announce(url) {
  if (announced) return
  announced = true
  reconnectAttempts = 0

  const token = readToken()
  try {
    fs.mkdirSync(DATA, { recursive: true })
    fs.writeFileSync(URL_PATH, url + '\n')
  } catch {
    /* 写盘失败不影响隧道使用 */
  }

  const line = '─'.repeat(66)
  console.log('\n' + line)
  console.log(`  Echo 云端 → 本机桥接 已就绪（${PROVIDER}）\n`)
  console.log('  隧道地址   ' + url)
  console.log('  访问令牌   ' + (token || '（未读到，见 data/bridge-token.txt）'))
  console.log('\n  线上 Echo → 设置 → Apple Music →「云端连接本机」')
  console.log('  粘贴上面两项后点「保存并测试」。此窗口需保持运行。')
  console.log('  隧道地址每次重启都会变化，地址变了在设置里更新即可。')
  console.log(line + '\n')

  if (currentTunnel) verifyTunnel(url, currentTunnel)
}

// ── 2. 隧道 ────────────────────────────────────────────────────────
const URL_RE = /https:\/\/[a-z0-9][a-z0-9.-]*\.(?:trycloudflare\.com|lhr\.life)/i
const NOISE_RE = /\bERR\b|error|failed|refused|denied|Permission|Permanently added/i
const tail = []

function track(line) {
  tail.push(line)
  if (tail.length > 25) tail.shift()
  const match = URL_RE.exec(line)
  if (match) announce(match[0])
}

function spawnTunnel() {
  if (PROVIDER === 'cloudflared') {
    return spawn(CLOUDFLARED, ['tunnel', '--url', `http://127.0.0.1:${PORT}`, '--no-autoupdate'], {
      stdio: ['ignore', 'pipe', 'pipe'],
    })
  }
  return spawn(
    'ssh',
    [
      '-T',
      '-o',
      'StrictHostKeyChecking=no',
      '-o',
      'UserKnownHostsFile=/dev/null',
      '-o',
      'ExitOnForwardFailure=yes',
      '-o',
      'ServerAliveInterval=20',
      '-o',
      'ServerAliveCountMax=6',
      '-o',
      'TCPKeepAlive=yes',
      '-R',
      `80:127.0.0.1:${PORT}`,
      'nokey@localhost.run',
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] }
  )
}

function startTunnel() {
  if (stopping) return

  const tunnel = spawnTunnel()
  children.push(tunnel)
  currentTunnel = tunnel

  const onChunk = (chunk) => {
    for (const line of String(chunk).split('\n')) {
      if (!line.trim()) continue
      track(line)
      if (NOISE_RE.test(line) && !URL_RE.test(line)) process.stderr.write('[tunnel] ' + line + '\n')
    }
  }

  tunnel.stdout.on('data', onChunk)
  tunnel.stderr.on('data', onChunk)

  tunnel.on('exit', (code) => {
    if (stopping) return
    reconnectAttempts += 1
    const wait = Math.min(30000, 3000 * reconnectAttempts)
    console.error(`\n隧道断开（exit ${code}），${Math.round(wait / 1000)} 秒后自动重连…`)
    if (!announced) console.error('最近输出：\n' + tail.join('\n'))
    // 重连会分配新地址，需要重新打印一次
    announced = false
    tail.length = 0
    setTimeout(startTunnel, wait)
  })
}

if (PROVIDER === 'none') {
  console.log(`\n已跳过隧道（--tunnel=none）。仅本机 http://127.0.0.1:${PORT} 可用。\n`)
} else {
  startTunnel()
}

/**
 * 自检「媒体与 Apple Music」权限。
 * macOS 14+ 起访问音乐资料库需要单独授权，缺失时 AppleScript 报 -10004，
 * 页面只会显示「读取歌单失败」，这里提前把原因和入口打出来。
 */
function checkMusicAccess() {
  execFile(
    'osascript',
    ['-e', 'tell application "Music" to count user playlists'],
    { timeout: 15000 },
    (err, stdout, stderr) => {
      if (!err) {
        console.log(`[检查] 「音乐」App 资料库可访问（${String(stdout).trim()} 个歌单）\n`)
        return
      }
      const msg = String(stderr || err.message).trim()
      if (!/-10004|权限违例|not permitted|not authorized/i.test(msg)) {
        console.log(`[检查] 读取「音乐」App 未成功：${msg.slice(0, 120)}\n`)
        return
      }
      const line = '!'.repeat(66)
      console.log(line)
      console.log('  ⚠ 缺少「媒体与 Apple Music」权限，读取歌单会被系统拒绝')
      console.log('')
      console.log('  系统设置 → 隐私与安全性 → 媒体与 Apple Music')
      console.log('  勾选你当前使用的终端（Terminal / iTerm / WorkBuddy），再重跑本命令')
      console.log(line + '\n')
    }
  )
}

setTimeout(checkMusicAccess, 1800)
