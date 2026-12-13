/**
 * 音乐人格
 * ---------------------------------------------------------------
 * 八种人格各自拥有独立主色、插画、描述与判定条件。判定只使用两类真实输入：
 *   1. 听感四轴（由流派语义映射而来，曲目自带）
 *   2. 行为推导出的流派 / 探索 / 主流倾向（由本地行为日志累计）
 * 样本不足时标记「初步画像」，不宣称已经稳定。
 *
 * 人格不等于标签叠加：先按四轴距离找最接近的形态，再用流派与探索倾向做
 * 有限加成（最多 ±0.3），避免某一流派出现两次就把人格整体改写。
 */
import type { MusicPersona, TasteVector } from './types'
import { genreLabel } from './genres'

export type PersonaId =
  | 'deep-silence'
  | 'city-nightwalker'
  | 'romantic'
  | 'soul-wanderer'
  | 'distortionist'
  | 'sound-explorer'
  | 'classic-collector'
  | 'rhythm-chaser'

export interface PersonaDef {
  id: PersonaId
  name: string
  title: string
  desc: string
  /** 主色，用于人格卡、海报与画像页强调 */
  color: string
  /** 插画类型，渲染层据此生成 SVG */
  illustration: 'waves' | 'skyline' | 'bloom' | 'soul' | 'distort' | 'prism' | 'hall' | 'pulse'
  /** 四轴目标 */
  target: { e: number; v: number; a: number; d: number }
  /** 流派加成用的键，权重由画像里对应流派的累计值决定 */
  genreBonus: string[]
  /** 探索倾向的加成方向 */
  noveltyBias?: number
  /** 描述里用到的关键特征模板 */
  traits: string[]
}

export const PERSONAS: PersonaDef[] = [
  {
    id: 'deep-silence',
    name: '深海静默',
    title: '低频能量的观察者',
    desc: '你把音乐当成空间的一部分：低刺激、留白多、不抢注意力。安静对你不是没有情绪，而是把情绪压到水面以下。',
    color: '#3B6EA5',
    illustration: 'waves',
    target: { e: 0.26, v: 0.5, a: 0.55, d: 0.28 },
    genreBonus: ['器乐', '古典', '另类独立', '世界音乐'],
    noveltyBias: 0.05,
    traits: ['低能量', '留白', '长音'],
  },
  {
    id: 'city-nightwalker',
    name: '城市夜行者',
    title: '夜色里的推进感',
    desc: '你不排斥强度，但更喜欢带阴影的强度。合成器、低频与克制的旋律，构成你夜间的行进路线。',
    color: '#6C5CE7',
    illustration: 'skyline',
    target: { e: 0.68, v: 0.34, a: 0.26, d: 0.72 },
    genreBonus: ['电子', '节奏布鲁斯', '嘻哈', '另类独立'],
    traits: ['偏暗', '强推进', '电子肌理'],
  },
  {
    id: 'romantic',
    name: '浪漫主义者',
    title: '明亮而具体的情绪',
    desc: '你偏好能被听懂的情绪：明亮的旋律、清晰的编曲、有人声在前面。音乐对你是陪伴，也是表达。',
    color: '#D94E9B',
    illustration: 'bloom',
    target: { e: 0.52, v: 0.78, a: 0.62, d: 0.52 },
    genreBonus: ['流行', '华语流行', '粤语流行', '日本流行', '唱作人', '民谣'],
    traits: ['明亮', '旋律优先', '人声靠前'],
  },
  {
    id: 'soul-wanderer',
    name: '灵魂漫游者',
    title: '有温度的旧质感',
    desc: '你在爵士、灵魂、蓝调与世界音乐之间游走，重视演奏与音色本身。groove 不必快，但必须真。',
    color: '#B07A3A',
    illustration: 'soul',
    target: { e: 0.5, v: 0.62, a: 0.86, d: 0.56 },
    genreBonus: ['爵士', '灵魂放克', '蓝调', '世界音乐', '拉丁'],
    traits: ['原声编制', '中速摆动', '音色优先'],
  },
  {
    id: 'distortionist',
    name: '失真主义者',
    title: '重量与对抗感',
    desc: '你要的是能量与质感上的粗糙：失真吉他、硬朗鼓组、不修饰的人声。温和的悦耳对你不构成信息。',
    color: '#C0392B',
    illustration: 'distort',
    target: { e: 0.9, v: 0.4, a: 0.45, d: 0.6 },
    genreBonus: ['摇滚', '金属', '朋克', '另类独立'],
    noveltyBias: -0.05,
    traits: ['高能量', '低明亮', '粗糙质地'],
  },
  {
    id: 'sound-explorer',
    name: '声音探索者',
    title: '把曲库当地图',
    desc: '你的快乐来自没听过的声音：陌生艺人、没涉足的流派、非常规的编制。重复对你来说才是成本。',
    color: '#2FA8A0',
    illustration: 'prism',
    target: { e: 0.56, v: 0.56, a: 0.45, d: 0.55 },
    genreBonus: [],
    noveltyBias: 0.45,
    traits: ['高求新', '流派分散', '低频重复'],
  },
  {
    id: 'classic-collector',
    name: '古典收藏家',
    title: '结构与编制',
    desc: '你听的是结构与编制：弦乐、钢琴、室内乐或完整乐队。你愿意为一首作品的完整度留出时间。',
    color: '#7A6A4F',
    illustration: 'hall',
    target: { e: 0.32, v: 0.5, a: 0.95, d: 0.22 },
    genreBonus: ['古典', '器乐', '原声带'],
    traits: ['高原声', '弱律动', '结构优先'],
  },
  {
    id: 'rhythm-chaser',
    name: '节奏追逐者',
    title: '跟着点头的人',
    desc: '节拍是你的第一筛选条件。嘻哈、电子、放克、拉丁——只要律动到位，语言与流派都不重要。',
    color: '#E07A1F',
    illustration: 'pulse',
    target: { e: 0.8, v: 0.62, a: 0.18, d: 0.92 },
    genreBonus: ['嘻哈', '电子', '灵魂放克', '拉丁', '非洲音乐', '韩国流行'],
    traits: ['强律动', '合成器', '高能量'],
  },
]

export function personaDef(id: string): PersonaDef {
  return PERSONAS.find((p) => p.id === id) || PERSONAS[0]
}

const clamp01 = (x: number) => Math.max(0, Math.min(1, x))
const AXIS_W = { e: 0.34, v: 0.24, a: 0.18, d: 0.24 }

/** 四轴距离（0 = 完全重合，1 = 完全相反），与引擎的 moodDistance 同权重 */
function axisDistance(a: { e: number; v: number; a: number; d: number }, b: { e: number; v: number; a: number; d: number }) {
  const de = a.e - b.e
  const dv = a.v - b.v
  const da = a.a - b.a
  const dd = a.d - b.d
  return Math.sqrt(AXIS_W.e * de * de + AXIS_W.v * dv * dv + AXIS_W.a * da * da + AXIS_W.d * dd * dd)
}

/** 画像里某组流派的累计权重（0..1，取最大单项而不是总分，避免流派多就占优） */
function genreWeight(taste: TasteVector, genres: string[]): number {
  let max = 0
  let sum = 0
  for (const g of genres) {
    const w = taste.genres[g] || 0
    if (w > max) max = w
    sum += w
  }
  return clamp01(max * 0.75 + Math.min(0.5, sum) * 0.25)
}

export interface PersonaResult extends MusicPersona {
  /** 各人格的匹配分，调试与测试使用 */
  scores: { id: PersonaId; score: number }[]
}

/**
 * 判定人格。
 * @param taste 画像向量
 * @param evidenceCount 参与判断的行为条数（不含首次勾选）
 */
export function describePersona(taste: TasteVector, evidenceCount: number): PersonaResult {
  const ranked = PERSONAS.map((def) => {
    const fit = 1 - clamp01(axisDistance(taste, def.target) * 1.9)
    const genre = genreWeight(taste, def.genreBonus)
    const novelty = def.noveltyBias ? (taste.novelty - 0.5) * def.noveltyBias * 2 : 0
    // 四轴占主导，流派与探索方向只做有限加成
    const score = fit * 0.72 + genre * 0.24 + novelty
    return { def, score }
  })
    .sort((a, b) => b.score - a.score)

  const best = ranked[0].def
  const confidence = Math.min(0.96, clamp01(0.16 + evidenceCount / 45))
  const initial = evidenceCount < 20 || confidence < 0.45

  const texture = taste.a > 0.66 ? '原声编制' : taste.a < 0.3 ? '电子肌理' : '混合编制'
  const rhythm = taste.d > 0.75 ? '强律动' : taste.d < 0.4 ? '自由拍' : '中速律动'
  const bright = taste.v > 0.66 ? '偏明亮' : taste.v < 0.36 ? '偏暗色' : '明暗居中'

  const topGenres = Object.entries(taste.genres)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([name, weight]) => ({ name, weight }))

  const features = [
    `${bright} ${Math.round(taste.v * 100)}`,
    `${texture} ${Math.round(taste.a * 100)}`,
    `${rhythm} ${Math.round(taste.d * 100)}`,
    topGenres[0] ? `主导流派 ${genreLabel(topGenres[0].name)}` : '流派尚未成形',
    `求新 ${Math.round(taste.novelty * 100)}`,
  ].slice(0, 4)

  return {
    id: best.id,
    name: best.name,
    title: best.title,
    desc: best.desc,
    color: best.color,
    features,
    axes: [
      { key: 'e', label: '能量', low: '安静', high: '激烈', value: taste.e },
      { key: 'v', label: '明亮', low: '忧郁', high: '明快', value: taste.v },
      { key: 'a', label: '质地', low: '电子', high: '原声', value: taste.a },
      { key: 'd', label: '律动', low: '自由', high: '强拍', value: taste.d },
    ],
    topGenres,
    confidence,
    initial,
    scores: ranked.map((r) => ({ id: r.def.id, score: Math.round(r.score * 1000) / 1000 })),
  }
}
