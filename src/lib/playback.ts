/** 播放入口的统一封装：记录行为 + 收藏提示 */
import type { Track } from './types'
import { player } from './audio'
import { profileStore } from './profile'
import { userStore } from './userstore'
import { toast, toastAction } from './hooks'
import { confirmSave, isPrivate } from './privacy'

/** 行为来源模块：首页 / 搜索 / 相似列表 / 歌单 / 电台 / 队列 等 */
export type PlaySource = 'home' | 'search' | 'similar' | 'playlist' | 'radio' | 'queue' | 'explore' | 'persona' | 'app'

/**
 * 播放并记录行为。
 * 同一首正在播放的曲目再次被点播 → 主动重播（+3）；
 * 从搜索结果点播 → 搜索后播放（+3）；其余记为 open（只计播放次数）。
 * 自动续播由 audio 内部直接调用，不经过这里，因此不会误记。
 */
export function playTrack(track: Track, queue?: Track[], src: PlaySource = 'app') {
  const priv = userStore.getSnapshot().settings.privateSession
  if (!priv) {
    const current = player.getSnapshot().current
    if (current && current.id === track.id) {
      profileStore.feedback(track, 'replay', 0, { src })
    } else if (src === 'similar') {
      profileStore.feedback(track, 'similar', 0, { src })
    } else if (src === 'search') {
      profileStore.feedback(track, 'search', 0, { src })
    } else {
      profileStore.feedback(track, 'open', 0, { src })
    }
  }
  player.play(track, queue)
}

export function playAll(tracks: Track[], shuffle = false, src: PlaySource = 'app') {
  if (!tracks.length) return
  const list = shuffle ? shuffled(tracks) : tracks
  playTrack(list[0], list, src)
}

export function shuffled<T>(arr: T[]): T[] {
  const out = [...arr]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

export function toggleLike(track: Track): boolean {
  const wasLiked = profileStore.getSnapshot().liked.includes(track.id)
  if (isPrivate() && !wasLiked) {
    // 隐私模式下收藏会写入长期数据，必须先说清楚
    confirmSave('like', '收藏', () => profileStore.toggleLike(track))
    return true
  }
  const on = profileStore.toggleLike(track)
  if (on) {
    // 收藏是 +5 的显式正向行为，必须可撤销
    toastAction('已添加到我喜欢的音乐', () => profileStore.undoLast())
  } else {
    // 取消收藏本身已即时回滚，再叠一次撤销会误伤上一条操作
    toast(wasLiked ? '已从我喜欢的音乐移除' : '已添加到我喜欢的音乐')
  }
  return on
}
