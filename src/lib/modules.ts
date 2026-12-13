/**
 * 首页数据模块
 * ---------------------------------------------------------------
 * 「新面孔 / 相似收藏 / 经典 / 小众 / 跨流派 / 最近常听」全部由真实数据驱动：
 * 每个模块先判断证据是否充足（候选数、种子数、播放记录），不足直接隐藏。
 *
 * 跨模块去重：模块按顺序生成，已出现的曲目与歌手会进入 exclude，
 * 后续模块不再重复推荐同一首（也避免同一艺人在多个模块刷屏）。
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
  const known = ctx.knownArtists || new Set<string>()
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

  // 1. 新面孔：未出现在最近播放 / 收藏 / 播放记录里的艺人
  const newArtistPool = cat.tracks.filter(
    (t) =>
      t.p &&
      !known.has(t.ar) &&
      !known.has(artistKey(t.ar)) &&
      !(ctx.playCount[t.id] || 0) &&
      (taste.genres[t.cg] || 0) < 0.5
  )
  if (newArtistPool.length >= 40) {
    const items = recommend(newArtistPool, taste, { limit: 24, ctx: { ...ctx, seed: seedSalt }, sharpness: 0.52 })
    assignReasons(items, taste, ctx, usedReasons)
    emit('new-artists', '新面孔', (n) => `${n} 位你还没播放过的艺人 · 候选 ${newArtistPool.length} 首`, items, 1)
  }

  // 2. 相似收藏：需要至少 3 首带快照的收藏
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

  // 3. 经典：年代切片 + 主流度下限，避免全是冷门
  const classicPool = cat.tracks.filter((t) => t.y > 0 && t.y <= 2005 && t.pop >= 0.5)
  if (classicPool.length >= 30) {
    const items = recommend(classicPool, taste, { limit: 20, ctx: { ...ctx, seed: seedSalt + 3 }, sharpness: 0.66 })
    assignReasons(items, taste, ctx, usedReasons)
    emit('classics', '经典', () => `2005 年以前、主流度 50 以上的曲目，共 ${classicPool.length} 首`, items)
  }

  // 4. 小众：低主流度但标签完整
  const nichePool = cat.tracks.filter((t) => t.pop < 0.42 && t.y >= 2010 && t.tags.length > 0)
  if (nichePool.length >= 60) {
    const items = recommend(nichePool, taste, { limit: 20, ctx: { ...ctx, seed: seedSalt + 5 }, sharpness: 0.6 })
    assignReasons(items, taste, ctx, usedReasons)
    emit('niche', '小众', () => `主流度低于 42、2010 年以后的作品，共 ${nichePool.length} 首`, items)
  }

  // 5. 跨流派：画像里权重很低、但听感仍在宽容度内的流派
  const crossPool = cat.tracks.filter((t) => t.cg && (taste.genres[t.cg] || 0) < 0.12)
  if (crossPool.length >= 100) {
    const items = recommend(crossPool, { ...taste, genres: {} }, {
      limit: 20,
      ctx: { ...ctx, seed: seedSalt + 7 },
      sharpness: 0.48,
    })
    assignReasons(items, taste, ctx, usedReasons)
    const tracks = dedupeByArtist(items.map((i) => i.track), 1, 8, exclude)
    if (tracks.length >= MIN_TRACKS) {
      const reasonById = new Map(items.map((i) => [i.track.id, i.reason]))
      out.push({
        id: 'cross-genre',
        title: '跨流派',
        desc: `${new Set(tracks.map((t) => t.cg)).size} 个你很少涉足的流派，听感仍贴近你的中心`,
        items: tracks.map((t) => ({ track: t, reason: reasonById.get(t.id) || '' })),
      })
      for (const t of tracks) exclude.add(t.id)
    }
  }

  // 6. 最近常听：只按真实播放次数，不掺推荐分，也不算「推荐」
  const playEntries = Object.entries(profile.playCount)
    .map(([id, n]) => ({ id: Number(id), n }))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n)
  const recentPlayed: Track[] = []
  for (const e of playEntries) {
    if (exclude.has(e.id)) continue
    const t = cat.byId.get(e.id)
    if (t) recentPlayed.push(t)
    if (recentPlayed.length >= 8) break
  }
  if (recentPlayed.length >= MIN_TRACKS) {
    out.push({
      id: 'most-played',
      title: '最近常听',
      desc: `按累计播放次数排序 · 共 ${playEntries.length} 首有播放记录`,
      items: recentPlayed.map((t) => ({
        track: t,
        reason: `已播放 ${profile.playCount[t.id]} 次`,
      })),
    })
    for (const t of recentPlayed) exclude.add(t.id)
  }

  return out
}
