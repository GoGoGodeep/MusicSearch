/**
 * 语言与地区
 * ---------------------------------------------------------------
 * 曲库来自 iTunes 多地区榜单，`r` 记录采集区域、`cg` 记录归一化流派。
 * 「语言地区」是两者交叉后的展示维度：华语 / 粤语 / 日语 / 韩语 / 英语 /
 * 拉丁 / 法语 / 德语 / 南亚，用于首次偏好设置与音乐探索页筛选。
 */
import type { Track } from './types'

export interface LanguageDef {
  id: string
  label: string
  hint: string
  /** 对应的采集区域代码，用于口味里的 regions 亲和度 */
  regions: string[]
  /** 判定函数，按数组顺序首个命中生效 */
  match: (t: Track) => boolean
}

const genreOf = (t: Track) => `${t.cg || ''} ${t.g || ''}`

export const LANGUAGES: LanguageDef[] = [
  {
    id: 'cantonese',
    label: '粤语',
    hint: '粤港地区',
    regions: ['hk'],
    match: (t) => t.r === 'hk' || /粤语|粵語|香港|Cantopop/i.test(genreOf(t)),
  },
  {
    id: 'korean',
    label: '韩语',
    hint: 'K-Pop',
    regions: [],
    match: (t) => /韩国流行|韓國流行|K-Pop|Kpop/i.test(genreOf(t)),
  },
  {
    id: 'japanese',
    label: '日语',
    hint: 'J-Pop / 动漫',
    regions: ['jp'],
    match: (t) => t.r === 'jp' || /日本流行|J-Pop|Jpop|动漫|動漫/i.test(genreOf(t)),
  },
  {
    id: 'mandarin',
    label: '华语',
    hint: '国语流行',
    regions: ['cn', 'tw'],
    match: (t) => /华语|華語|中文|台湾|台灣|Mandopop/i.test(genreOf(t)) || t.r === 'cn',
  },
  {
    id: 'latin',
    label: '拉丁',
    hint: '西语 / 葡语',
    regions: ['br'],
    match: (t) => t.r === 'br' || /拉丁|Latin|巴西|Brazil/i.test(genreOf(t)),
  },
  {
    id: 'french',
    label: '法语',
    hint: '法国',
    regions: ['fr'],
    match: (t) => t.r === 'fr',
  },
  {
    id: 'german',
    label: '德语',
    hint: '德国',
    regions: ['de'],
    match: (t) => t.r === 'de',
  },
  {
    id: 'southasian',
    label: '南亚',
    hint: '印度 / 旁遮普',
    regions: ['in'],
    match: (t) => t.r === 'in' || /印度|旁遮普|Punjabi|India/i.test(genreOf(t)),
  },
  {
    id: 'english',
    label: '英语',
    hint: '欧美 / 澳洲',
    regions: ['us', 'gb', 'au'],
    match: (t) => ['us', 'gb', 'au'].includes(t.r),
  },
]

export const OTHER_LANGUAGE = { id: 'other', label: '其他', hint: '未归类语言' }

export function languageOf(track: Track): string {
  for (const l of LANGUAGES) if (l.match(track)) return l.id
  return 'other'
}

export function languageDef(id: string): LanguageDef | null {
  return LANGUAGES.find((l) => l.id === id) || null
}

export function languageLabel(id: string): string {
  if (id === 'other') return OTHER_LANGUAGE.label
  return LANGUAGES.find((l) => l.id === id)?.label || '未分类'
}

/** 统计每种语言在给定曲目集合中的样本量，零样本的语言不返回 */
export function languageCounts(tracks: Track[]): { id: string; label: string; count: number }[] {
  const m = new Map<string, number>()
  for (const t of tracks) {
    const id = languageOf(t)
    m.set(id, (m.get(id) || 0) + 1)
  }
  const out: { id: string; label: string; count: number }[] = []
  for (const l of LANGUAGES) {
    const count = m.get(l.id) || 0
    if (count > 0) out.push({ id: l.id, label: l.label, count })
  }
  const other = m.get('other') || 0
  if (other > 0) out.push({ id: 'other', label: OTHER_LANGUAGE.label, count: other })
  return out
}

/** 语言对应的采集区域 -> 口味 regions 权重（韩语没有独立采集区域，靠标签表达） */
export function languageRegions(id: string): string[] {
  return languageDef(id)?.regions || []
}
