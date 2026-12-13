/**
 * 本地口味档案
 * ---------------------------------------------------------------
 * 全部状态存于 localStorage，跨会话累积学习，不做任何服务端上报。
 *
 * 行为记录包含：来源模块、曲目 ID、时间、会话、是否自动播放、
 * 实际收听时长与「仅为试听片段」标记。分值统一取自 lib/behaviour：
 * 去重（同曲同行为 60 秒内一次）、单曲每小时累计上限、时间衰减用于近期兴趣。
 *
 * 撤销：每次写操作前保存一份状态快照（内存，最多 12 步），
 * `undoLast()` 精确回滚，包括收藏、不喜欢、屏蔽联动与软降权。
 */

import type { TasteVector, FeedbackEvent, Track, FeedbackKind } from './types'
import { emptyTaste, applyFeedback, finalizeTaste, prefsOf } from './engine'
import type { RecoPrefs } from './engine'
import type { SeedPrefs } from './seedPreferences'
import { emptySeedPrefs, normalizeSeedPrefs, seedPrefsFromLegacy } from './seedPreferences'
import { effectivePoints, isDuplicate } from './behaviour'
import type { EventRuntime } from './behaviour'
import { artistKey } from './normalize'
import { idbSet, idbGet } from './localdb'
import { userStore } from './userstore'

const KEY = 'echo.profile.v2'
const MAX_EVENTS = 600
const MAX_RECENT = 40
const MAX_UNDO = 12

export interface SoftDown {
  genres: Record<string, number>
  artists: Record<string, number>
  tags: Record<string, number>
  at: number
}

export interface StoredProfile {
  version: 2
  taste: TasteVector
  liked: number[]
  disliked: number[]
  playCount: Record<string, number>
  events: FeedbackEvent[]
  recent: number[]
  /** 收藏曲目的完整快照，保证搜索结果与曲库外曲目也能在收藏页显示 */
  likedTracks: Track[]
  onboarded: boolean
  createdAt: number
  updatedAt: number
  /** 用户冷启动时选择的流派与氛围，用于画像页回显 */
  seeds: { genres: string[]; moods: string[] }
  /** 首次访问选择的具体对象（流派 / 歌手 / 歌曲 / 语言地区 / 场景） */
  seedPrefs: SeedPrefs
  /** 用户手动锁定的推荐参数 */
  prefs: RecoPrefs | null
  /** 「减少此类推荐」：软降权，不进入屏蔽名单，可按时间衰减 */
  softDown: SoftDown
}

export function defaultProfile(): StoredProfile {
  return {
    version: 2,
    taste: emptyTaste(),
    liked: [],
    disliked: [],
    playCount: {},
    events: [],
    recent: [],
    likedTracks: [],
    onboarded: false,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    seeds: { genres: [], moods: [] },
    seedPrefs: emptySeedPrefs(),
    prefs: null,
    softDown: { genres: {}, artists: {}, tags: {}, at: 0 },
  }
}

function isProfile(v: unknown): v is StoredProfile {
  if (!v || typeof v !== 'object') return false
  const o = v as Record<string, unknown>
  return o.version === 2 && typeof o.taste === 'object' && Array.isArray(o.liked)
}

/** 兼容旧事件：补齐 id / preview，读数时不做任何学习 */
function normalizeEvents(raw: unknown): FeedbackEvent[] {
  if (!Array.isArray(raw)) return []
  const out: FeedbackEvent[] = []
  for (const e of raw) {
    if (!e || typeof e !== 'object') continue
    const o = e as Record<string, unknown>
    if (typeof o.trackId !== 'number' || typeof o.at !== 'number' || typeof o.kind !== 'string') continue
    out.push({
      id: typeof o.id === 'string' ? o.id : `${o.at}-${o.trackId}-${o.kind}`,
      kind: o.kind as FeedbackKind,
      trackId: o.trackId,
      ratio: typeof o.ratio === 'number' ? o.ratio : 1,
      at: o.at,
      src: typeof o.src === 'string' ? o.src : undefined,
      sid: typeof o.sid === 'string' ? o.sid : undefined,
      auto: typeof o.auto === 'boolean' ? o.auto : undefined,
      ms: typeof o.ms === 'number' ? o.ms : undefined,
      preview: typeof o.preview === 'boolean' ? o.preview : undefined,
    })
  }
  return out.slice(-MAX_EVENTS)
}

export function loadProfile(): StoredProfile {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return defaultProfile()
    const parsed = JSON.parse(raw)
    if (!isProfile(parsed)) return defaultProfile()
    const base = defaultProfile()
    return {
      ...base,
      ...parsed,
      taste: finalizeTaste({ ...emptyTaste(), ...parsed.taste }),
      events: normalizeEvents(parsed.events),
      seeds: parsed.seeds || { genres: [], moods: [] },
      seedPrefs: parsed.seedPrefs
        ? normalizeSeedPrefs(parsed.seedPrefs)
        : seedPrefsFromLegacy((parsed.seeds || {}).genres || []),
      prefs: parsed.prefs || null,
      softDown: {
        genres: parsed.softDown?.genres || {},
        artists: parsed.softDown?.artists || {},
        tags: parsed.softDown?.tags || {},
        at: parsed.softDown?.at || 0,
      },
    }
  } catch {
    return defaultProfile()
  }
}

export function saveProfile(p: StoredProfile) {
  const payload = { ...p, updatedAt: Date.now() }
  try {
    localStorage.setItem(KEY, JSON.stringify(payload))
  } catch {
    /* 配额不足时由 IndexedDB 镜像兜底 */
  }
  void idbSet(KEY, payload)
}

/** 启动恢复：localStorage 为空时从 IndexedDB 镜像回填口味档案 */
export async function hydrateProfile(): Promise<boolean> {
  try {
    if (localStorage.getItem(KEY)) return false
    const cached = await idbGet<StoredProfile>(KEY)
    if (!isProfile(cached)) return false
    profileStore.importJSON(JSON.stringify(cached))
    return true
  } catch {
    return false
  }
}

/** 订阅式存储：组件通过 useProfile 读取，写入后统一通知 */
type Listener = () => void

/** 会话标识：每次页面加载生成一次，用于区分「本次浏览」与历史行为 */
const SID = Math.random().toString(36).slice(2, 8)

let seq = 0
const eventId = () => `${Date.now().toString(36)}-${(seq++).toString(36)}`

class ProfileStore {
  private state: StoredProfile
  private listeners = new Set<Listener>()
  /** 撤销栈：每次写操作前的完整状态 */
  private undoStack: { state: StoredProfile; label: string }[] = []

  constructor() {
    this.state = loadProfile()
  }

  getSnapshot = (): StoredProfile => this.state

  subscribe = (fn: Listener): (() => void) => {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  private commit(next: StoredProfile, label?: string) {
    if (label) {
      this.undoStack.push({ state: this.state, label })
      if (this.undoStack.length > MAX_UNDO) this.undoStack.shift()
    }
    this.state = next
    saveProfile(next)
    this.listeners.forEach((l) => l())
  }

  /** 最近一次可撤销的操作说明 */
  undoLabel(): string | null {
    return this.undoStack.length ? this.undoStack[this.undoStack.length - 1].label : null
  }

  canUndo(): boolean {
    return this.undoStack.length > 0
  }

  /** 精确回滚到上一次写操作之前 */
  undoLast(): boolean {
    const last = this.undoStack.pop()
    if (!last) return false
    this.state = last.state
    saveProfile(last.state)
    this.listeners.forEach((l) => l())
    return true
  }

  completeOnboarding(genres: string[], moods: string[], taste: TasteVector, seedPrefs?: SeedPrefs) {
    this.commit(
      {
        ...this.state,
        taste,
        seeds: { genres, moods },
        seedPrefs: seedPrefs ? normalizeSeedPrefs(seedPrefs) : seedPrefsFromLegacy(genres),
        onboarded: true,
      },
      '完成首次偏好设置'
    )
  }

  /** 跳过引导：新用户必须能立刻听到第一首歌 */
  skipOnboarding() {
    if (this.state.onboarded) return
    const taste = finalizeTaste({ ...emptyTaste(), spread: 0.36 })
    this.commit({ ...this.state, onboarded: true, taste }, '跳过首次设置')
  }

  /** 重新定制偏好：以新的种子坐标替换流派权重，保留手动锁定的三项参数 */
  applySeedPrefs(seedPrefs: SeedPrefs, taste: TasteVector) {
    const locked = this.state.prefs
    const next = locked ? finalizeTaste({ ...taste, ...locked }) : taste
    this.commit(
      {
        ...this.state,
        taste: next,
        seedPrefs: normalizeSeedPrefs(seedPrefs),
        seeds: { genres: seedPrefs.genres, moods: [] },
      },
      '更新偏好设置'
    )
  }

  /** 清空最近播放（只影响列表，不删除收藏与行为日志） */
  clearRecent() {
    this.commit({ ...this.state, recent: [] }, '清空最近播放')
  }

  /**
   * 记录行为并更新口味。
   * @param extra 来源模块、实际收听毫秒、是否自动播放、是否网络失败
   */
  feedback(
    track: Track,
    kind: FeedbackKind,
    ratio = 1,
    extra: { src?: string; ms?: number; auto?: boolean; networkError?: boolean } = {}
  ): boolean {
    // 隐私模式：被动行为（播放 / 跳过 / 搜索 / 相似）不落盘；
    // 收藏、加入歌单等显式操作由调用方确认后放行（见 lib/privacy.confirmSave）
    if (userStore.getSnapshot().settings.privateSession) {
      const passive = kind === 'open' || kind === 'complete' || kind === 'skip' || kind === 'replay' || kind === 'search' || kind === 'similar'
      if (passive) return false
    }

    const s = this.state

    // 取消收藏：若上一次正是这首的「收藏」，直接回滚，保证评分同步撤销
    if (kind === 'unlike') {
      const last = s.events[s.events.length - 1]
      if (last && last.kind === 'like' && last.trackId === track.id) {
        this.undoLast()
        return true
      }
    }

    const ev: FeedbackEvent = {
      id: eventId(),
      kind,
      trackId: track.id,
      ratio,
      at: Date.now(),
      src: extra.src || 'app',
      sid: SID,
      auto: Boolean(extra.auto),
      ms: typeof extra.ms === 'number' ? Math.max(0, Math.round(extra.ms)) : undefined,
      preview: true,
    }

    // 同曲同行为 60 秒内只记一次（连点收藏 / 反复切歌不叠加）
    if (isDuplicate(s.events, ev, 60_000)) return false

    const runtime: EventRuntime = { ms: ev.ms, auto: ev.auto, networkError: extra.networkError }
    const points = effectivePoints(s.events, ev, runtime)

    const liked = new Set(s.liked)
    const disliked = new Set(s.disliked)
    const playCount = { ...s.playCount }
    const softDown: SoftDown = {
      genres: { ...s.softDown.genres },
      artists: { ...s.softDown.artists },
      tags: { ...s.softDown.tags },
      at: Date.now(),
    }

    if (kind === 'like') {
      liked.add(track.id)
      disliked.delete(track.id)
    } else if (kind === 'dislike') {
      disliked.add(track.id)
      liked.delete(track.id)
    }

    let likedTracks = s.likedTracks || []
    if (kind === 'like') {
      if (!likedTracks.some((t) => t.id === track.id)) likedTracks = [track, ...likedTracks]
    } else if (kind === 'dislike' || kind === 'unlike') {
      likedTracks = likedTracks.filter((t) => t.id !== track.id)
    }

    if (kind === 'open' || kind === 'complete' || kind === 'replay') {
      playCount[track.id] = (playCount[track.id] || 0) + 1
    }

    const nextRecent =
      kind === 'open' || kind === 'complete' || kind === 'replay'
        ? [track.id, ...s.recent.filter((id) => id !== track.id)].slice(0, MAX_RECENT)
        : s.recent

    const events = [...s.events, ev].slice(-MAX_EVENTS)

    // 学习：分值来自统一配置；手动锁定的三项参数在学习后覆盖回去
    let taste = s.taste
    // 屏蔽歌手不移动听感中心、也不降低整个流派：它只是「这个人不要」，
    // 不等于「这类音乐不喜欢」。强制过滤由 userStore 的名单负责。
    if (points && kind !== 'block') {
      const learned = applyFeedback(s.taste, track, kind, s.events.length, points)
      taste = s.prefs ? finalizeTaste({ ...learned, ...s.prefs }) : learned
    }
    if (kind === 'block') {
      const ak = artistKey(track.ar)
      taste = finalizeTaste({ ...taste, artists: { ...taste.artists, [ak]: 0 } })
    }
    if (kind === 'dislike') {
      softDown.genres[track.cg || track.g] = 1
      softDown.artists[artistKey(track.ar)] = 1
    }

    const label =
      kind === 'like'
        ? '收藏'
        : kind === 'dislike'
          ? '标记不喜欢'
          : kind === 'block'
            ? '屏蔽歌手'
            : kind === 'playlist'
              ? '加入歌单'
              : kind === 'replay'
                ? '重播'
                : kind === 'skip'
                  ? '跳过'
                  : kind === 'complete'
                    ? '试听完成'
                    : '记录行为'

    this.commit(
      {
        ...s,
        taste,
        liked: [...liked],
        disliked: [...disliked],
        playCount,
        events,
        recent: nextRecent,
        likedTracks,
        softDown,
      },
      label
    )
    return true
  }

  /** 收藏切换，返回新的收藏状态 */
  toggleLike(track: Track): boolean {
    const isLiked = this.state.liked.includes(track.id)
    this.feedback(track, isLiked ? 'unlike' : 'like', 1, { src: 'like' })
    return !isLiked
  }

  /** 「减少此类推荐」：软降权，可撤销，不进入屏蔽名单 */
  reduceSimilar(track: Track) {
    const g = track.cg || track.g
    const ak = artistKey(track.ar)
    const soft = this.state.softDown
    const next: SoftDown = {
      genres: { ...soft.genres },
      artists: { ...soft.artists },
      tags: { ...soft.tags },
      at: Date.now(),
    }
    if (g) next.genres[g] = Math.min(1, (next.genres[g] || 0) + 0.45)
    next.artists[ak] = Math.min(1, (next.artists[ak] || 0) + 0.7)
    for (const tag of track.tags) next.tags[tag] = Math.min(1, (next.tags[tag] || 0) + 0.15)
    this.commit({ ...this.state, softDown: next }, `减少「${track.t}」这类推荐`)
  }

  clearSoftDown() {
    this.commit({ ...this.state, softDown: { genres: {}, artists: {}, tags: {}, at: 0 } }, '恢复全部推荐')
  }

  /** 用户手动微调口味权重，写入后三项参数锁定不被行为学习冲掉 */
  patchTaste(patch: Partial<RecoPrefs>) {
    const taste = finalizeTaste({ ...this.state.taste, ...patch })
    this.commit({ ...this.state, taste, prefs: prefsOf(taste) }, '应用推荐参数')
  }

  /** 恢复某首「不喜欢」的曲目 */
  restoreDisliked(trackId: number) {
    if (!this.state.disliked.includes(trackId)) return
    this.commit({ ...this.state, disliked: this.state.disliked.filter((x) => x !== trackId) }, '恢复不喜欢的曲目')
  }

  restoreAllDisliked() {
    if (!this.state.disliked.length) return
    this.commit({ ...this.state, disliked: [] }, '恢复全部不喜欢')
  }

  /** 交还给行为学习自动拟合三项参数 */
  clearPrefs() {
    this.commit({ ...this.state, prefs: null }, '恢复自动拟合')
  }

  reset() {
    this.commit(defaultProfile(), '清空口味档案')
  }

  /** 数据整体替换（导入 / 数据恢复时使用），格式不合法则忽略 */
  replaceState(p: StoredProfile): boolean {
    if (!isProfile(p)) return false
    const prefs = p.prefs || null
    const learned = finalizeTaste({ ...emptyTaste(), ...p.taste })
    this.commit(
      {
        ...defaultProfile(),
        ...p,
        events: normalizeEvents(p.events),
        taste: prefs ? finalizeTaste({ ...learned, ...prefs }) : learned,
        seeds: p.seeds || { genres: [], moods: [] },
        seedPrefs: p.seedPrefs ? normalizeSeedPrefs(p.seedPrefs) : seedPrefsFromLegacy((p.seeds || {}).genres || []),
        prefs,
        softDown: p.softDown || { genres: {}, artists: {}, tags: {}, at: 0 },
        updatedAt: Date.now(),
      },
      '恢复数据'
    )
    return true
  }

  exportJSON(): string {
    return JSON.stringify(this.state, null, 2)
  }

  importJSON(text: string) {
    const parsed = JSON.parse(text)
    if (!isProfile(parsed)) throw new Error('档案格式不正确')
    this.commit(
      {
        ...defaultProfile(),
        ...parsed,
        events: normalizeEvents(parsed.events),
        seeds: parsed.seeds || { genres: [], moods: [] },
        seedPrefs: parsed.seedPrefs
          ? normalizeSeedPrefs(parsed.seedPrefs)
          : seedPrefsFromLegacy((parsed.seeds || {}).genres || []),
        softDown: parsed.softDown || { genres: {}, artists: {}, tags: {}, at: 0 },
        updatedAt: Date.now(),
      },
      '导入档案'
    )
  }
}

export const profileStore = new ProfileStore()

/** 当前页面会话标识，行为事件与会话场景共用 */
export function sessionId(): string {
  return SID
}
