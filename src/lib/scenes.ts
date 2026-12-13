/**
 * 场景
 * ---------------------------------------------------------------
 * 场景栏是「用现有曲库标签刷新推荐」的入口，每个场景由三部分组成：
 *   1. 候选池过滤（现有标签 / 流派 / 听感阈值，全部可在数据里核对）
 *   2. 目标听感向量（与个人口味按比例混合，作为「当前场景」特征）
 *   3. 候选不足时的明确提示
 * 场景与心情都只属于当前会话，不写入口味档案。
 */
import type { Track, TasteVector, ScoredTrack } from './types'
import type { Catalog } from './catalog'
import type { ExploreMode, ScoreContext } from './engine'
import { EXPLORE_RATIO, MOOD_PRESETS, finalizeTaste, hashSeed, isExploration, mulberry32, recommend } from './engine'
import { isArtistBlocked } from './normalize'
import { assignReasons } from './reason'
import { batchSeed, withScene } from './reco'
import type { MoodId, SceneId } from './session'

export interface SceneDef {
  id: SceneId
  label: string
  hint: string
  /** 与口味混合的氛围目标；缺省时完全使用个人口味 */
  target?: { e: number; v: number; a: number; d: number }
  blend: number
  spreadAdd: number
  /** 候选池过滤，null 表示全库 */
  filter?: (t: Track) => boolean
}

export const SCENES: SceneDef[] = [
  { id: 'foryou', label: '为你推荐', hint: '完全按听感画像排序', blend: 0, spreadAdd: 0 },
  {
    id: 'focus',
    label: '专注',
    hint: '低干扰、稳定节拍',
    target: { e: 0.32, v: 0.58, a: 0.5, d: 0.44 },
    blend: 0.55,
    spreadAdd: 0.02,
    filter: (t) =>
      t.tags.some((g) => ['lofi', 'ambient', 'downtempo', 'easy', 'piano', 'orchestral', 'classical'].includes(g)) ||
      (t.e <= 0.5 && t.d <= 0.52),
  },
  {
    id: 'night',
    label: '深夜',
    hint: '低明亮度、克制的推进',
    target: { e: 0.36, v: 0.3, a: 0.55, d: 0.45 },
    blend: 0.62,
    spreadAdd: 0.02,
    filter: (t) => t.e <= 0.56 && t.v <= 0.56,
  },
  {
    id: 'commute',
    label: '通勤',
    hint: '有节奏但不过分抢注意力',
    target: { e: 0.62, v: 0.66, a: 0.3, d: 0.78 },
    blend: 0.6,
    spreadAdd: 0.03,
    filter: (t) => t.d >= 0.6 && t.e >= 0.45,
  },
  {
    id: 'workout',
    label: '运动',
    hint: '高能量与强拍',
    target: { e: 0.86, v: 0.7, a: 0.18, d: 0.9 },
    blend: 0.7,
    spreadAdd: 0.03,
    filter: (t) => t.cg === '健身训练' || (t.e >= 0.75 && t.d >= 0.74),
  },
  {
    id: 'relax',
    label: '放松',
    hint: '原声、舒展、不费力',
    target: { e: 0.42, v: 0.72, a: 0.68, d: 0.42 },
    blend: 0.6,
    spreadAdd: 0.02,
    filter: (t) => t.a >= 0.55 && t.e <= 0.56,
  },
  { id: 'shuffle', label: '随机探索', hint: '打乱口味，按曲库随机取样', blend: 0, spreadAdd: 0.06 },
]

export const HOME_SCENES: SceneId[] = ['foryou', 'focus', 'night', 'commute', 'workout', 'relax', 'shuffle']

export function sceneDef(id: SceneId): SceneDef {
  return SCENES.find((s) => s.id === id) || SCENES[0]
}

function blendVec(
  base: { e: number; v: number; a: number; d: number },
  target: { e: number; v: number; a: number; d: number },
  w: number
) {
  const k = Math.max(0, Math.min(1, w))
  return {
    e: base.e * (1 - k) + target.e * k,
    v: base.v * (1 - k) + target.v * k,
    a: base.a * (1 - k) + target.a * k,
    d: base.d * (1 - k) + target.d * k,
  }
}

/** 场景 + 会话心情混合后的临时口味（不落盘） */
export function sceneTaste(taste: TasteVector, sceneId: SceneId, mood: MoodId | null = null): TasteVector {
  const def = sceneDef(sceneId)
  let axes = { e: taste.e, v: taste.v, a: taste.a, d: taste.d }
  if (def.target) axes = blendVec(axes, def.target, def.blend)
  if (mood) {
    const preset = MOOD_PRESETS.find((m) => m.id === mood)
    if (preset) axes = blendVec(axes, preset.vec, 0.45)
  }
  return finalizeTaste({
    ...taste,
    ...axes,
    spread: Math.min(0.48, taste.spread + def.spreadAdd + (mood ? 0.02 : 0)),
  })
}

/** 场景的目标听感：只有场景或心情真的改变听感时才作为特征参与排序 */
export function sceneAxes(sceneId: SceneId, mood: MoodId | null): { e: number; v: number; a: number; d: number } | null {
  const def = sceneDef(sceneId)
  let axes: { e: number; v: number; a: number; d: number } | null = def.target ? { ...def.target } : null
  if (mood) {
    const preset = MOOD_PRESETS.find((m) => m.id === mood)
    if (preset) axes = axes ? blendVec(axes, preset.vec, 0.5) : { ...preset.vec }
  }
  return axes
}

export function scenePool(cat: Catalog, sceneId: SceneId, ctx: ScoreContext): Track[] {
  const def = sceneDef(sceneId)
  const base = def.filter ? cat.tracks.filter(def.filter) : cat.tracks
  return base.filter(
    (t) =>
      t.p &&
      !ctx.disliked.has(t.id) &&
      !isArtistBlocked(t.ar, ctx.blockedArtists)
  )
}

export interface SceneResult {
  scene: SceneDef
  items: ScoredTrack[]
  /** 过滤后的候选总量，用于「候选不足」提示与页面上的真实计数 */
  poolSize: number
  short: boolean
  target: TasteVector
  /** 目标探索占比；随机模式为 null */
  exploreRatio: number | null
  /** 实际探索占比 0..1 */
  exploreShare: number
}

/**
 * 场景推荐：过滤池 → 六路召回 → 特征加权 → 探索配比 → 同艺人限流。
 * 场景只影响本次排序，长期画像不被改写。
 */
export function sceneRecommend(
  cat: Catalog,
  taste: TasteVector,
  ctx: ScoreContext,
  sceneId: SceneId,
  mood: MoodId | null,
  limit = 24,
  salt: string | number = '',
  explore: ExploreMode = 'balanced'
): SceneResult {
  const scene = sceneDef(sceneId)
  const target = sceneTaste(taste, sceneId, mood)
  const pool = scenePool(cat, sceneId, ctx)
  const short = pool.length < limit * 2
  const axes = sceneAxes(sceneId, mood)

  if (!pool.length) {
    return { scene, items: [], poolSize: 0, short: true, target, exploreRatio: null, exploreShare: 0 }
  }

  const scoped: ScoreContext = withScene(
    { ...ctx, seed: hashSeed(`${sceneId}:${salt}:${batchSeed('scene:' + sceneId)}`) },
    axes,
    sceneId === 'foryou' ? '当前心情' : scene.label
  )

  // 随机探索：扩大候选池后打乱，仍执行屏蔽与不喜欢过滤
  if (sceneId === 'shuffle') {
    const rand = mulberry32(hashSeed(`shuffle:${salt}:${batchSeed('shuffle')}`))
    const order = pool
      .map((t) => ({ t, r: rand() }))
      .sort((a, b) => a.r - b.r)
      .map((x) => x.t)
    const items: ScoredTrack[] = []
    const artistCount = new Map<string, number>()
    for (const t of order) {
      const n = artistCount.get(t.ar) || 0
      if (n >= 2) continue
      artistCount.set(t.ar, n + 1)
      items.push({
        track: t,
        score: 0.5,
        parts: { exploration: 1 },
        weights: { exploration: 0.1 },
        recall: 'fallback',
        notes: [],
        reason: '随机探索 · 完全打乱当前口味',
      })
      if (items.length >= limit) break
    }
    return { scene, items, poolSize: pool.length, short, target, exploreRatio: null, exploreShare: 1 }
  }

  const raw = recommend(pool, target, {
    // 探索配额按最终列表长度计算，因此这里直接请求 limit 条，不能再放大后截断
    limit,
    ctx: scoped,
    sharpness: sceneId === 'foryou' ? 0.6 : 0.52,
    explore,
  })

  // 引擎内部已完成同艺人上限 / 不连续同艺人 / 版本收敛，这里只截断。
  // 二次筛选会破坏按目标比例排好的探索配额，因此不再重复过滤。
  const items = raw.slice(0, limit)

  assignReasons(items, target, scoped)
  const exploreShare = items.length
    ? items.filter((i) => isExploration(i.track, target, scoped)).length / items.length
    : 0
  return {
    scene,
    items,
    poolSize: pool.length,
    short,
    target,
    exploreRatio: explore === 'random' ? null : EXPLORE_RATIO[explore],
    exploreShare,
  }
}

/** 场景候选不足时的可执行建议，避免只给一句「没有结果」 */
export function shortSceneHint(result: SceneResult): string {
  const base = `「${result.scene.label}」在当前曲库里只有 ${result.poolSize} 首符合条件`
  if (result.poolSize === 0) return `${base}，换个场景或检查是否屏蔽了过多艺人。`
  return `${base}，不足 ${result.scene.label}场景建议的数量；已展示全部符合条件的作品。`
}
