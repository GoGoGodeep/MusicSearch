/**
 * 播放控制
 * ---------------------------------------------------------------
 * 单例 HTMLAudioElement + Web Audio 分析链路：
 *   source → GainNode → AnalyserNode → destination
 * 试听片段约 30 秒，播放结束后自动续播队列。
 */

import type { Track } from './types'

export type RepeatMode = 'off' | 'all' | 'one'

export interface PlayerState {
  current: Track | null
  queue: Track[]
  index: number
  playing: boolean
  progress: number
  duration: number
  volume: number
  muted: boolean
  shuffle: boolean
  repeat: RepeatMode
  error: string | null
  analyzed: boolean
}

type Listener = () => void

/** 5 秒内主动切歌才算「跳过」；试听到 82% 视为完成 */
const COMPLETE_RATIO = 0.82
const SKIP_MS = 5000

class PlayerController {
  private audio: HTMLAudioElement
  private ctx: AudioContext | null = null
  private analyser: AnalyserNode | null = null
  private gain: GainNode | null = null
  private sourceNode: MediaElementAudioSourceNode | null = null
  private freq: Uint8Array<ArrayBuffer> | null = null

  private state: PlayerState = {
    current: null,
    queue: [],
    index: -1,
    playing: false,
    progress: 0,
    duration: 0,
    volume: 0.82,
    muted: false,
    shuffle: false,
    repeat: 'off',
    error: null,
    analyzed: false,
  }

  private listeners = new Set<Listener>()
  private reported: Set<string> = new Set()
  private onFeedback:
    | ((track: Track, kind: 'complete' | 'skip', ratio: number, extra: { ms: number; auto: boolean }) => void)
    | null = null
  private onAutoplay: ((last: Track) => void) | null = null
  private shuffleOrder: number[] = []
  /** 加载失败标记：网络中断导致的提前结束不计跳过 */
  private loadFailed = false

  constructor() {
    this.audio = new Audio()
    this.audio.preload = 'metadata'
    this.audio.crossOrigin = 'anonymous'
    this.audio.volume = this.state.volume

    this.audio.addEventListener('loadedmetadata', () => {
      this.loadFailed = false
      this.patch({ duration: Number.isFinite(this.audio.duration) ? this.audio.duration : 30 })
    })
    this.audio.addEventListener('timeupdate', () => {
      const d = this.audio.duration || 1
      this.patch({ progress: Math.min(1, this.audio.currentTime / d), duration: d })
    })
    this.audio.addEventListener('play', () => this.patch({ playing: true, error: null }))
    this.audio.addEventListener('pause', () => this.patch({ playing: false }))
    this.audio.addEventListener('ended', () => {
      this.commitFeedback('complete', 1)
      if (this.state.repeat === 'one') {
        this.audio.currentTime = 0
        void this.audio.play()
        return
      }
      this.next(true)
    })
    this.audio.addEventListener('error', () => {
      this.loadFailed = true
      this.patch({ playing: false, error: '该曲目试听暂不可用' })
    })
  }

  getSnapshot = (): PlayerState => this.state

  subscribe = (fn: Listener): (() => void) => {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  setFeedbackHandler(
    fn: ((track: Track, kind: 'complete' | 'skip', ratio: number, extra: { ms: number; auto: boolean }) => void) | null
  ) {
    this.onFeedback = fn
  }

  /** 队列自然播完且未开循环时的续播策略（由 App 注入电台推荐） */
  setAutoplayHandler(fn: ((last: Track) => void) | null) {
    this.onAutoplay = fn
  }

  getTime(): number {
    return this.audio.currentTime
  }

  private patch(p: Partial<PlayerState>) {
    this.state = { ...this.state, ...p }
    this.listeners.forEach((l) => l())
  }

  private commitFeedback(kind: 'complete' | 'skip', ratio: number, auto = false) {
    const t = this.state.current
    if (!t) return
    const ms = Math.round((this.audio.currentTime || 0) * 1000)
    const key = `${t.id}:${kind}:${Math.round(ratio * 10)}`
    if (this.reported.has(key)) return
    this.reported.add(key)
    this.onFeedback?.(t, kind, ratio, { ms, auto })
  }

  /**
   * 用户主动切走时判定跳过：必须在 5 秒内、且不是加载失败。
   * 旧实现只看进度比例，导致「网络卡住后自动停」被误记为跳过。
   */
  private maybeReportActive(ratio: number) {
    if (this.loadFailed) return
    const ms = (this.audio.currentTime || 0) * 1000
    if (ms > 0 && ms < SKIP_MS) this.commitFeedback('skip', ratio, false)
    else if (ratio >= COMPLETE_RATIO) this.commitFeedback('complete', ratio, false)
  }

  /** 初始化音频分析链路，失败时静默降级为纯播放 */
  private ensureGraph() {
    if (this.ctx) return
    try {
      const Ctx = window.AudioContext || (window as any).webkitAudioContext
      const ctx: AudioContext = new Ctx()
      const src = ctx.createMediaElementSource(this.audio)
      const gain = ctx.createGain()
      const analyser = ctx.createAnalyser()
      analyser.fftSize = 1024
      analyser.smoothingTimeConstant = 0.78
      src.connect(gain)
      gain.connect(analyser)
      analyser.connect(ctx.destination)
      gain.gain.value = 1
      this.ctx = ctx
      this.sourceNode = src
      this.gain = gain
      this.analyser = analyser
      this.freq = new Uint8Array(analyser.frequencyBinCount)
      this.patch({ analyzed: true })
    } catch {
      this.patch({ analyzed: false })
    }
  }

  /** 频谱数据，供可视化读取；未初始化时返回 null */
  getSpectrum(): Uint8Array<ArrayBuffer> | null {
    if (!this.analyser || !this.freq) return null
    this.analyser.getByteFrequencyData(this.freq)
    return this.freq
  }

  getLevel(): number {
    if (!this.analyser || !this.freq) return 0
    this.analyser.getByteFrequencyData(this.freq)
    let sum = 0
    const n = Math.min(this.freq.length, 96)
    for (let i = 0; i < n; i++) sum += this.freq[i]
    return sum / (n * 255)
  }

  /** 播放指定曲目；queue 为上下文列表，用于上一首/下一首 */
  async play(track: Track, queue?: Track[], opts: { auto?: boolean } = {}) {
    const prev = this.state.current

    // 上一首未播到阈值即切换 → 视为跳过（仅限用户主动切歌，且不在 5 秒后）
    if (prev && prev.id !== track.id && this.state.playing && !opts.auto) {
      this.maybeReportActive(this.state.progress)
    }

    let nextQueue = queue && queue.length ? queue : this.state.queue
    let index = nextQueue.findIndex((t) => t.id === track.id)
    if (index < 0) {
      nextQueue = [track, ...nextQueue.filter((t) => t.id !== track.id)]
      index = 0
    }

    /**
     * 同一首已经在播放器里：只更新队列位置并继续播放，不重设 src。
     * 重设 src 会把进度打回 0，让「点一下卡片/按钮」变成歌曲重新加载。
     * 只有真正播完（或加载失败）时才回到开头。
     */
    if (prev && prev.id === track.id && !this.loadFailed && this.audio.readyState > 0) {
      this.patch({ queue: nextQueue, index })
      const d = this.audio.duration
      if (this.audio.ended || (Number.isFinite(d) && d > 0 && this.audio.currentTime >= d - 0.3)) {
        this.audio.currentTime = 0
        this.patch({ progress: 0 })
      }
      if (!this.audio.paused) return
      try {
        await this.audio.play()
      } catch {
        this.patch({ playing: false, error: '点击播放继续' })
      }
      return
    }

    this.reported.clear()
    this.patch({ current: track, queue: nextQueue, index, progress: 0, duration: 0, error: null })

    this.audio.src = track.p
    this.ensureGraph()

    if (this.ctx?.state === 'suspended') {
      try {
        await this.ctx.resume()
      } catch {
        /* 忽略 */
      }
    }

    try {
      await this.audio.play()
    } catch (err: any) {
      // 自动播放被拦截时保持暂停态，等用户再次点击
      if (err?.name !== 'AbortError') {
        this.patch({ playing: false, error: '点击播放继续' })
      }
    }
  }

  async toggle() {
    if (!this.state.current) return
    if (this.audio.paused) {
      if (this.ctx?.state === 'suspended') await this.ctx.resume()
      try {
        await this.audio.play()
      } catch {
        this.patch({ error: '播放失败' })
      }
    } else {
      this.audio.pause()
    }
  }

  next(auto = false) {
    const { queue, index, shuffle, repeat, current } = this.state
    if (!queue.length) return
    // 自动切歌不算跳过；只有用户主动点「下一首」才计入
    if (!auto && !this.loadFailed) {
      this.maybeReportActive(this.state.progress)
    }

    // 顺序播放到队列末尾：按循环 / 自动续播设置处理
    if (auto && repeat === 'off' && !shuffle && index >= queue.length - 1) {
      if (this.onAutoplay && current) {
        this.onAutoplay(current)
      } else {
        this.patch({ playing: false, progress: 1 })
      }
      return
    }

    let nextIndex: number
    if (shuffle && queue.length > 1) {
      if (!this.shuffleOrder.length || this.shuffleOrder.length !== queue.length) {
        this.shuffleOrder = this.buildShuffle(queue.length, index)
      }
      const pos = this.shuffleOrder.indexOf(index)
      nextIndex = this.shuffleOrder[(pos + 1) % this.shuffleOrder.length]
    } else {
      nextIndex = (index + 1) % queue.length
    }
    const t = queue[nextIndex]
    if (t) this.play(t, queue)
  }

  prev() {
    const { queue, index } = this.state
    if (!queue.length) return
    // 播放超过 4 秒时先回到本曲开头
    if (this.audio.currentTime > 4) {
      this.audio.currentTime = 0
      return
    }
    const prevIndex = (index - 1 + queue.length) % queue.length
    const t = queue[prevIndex]
    if (t) this.play(t, queue)
  }

  seek(ratio: number) {
    const d = this.audio.duration
    if (!Number.isFinite(d) || d <= 0) return
    this.audio.currentTime = Math.max(0, Math.min(d - 0.05, ratio * d))
    this.patch({ progress: ratio })
  }

  /** 相对快进 / 快退（秒），供键盘左右键使用 */
  seekBy(deltaSec: number) {
    const d = this.audio.duration
    if (!Number.isFinite(d) || d <= 0 || !this.state.current) return
    const next = Math.max(0, Math.min(d - 0.05, this.audio.currentTime + deltaSec))
    this.audio.currentTime = next
    this.patch({ progress: next / d })
  }

  /** 相对调整音量，供键盘上下键使用 */
  setVolumeBy(delta: number) {
    this.setVolume(this.state.volume + delta)
  }

  setVolume(v: number) {
    const vol = Math.max(0, Math.min(1, v))
    this.audio.volume = vol
    this.audio.muted = false
    this.patch({ volume: vol, muted: false })
  }

  toggleMute() {
    const muted = !this.state.muted
    this.audio.muted = muted
    this.patch({ muted })
  }

  toggleShuffle() {
    this.patch({ shuffle: !this.state.shuffle })
    this.shuffleOrder = []
  }

  toggleRepeat() {
    const order: RepeatMode[] = ['off', 'all', 'one']
    const next = order[(order.indexOf(this.state.repeat) + 1) % order.length]
    this.patch({ repeat: next })
  }

  // ── 队列管理 ──────────────────────────────────────────

  /** 添加到队列末尾 */
  enqueue(track: Track) {
    const { current, queue } = this.state
    if (!current) {
      void this.play(track, [track])
      return
    }
    if (queue.some((t) => t.id === track.id)) return
    this.patch({ queue: [...queue, track] })
  }

  /** 下一首播放 */
  playNext(track: Track) {
    const { current, queue, index } = this.state
    if (!current) {
      void this.play(track, [track])
      return
    }
    const rest = queue.filter((t) => t.id !== track.id)
    const at = rest.findIndex((t) => t.id === current.id) + 1
    rest.splice(at, 0, track)
    this.patch({ queue: rest, index: rest.findIndex((t) => t.id === current.id) })
  }

  removeAt(i: number) {
    const { queue, index } = this.state
    if (i < 0 || i >= queue.length) return
    const next = [...queue]
    next.splice(i, 1)
    if (i === index) {
      if (next.length) {
        void this.play(next[Math.min(i, next.length - 1)], next)
      } else {
        this.audio.pause()
        this.patch({ current: null, queue: [], index: -1, playing: false, progress: 0 })
      }
      return
    }
    this.patch({ queue: next, index: i < index ? index - 1 : index })
  }

  reorder(from: number, to: number) {
    const { queue, current } = this.state
    if (from === to || from < 0 || to < 0 || from >= queue.length || to >= queue.length) return
    const next = [...queue]
    const [item] = next.splice(from, 1)
    next.splice(to, 0, item)
    this.patch({ queue: next, index: current ? next.findIndex((t) => t.id === current.id) : -1 })
    this.shuffleOrder = []
  }

  /** 清空队列（保留正在播放） */
  clearQueue() {
    const { current } = this.state
    this.patch({ queue: current ? [current] : [], index: current ? 0 : -1 })
    this.shuffleOrder = []
  }

  jumpTo(i: number) {
    const { queue } = this.state
    const t = queue[i]
    if (t) void this.play(t, queue)
  }

  private buildShuffle(n: number, keepFirst: number): number[] {
    const arr = Array.from({ length: n }, (_, i) => i).filter((i) => i !== keepFirst)
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[arr[i], arr[j]] = [arr[j], arr[i]]
    }
    return [keepFirst, ...arr]
  }
}

export const player = new PlayerController()
