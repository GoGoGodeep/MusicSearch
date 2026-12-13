/**
 * 首页数据模块
 * ---------------------------------------------------------------
 * 只保留一个由真实数据驱动的模块：「和你收藏的相似」。
 * 「经典」与新面孔 / 小众 / 跨流派 / 最近常听已整段移除，首页不再用多条平行货架
 * 稀释「为你推荐」这一条主推流；歌单形态的延伸交给「相似音乐 / 编辑精选」。
 *
 * 模块先判断证据是否充足（种子数、候选数），不足直接隐藏；
 * 已出现的曲目由 exclude 传入，避免与推荐流重复。
 */
import type { Track } from './types'
import type { Catalog } from './catalog'
import type { ScoreContext } from './engine'
import { similarToSeed } from './reco'
import { artistKey } from './normalize'
import type { StoredProfile } from './profile'

export interface HomeModuleItem {
  track: Track
  reason: string
}

export interface HomeModule {
  id: string
  title: string
  desc: string
  items: HomeModuleItem[]
}

const MIN_TRACKS = 4

function dedupeByArtist(
  tracks: Track[],
  maxPerArtist = 2,
  limit = 8,
  exclude?: Set<number>
): Track[] {
  const count = new Map<string, number>()
  const out: Track[] = []
  for (const t of tracks) {
    if (exclude?.has(t.id)) continue
    const ak = artistKey(t.ar)
    const n = count.get(ak) || 0
    if (n >= maxPerArtist) continue
    count.set(ak, n + 1)
    out.push(t)
    if (out.length >= limit) break
  }
  return out
}

export function homeModules(
  cat: Catalog,
  profile: StoredProfile,
  ctx: ScoreContext,
  /** 已在其他区块出现过的曲目，避免跨模块重复 */
  exclude: Set<number> = new Set()
): HomeModule[] {
  const out: HomeModule[] = []

  // 相似收藏：需要至少 3 首带快照的收藏
  const likedSeeds = (profile.likedTracks || []).slice(0, 4)
  if (likedSeeds.length >= 3) {
    const likedIds = new Set(profile.liked)
    const merged: Track[] = []
    const seen = new Set<number>()
    for (const seed of likedSeeds) {
      for (const item of similarToSeed(seed, cat.tracks, 6, ctx)) {
        if (likedIds.has(item.track.id) || seen.has(item.track.id) || exclude.has(item.track.id)) continue
        seen.add(item.track.id)
        merged.push(item.track)
      }
      if (merged.length >= 16) break
    }
    const tracks = dedupeByArtist(merged, 2, 8, exclude)
    if (tracks.length >= MIN_TRACKS) {
      out.push({
        id: 'similar-liked',
        title: '和你收藏的相似',
        desc: `以收藏的 ${likedSeeds.length} 首为种子，按四轴听感与流派展开`,
        items: tracks.map((t) => ({
          track: t,
          reason: `与你收藏的《${likedSeeds[0].t}》同属一条听感脉络`,
        })),
      })
      for (const t of tracks) exclude.add(t.id)
    }
  }

  return out
}
