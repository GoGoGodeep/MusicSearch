/**
 * 隐私模式
 * ---------------------------------------------------------------
 * 语义：本次会话内的「被动行为」一律不记录，包括播放开始 / 完成 /
 * 跳过 / 自动续播反馈、搜索历史、推荐历史与画像快照。
 *
 * 显式操作（收藏、加入歌单、标记不喜欢、屏蔽歌手）属于用户主动意图，
 * 但在隐私模式下必须先明确提示「这会保存」，得到确认才写入。
 *
 * 退出时不补写历史：所有写入入口都在写入前判断，页面卸载只清理临时会话，
 * 不做任何补偿性持久化。
 */
import { userStore } from './userstore'
import { uiStore } from './ui'
import { sessionStore } from './session'

export function isPrivate(): boolean {
  return userStore.getSnapshot().settings.privateSession
}

/** 被动行为：隐私模式下不记录 */
const PASSIVE = new Set(['open', 'complete', 'skip', 'replay', 'search', 'similar'])

export function shouldRecord(kind: string): boolean {
  if (!isPrivate()) return true
  return !PASSIVE.has(kind)
}

/** 本次隐私会话中已经确认过保存的次数，避免反复弹窗 */
const consented = new Set<string>()

export function hasConsented(kind: string): boolean {
  return consented.has(kind)
}

/**
 * 隐私模式下的保存确认。只有用户点确认才执行 action；
 * 同一类操作在一次会话内只提示一次。
 */
export function confirmSave(kind: 'like' | 'playlist' | 'dislike', what: string, action: () => void) {
  if (!isPrivate() || consented.has(kind)) {
    consented.add(kind)
    action()
    return
  }
  uiStore.openModal({
    type: 'confirm',
    title: '隐私模式下仍要保存？',
    desc: `${what}属于长期数据，会写入本机收藏/歌单；播放记录、搜索历史与推荐快照仍然不会记录。本次会话内不再重复询问。`,
    action: () => {
      consented.add(kind)
      action()
    },
  })
}

/** 退出时丢弃临时会话：场景 / 心情等 sessionStorage，不补写任何历史 */
export function dropTransientSession() {
  try {
    sessionStorage.removeItem('echo.session.v1')
  } catch {
    /* 忽略 */
  }
}

let installed = false
/** 只在隐私模式下清理临时状态；关闭隐私模式不会触发任何回填 */
export function installPrivacyLifecycle() {
  if (installed || typeof window === 'undefined') return
  installed = true
  const onHide = () => {
    if (isPrivate()) dropTransientSession()
  }
  window.addEventListener('pagehide', onHide)
  window.addEventListener('beforeunload', onHide)
}

/** 设置页说明用：隐私模式具体影响哪些数据 */
export const PRIVACY_EFFECTS = [
  '不记录播放开始 / 完成 / 跳过与自动续播',
  '不写搜索历史与推荐历史',
  '不生成画像快照（已有快照保留，不新增）',
  '退出时丢弃本次会话的场景与心情',
  '自然语言搜索默认使用本地解析，不发送到模型',
]

export const EXPLICIT_EFFECTS = [
  '收藏 / 取消收藏会保存并计入偏好',
  '加入歌单、标记不喜欢、屏蔽歌手会保存',
  '这些操作在隐私模式下会先询问一次',
]

/** 测试与设置页使用：当前会话临时状态摘要 */
export function transientSummary() {
  const s = sessionStore.getSnapshot()
  return { scene: s.scene, mood: s.mood, reroll: s.reroll, explore: s.explore }
}

/** 统计「隐私模式下本应记录但被拦下」的条数，仅用于界面说明 */
let blocked = 0
export function noteBlocked() {
  blocked++
}
export function blockedCount() {
  return blocked
}
export function resetBlockedCount() {
  blocked = 0
}

/** 隐私模式下清空本次会话中不落盘的行为（用于手动「丢弃本次会话」） */
export function discardSessionNow() {
  dropTransientSession()
  sessionStore.reset()
}
