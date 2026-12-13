/**
 * 推荐文案
 * ---------------------------------------------------------------
 * 文案不是装饰，而是「本次排序为什么把这首歌排在这里」的可核对说明。
 * 三条硬规则：
 *
 *   1. 只用可验证信息。首次勾选 → 「因为你选择了爵士」；
 *      有真实收藏 → 「与你收藏的《阴天快乐》相似」；
 *      播放过 3 次以上才可以说「常听」；没有证据就隐藏理由。
 *   2. 描述听感时必须区分「原声度」与「器乐」。原声度高只说明编制偏原声，
 *      若曲目带 vocal 标签（如 Frank Sinatra 的爵士人声），
 *      只能说「原声编制 / 人声为主」，不得标成「原声器乐」。
 *   3. 短句不超过 20 个汉字，同一屏内不重复；展开后给出特征权重、
 *      召回来源与元数据依据，不只给一句结论。
 */
import type { FeatureKey, ScoredTrack, TasteVector, Track } from './types'
import type { ScoreContext } from './engine'
import { FEATURE_WEIGHTS } from './engine'
import { FEATURE_LABEL } from './behaviour'
import { genreLabel } from './genres'
import { artistKey } from './normalize'
import { toSimplified } from './simplify'

export interface ReasonBasis {
  label: string
  detail: string
}

export interface ReasonResult {
  /** 短句；空字符串表示无可靠信号，界面应隐藏 */
  text: string
  /** 展开后的完整说明 */
  detail: string
  basis: ReasonBasis[]
  /** 主要证据类型，测试与埋点使用 */
  evidence: string
}

const MAX_CHARS = 20

/** 按字符数截断，中文按 1 计 */
export function clip(text: string, max = MAX_CHARS): string {
  const chars = [...text]
  if (chars.length <= max) return text
  return chars.slice(0, Math.max(1, max - 1)).join('') + '…'
}

const shortTitle = (t: string, n = 6) => clip(toSimplified(t), n).replace(/…$/, '')

function share(item: ScoredTrack, key: FeatureKey): number {
  const w = item.weights?.[key] ?? 0
  const v = item.parts[key] ?? 0
  return w * v
}

function maxShare(item: ScoredTrack): number {
  let m = 0
  for (const k of Object.keys(item.parts) as FeatureKey[]) m = Math.max(m, share(item, k))
  return m || 1
}

/** 该特征在本次排序中的相对贡献 0..1 */
function rel(item: ScoredTrack, key: FeatureKey): number {
  return share(item, key) / maxShare(item)
}

interface Candidate {
  evidence: string
  text: string
  detail: string
  feature: FeatureKey
  base: number
  basis?: ReasonBasis[]
}

/**
 * 是否器乐：只有标签明确指向器乐、且没有 vocal 标签时才成立。
 * 这条规则是 Send In the Clowns 误标的修复点：它有 jazz + vocal 标签，
 * 原声度 0.89 来自爵士编制与年代修正，不是「器乐」。
 */
export function isInstrumental(track: Track): boolean {
  const tags = new Set(track.tags || [])
  if (tags.has('vocal') || tags.has('spoken')) return false
  const instrumentalTags = ['classical', 'orchestral', 'piano', 'ambient', 'soundtrack', 'lofi', 'downtempo']
  return instrumentalTags.some((t) => tags.has(t))
}

/** 只使用可核对的听感描述，并区分「原声编制」与「器乐」 */
export function traitsOf(track: Track): string[] {
  // 四轴全缺（0 或非数值）时不描述听感：没有数据就不编造事实
  const axes = [track.e, track.v, track.a, track.d]
  if (!axes.every((x) => Number.isFinite(x)) || !axes.some((x) => x > 0.001)) return []
  const out: string[] = []
  const tags = new Set(track.tags || [])
  if (track.e < 0.3) out.push('节奏舒缓')
  else if (track.e > 0.82) out.push('推进感强')
  if (track.v < 0.26) out.push('色调偏暗')
  else if (track.v > 0.82) out.push('旋律明亮')
  if (track.a > 0.84) out.push(isInstrumental(track) ? '原声器乐' : '原声编制')
  else if (track.a < 0.18) {
    if (tags.has('electronic') || tags.has('synth') || tags.has('trap') || tags.has('house') || tags.has('techno')) {
      out.push('电子编制')
    }
  }
  if (track.d > 0.86) out.push('律动扎实')
  if (tags.has('vocal') && !isInstrumental(track)) out.push('人声为主')
  return out
}

/** 元数据依据：短句之外的可核对项 */
function metaBasis(track: Track): ReasonBasis {
  const axes = `能量 ${Math.round(track.e * 100)} · 明亮 ${Math.round(track.v * 100)} · 原声 ${Math.round(track.a * 100)} · 律动 ${Math.round(track.d * 100)}`
  const tags = track.tags?.length ? `标签 ${track.tags.slice(0, 3).join('、')}` : '无标签'
  return { label: '曲目', detail: `${axes}；${tags}` }
}

export interface ReasonInput {
  item: ScoredTrack
  taste: TasteVector
  ctx: ScoreContext
  /** 同屏已使用的短句，避免整屏同一句 */
  used?: Set<string>
}

/** 生成一条文案（不写入 item，由 assignReasons 统一落盘） */
export function buildReason({ item, taste, ctx, used }: ReasonInput): ReasonResult {
  const track = item.track
  const g = track.cg || track.g
  const label = genreLabel(g)
  const sig = ctx.signals
  const ak = artistKey(track.ar)
  const playedGenre = sig?.playedGenres[g] || 0
  const playedArtist = sig?.playedArtists[ak] || 0
  const seedGenre = Boolean(sig?.seeded && sig.seedGenres.has(g))
  const likedSame = ctx.likedTracks?.find((t) => t.id !== track.id && artistKey(t.ar) === ak)
  const recentNear = (ctx.recent || [])
    .filter((r) => r.id !== track.id)
    .map((r) => ({ r, sim: trackSimilaritySafe(r, track) }))
    .sort((a, b) => b.sim - a.sim)[0]

  const candidates: Candidate[] = []

  // 1. 收藏过的同艺人：最强的可验证证据
  if (likedSame) {
    candidates.push({
      evidence: 'liked-artist',
      text: `与你收藏的《${shortTitle(likedSame.t)}》相似`,
      detail: `你收藏过 ${toSimplified(likedSame.ar)} 的《${toSimplified(likedSame.t)}》，这首同属该艺人`,
      feature: 'longTerm',
      base: 1,
      basis: [{ label: '收藏', detail: `${toSimplified(likedSame.ar)} · ${toSimplified(likedSame.t)}` }],
    })
  }

  // 2. 首次勾选：只说明「你选择了」，不说「常听」
  if (seedGenre && playedGenre < 3) {
    candidates.push({
      evidence: 'seed-genre',
      text: `因为你选择了${label}`,
      detail: `首次偏好里勾选了${label}；目前尚无足够播放记录，因此只按这条显式偏好推荐`,
      feature: 'longTerm',
      base: 0.92,
      basis: [{ label: '显式偏好', detail: `${label}（首次勾选）` }],
    })
  }

  // 3. 真实播放达到 3 次才可以说「常听」
  if (playedGenre >= 3) {
    candidates.push({
      evidence: 'frequent-genre',
      text: `你常听的${label}`,
      detail: `${label} 下已有 ${playedGenre} 次完整或重播行为，属于你的稳定偏好`,
      feature: 'longTerm',
      base: 0.86,
      basis: [{ label: '播放', detail: `${label} 累计 ${playedGenre} 次` }],
    })
  }

  if (playedArtist >= 2) {
    candidates.push({
      evidence: 'frequent-artist',
      text: `多次播放 ${clip(toSimplified(track.ar), 10)}`,
      detail: `你播放过 ${toSimplified(track.ar)} 的作品 ${playedArtist} 次`,
      feature: 'longTerm',
      base: 0.8,
      basis: [{ label: '播放', detail: `${toSimplified(track.ar)} ${playedArtist} 次` }],
    })
  }

  // 4. 与最近在听的作品接近
  if (recentNear && recentNear.sim > 0.78) {
    candidates.push({
      evidence: 'recent-similar',
      text: `接近最近听的《${shortTitle(recentNear.r.t)}》`,
      detail: `与最近播放的《${toSimplified(recentNear.r.t)}》四轴听感相似度 ${Math.round(recentNear.sim * 100)}%`,
      feature: 'recent',
      base: 0.84,
      basis: [{ label: '近期', detail: `相似度 ${Math.round(recentNear.sim * 100)}%` }],
    })
  }

  // 5. 场景
  if (ctx.sceneTarget && ctx.sceneLabel && (item.parts.scene || 0) > 0) {
    candidates.push({
      evidence: 'scene',
      text: `${ctx.sceneLabel}场景下听感贴合`,
      detail: `当前场景「${ctx.sceneLabel}」有独立的目标听感，这首与目标的距离在候选里靠前`,
      feature: 'scene',
      base: 0.78,
      basis: [{ label: '场景', detail: ctx.sceneLabel }],
    })
  }

  // 6. 探索
  const known = ctx.knownArtists?.has(track.ar) ?? false
  if (!known || (taste.genres[g] || 0) < 0.15) {
    candidates.push({
      evidence: 'exploration',
      text: !known ? '探索新歌手' : `没听过的${label}`,
      detail: !known
        ? `曲库里你还没有播放过 ${toSimplified(track.ar)} 的作品`
        : `${label} 在你的画像里权重 ${Math.round((taste.genres[g] || 0) * 100)}，属于尚未展开的方向`,
      feature: 'exploration',
      base: 0.6,
      basis: [
        {
          label: '探索',
          detail: !known ? '陌生艺人' : `${label} 权重 ${Math.round((taste.genres[g] || 0) * 100)}`,
        },
      ],
    })
  }

  // 7. 新鲜度
  const nowYear = new Date().getFullYear()
  if (track.y >= nowYear - 1) {
    candidates.push({
      evidence: 'freshness',
      text: `${track.y} 年的新发行`,
      detail: `发行于 ${track.y} 年，属于曲库里较新的录音`,
      feature: 'freshness',
      base: 0.55,
      basis: [{ label: '发行', detail: `${track.y} 年` }],
    })
  }

  // 8. 听感描述（兜底，全部来自曲目元数据）
  const traits = traitsOf(track)
  if (traits.length) {
    candidates.push({
      evidence: 'acoustic',
      text: traits.slice(0, 2).join('、'),
      detail: `曲目四轴：${metaBasis(track).detail}`,
      feature: 'acoustic',
      base: 0.42,
      basis: [metaBasis(track)],
    })
  }

  // 排序：证据强度 × 该特征在本次排序中的相对贡献
  const ranked = candidates
    .map((c) => ({ ...c, score: c.base * (0.35 + 0.65 * rel(item, c.feature)) }))
    .sort((a, b) => b.score - a.score)

  const unique = used || new Set<string>()
  const chosen = ranked.find((c) => c.text && !unique.has(clip(c.text)))
  if (!chosen) {
    return {
      text: '',
      detail: '本次排序没有足够的可验证信号，因此不展示推荐理由。',
      basis: [metaBasis(track)],
      evidence: 'none',
    }
  }

  const basis: ReasonBasis[] = []
  for (const b of chosen.basis || []) basis.push(b)
  basis.push({
    label: '召回',
    detail: recallLabel(item.recall),
  })
  basis.push({
    label: '特征权重',
    detail: featureLine(item),
  })

  return {
    text: clip(chosen.text),
    detail: chosen.detail,
    basis: basis.slice(0, 4),
    evidence: chosen.evidence,
  }
}

function trackSimilaritySafe(a: Track, b: Track): number {
  // 避免 reason 模块直接依赖引擎的完整相似度实现造成循环引用
  const axes = (t: Track) => [t.e || 0, t.v || 0, t.a || 0, t.d || 0]
  const [ae, av, aa, ad] = axes(a)
  const [be, bv, ba, bd] = axes(b)
  const d = Math.sqrt(0.34 * (ae - be) ** 2 + 0.24 * (av - bv) ** 2 + 0.18 * (aa - ba) ** 2 + 0.24 * (ad - bd) ** 2)
  const mood = Math.exp(-(d * d) / (2 * 0.26 * 0.26))
  let sim = mood * 0.72
  if (a.cg && a.cg === b.cg) sim += 0.14
  if (artistKey(a.ar) === artistKey(b.ar)) sim += 0.22
  const overlap = a.tags.filter((t) => b.tags.includes(t)).length
  if (overlap) sim += Math.min(0.12, overlap * 0.06)
  return Math.min(1, sim)
}

export function recallLabel(source: string | undefined): string {
  switch (source) {
    case 'longTerm':
      return '长期偏好'
    case 'acoustic':
      return '声学近邻'
    case 'scene':
      return '场景候选'
    case 'recent':
      return '近期兴趣'
    case 'fresh':
      return '新鲜歌曲'
    case 'explore':
      return '探索候选'
    case 'fallback':
      return '全量候选'
    default:
      return '综合召回'
  }
}

/** 特征权重行：只列出本次实际参与计算的特征 */
export function featureLine(item: ScoredTrack): string {
  const parts = Object.entries(item.parts) as [FeatureKey, number][]
  if (!parts.length) return '六项特征均缺失，回退为多样化推荐'
  return parts
    .sort((a, b) => (item.weights?.[b[0]] ?? 0) * b[1] - (item.weights?.[a[0]] ?? 0) * a[1])
    .slice(0, 4)
    .map(([k, v]) => `${FEATURE_LABEL[k]} ${v.toFixed(2)}×${(item.weights?.[k] ?? FEATURE_WEIGHTS[k]).toFixed(2)}`)
    .join(' · ')
}

/**
 * 为一组结果统一分配文案：同一屏内短句不重复，重复时自动改用次优证据，
 * 没有其他证据则隐藏理由（返回空字符串），不用占位话术凑数。
 */
export function assignReasons(
  items: ScoredTrack[],
  taste: TasteVector,
  ctx: ScoreContext,
  usedIn: Set<string> = new Set()
): ScoredTrack[] {
  const used = usedIn
  for (const item of items) {
    const r = buildReason({ item, taste, ctx, used })
    item.reason = r.text
    if (r.text) used.add(r.text)
    // 展开信息挂在 notes 之外的独立字段上，避免污染降权说明
    ;(item as ScoredTrack & { reasonDetail?: ReasonResult }).reasonDetail = r
  }
  return items
}

/** 读取展开信息（未生成时即时生成） */
export function reasonDetailOf(item: ScoredTrack, taste: TasteVector, ctx: ScoreContext): ReasonResult {
  const cached = (item as ScoredTrack & { reasonDetail?: ReasonResult }).reasonDetail
  if (cached) return cached
  return buildReason({ item, taste, ctx })
}
