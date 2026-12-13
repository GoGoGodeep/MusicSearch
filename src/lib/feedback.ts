/**
 * 反馈动作
 * ---------------------------------------------------------------
 * 推荐菜单 / 播放器里的每个反馈入口都在这里落地：写档案、必要时联动屏蔽名单、
 * 弹出带「撤销」的提示。撤销通过 profileStore 的状态快照精确回滚，
 * 包括收藏、不喜欢、软降权与屏蔽联动。所有动作都不打断正在播放的音频。
 */
import type { Track } from './types'
import { profileStore } from './profile'
import { userStore } from './userstore'
import { toast, toastAction } from './hooks'
import { toSimplified } from './simplify'
import { genreLabel } from './genres'

/** 收藏 / 取消收藏，带撤销 */
export function likeWithUndo(track: Track, src = 'menu'): boolean {
  const wasLiked = profileStore.getSnapshot().liked.includes(track.id)
  const on = profileStore.toggleLike(track)
  toastAction(on ? '已收藏，同类作品会更多' : '已取消收藏', () => profileStore.undoLast())
  void wasLiked
  void src
  return on
}

/** 明确不喜欢：过滤该曲目，并降低同类推荐 */
export function dislikeWithUndo(track: Track, src = 'menu') {
  profileStore.feedback(track, 'dislike', 1, { src })
  toastAction('已标记不喜欢，将不再推荐这首', () => profileStore.undoLast())
}

/** 减少此类推荐：只做软降权，不进入屏蔽名单 */
export function reduceSimilarWithUndo(track: Track, src = 'menu') {
  profileStore.reduceSimilar(track)
  toastAction(`已减少「${genreLabel(track.cg || track.g)}」这类推荐`, () => profileStore.undoLast())
}

/** 屏蔽歌手：强制过滤其全部作品；再次点击可恢复 */
export function blockArtistWithUndo(track: Track, src = 'menu'): boolean {
  const blocked = userStore.getSnapshot().blockedArtists.includes(track.ar)
  if (blocked) {
    userStore.unblockArtist(track.ar)
    toast(`已恢复推荐 ${toSimplified(track.ar)}`)
    return false
  }
  userStore.blockArtist(track.ar)
  profileStore.feedback(track, 'block', 1, { src })
  toastAction(`已屏蔽 ${toSimplified(track.ar)}，后续推荐不再包含其作品`, () => {
    userStore.unblockArtist(track.ar)
    profileStore.undoLast()
  })
  return true
}

/** 加入歌单：+4，作为显式正向行为进入画像 */
export function markPlaylistAdd(track: Track) {
  profileStore.feedback(track, 'playlist', 1, { src: 'playlist' })
}
