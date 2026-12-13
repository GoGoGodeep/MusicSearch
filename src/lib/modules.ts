/**
 * 首页数据模块
 * ---------------------------------------------------------------
 * 只保留两个由真实数据驱动的模块：「和你收藏的相似」与「经典」。
 * 新面孔 / 小众 / 跨流派 / 最近常听已整段移除，首页不再用多条平行货架
 * 稀释「为你推荐」这一条主推流；歌单形态的延伸交给「相似音乐 / 编辑精选」。
 *
 * 每个模块先判断证据是否充足（种子数、候选数），不足直接隐藏；
 * 跨模块去重：已出现的曲目进入 exclude，后续模块不再重复推荐。
 */
import type { Track, TasteVector, ScoredTrack } from './types'
import type { Catalog } from './catalog'
import type { ScoreContext } from './engine'
import { recommend } from './engine'
import { similarToSeed } from './reco'
import { assignReasons } from './reason'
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
  taste: TasteVector,
  ctx: ScoreContext,
  /** 已在其他区块出现过的曲目，避免跨模块重复 */
  exclude: Set<number> = new Set(),
  /** 已用过的文案，避免多个模块出现同一句理由 */
  usedReasons: Set<string> = new Set()
): HomeModule[] {
  const out: HomeModule[] = []
  const seedSalt = 17

  /** 把一批打分结果落成一个模块；证据不足时返回 false，不占版面 */
  const emit = (id: string, title: string, desc: (n: number) => string, items: ScoredTrack[], maxPerArtist = 2) => {
    const tracks = dedupeByArtist(
      items.map((i) => i.track),
      maxPerArtist,
      8,
      exclude
    )
    if (tracks.length < MIN_TRACKS) return false
    const reasonById = new Map(items.map((i) => [i.track.id, i.reason]))
    out.push({
      id,
      title,
      desc: desc(tracks.length),
      items: tracks.map((t) => ({ track: t, reason: reasonById.get(t.id) || '' })),
    })
    for (const t of tracks) exclude.add(t.id)
    return true
  }

  // 1. 相似收藏：需要至少 3 首带快照的收藏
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

  // 2. 经典：年代切片 + 主流度下限，避免全是冷门
  const classicPool = cat.tracks.filter((t) => t.y > 0 && t.y <= 2005 && t.pop >= 0.5)
  if (classicPool.length >= 30) {
    const items = recommend(classicPool, taste, { limit: 20, ctx: { ...ctx, seed: seedSalt + 3 }, sharpness: 0.66 })
    assignReasons(items, taste, ctx, usedReasons)
    emit('classics', '经典', () => `2005 年以前、主流度 50 以上的曲目，共 ${classicPool.length} 首`, items)
  }

  return out
}
