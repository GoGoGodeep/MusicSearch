/** 播放入口的统一封装：记录行为 + 收藏提示 */
import type { Track } from './types'
import { player } from './audio'
import { profileStore } from './profile'
import { userStore } from './userstore'
import { toast } from './hooks'

export function playTrack(track: Track, queue?: Track[]) {
  if (!userStore.getSnapshot().settings.privateSession) {
    profileStore.feedback(track, 'open', 0)
  }
  player.play(track, queue)
}

export function playAll(tracks: Track[], shuffle = false) {
  if (!tracks.length) return
  const list = shuffle ? shuffled(tracks) : tracks
  playTrack(list[0], list)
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
  const on = profileStore.toggleLike(track)
  toast(on ? '已添加到我喜欢的音乐' : '已从我喜欢的音乐移除')
  return on
}
