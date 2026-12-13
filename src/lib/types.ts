/** 曲目：服务端产出的紧凑结构 */
export interface Track {
  id: number
  /** 曲名 */
  t: string
  /** 艺人 */
  ar: string
  /** 专辑 */
  al: string
  /** 流派（iTunes 原文，可能为本地化名称） */
  g: string
  /** 归一化后的核心流派名，用于筛选、画像与打分 */
  cg: string
  /** 发行年 */
  y: number
  /** 时长（毫秒） */
  ms: number
  /** 封面 400×400 */
  art: string
  /** 30 秒试听地址 */
  p: string
  /** 采集区域 */
  r: string
  /** 能量 0..1 */
  e: number
  /** 明亮度 0..1 */
  v: number
  /** 原声度 0..1 */
  a: number
  /** 律动 0..1 */
  d: number
  /** 主流度 0..1 */
  pop: number
  /** 语义标签 */
  tags: string[]
  /** 是否限制级 */
  ex: number
  /** Apple Music 实时榜单名次（1 起），仅在榜曲目携带 */
  chart?: number
}

export interface Library {
  builtAt: string
  count: number
  tracks: Track[]
}

/** 听感坐标：四轴 + 派生偏好分布 */
export interface TasteVector {
  e: number
  v: number
  a: number
  d: number
  /** 高斯核带宽：越大代表口味越宽泛 */
  spread: number
  /** 流派亲和度 */
  genres: Record<string, number>
  /** 语义标签亲和度 */
  tags: Record<string, number>
  /** 地区亲和度 */
  regions: Record<string, number>
  /** 语言亲和度，键为 lib/languages 的 id */
  languages: Record<string, number>
  /** 年代亲和度，键为十年段起始年，如 '1990' */
  eras: Record<string, number>
  /** 歌手亲和度，键为归一化后的歌手键（见 lib/normalize.artistKey） */
  artists: Record<string, number>
  /** 主流倾向：0 偏爱小众，1 偏爱热门 */
  mainstream: number
  /** 求新程度：0 保守，1 猎奇 */
  novelty: number
}

/**
 * 行为类型与初始分值一一对应（见 lib/behaviour.ts 的 BEHAVIOUR_POINTS）。
 * open 只记播放次数，不产生偏好分值；unlike 是对 like 的显式撤销。
 */
export type FeedbackKind =
  | 'open'
  | 'complete'
  | 'like'
  | 'unlike'
  | 'skip'
  | 'replay'
  | 'search'
  | 'playlist'
  | 'similar'
  | 'dislike'
  | 'block'

export interface FeedbackEvent {
  /** 事件 id，撤销与去重使用 */
  id: string
  kind: FeedbackKind
  trackId: number
  /** 播放进度比例 0..1 */
  ratio: number
  at: number
  /** 行为来源模块：home / search / similar / playlist / player / menu / radio … */
  src?: string
  /** 会话标识，用于区分「本次浏览」与历史记录 */
  sid?: string
  /** 自动播放（自动续播 / 循环）不计主动重播，也不计跳过 */
  auto?: boolean
  /** 实际收听毫秒，用于判断「5 秒内跳过」 */
  ms?: number
  /** 是否只是 30 秒试听片段的结束（本项目全部为试听，恒为 true） */
  preview?: boolean
}

/** 六路召回来源 */
export type RecallSource = 'longTerm' | 'acoustic' | 'scene' | 'recent' | 'fresh' | 'explore' | 'fallback'

/** 六项归一化特征（0..1），缺失记为 null */
export type FeatureKey = 'longTerm' | 'acoustic' | 'scene' | 'recent' | 'freshness' | 'exploration'

export interface ScoredTrack {
  track: Track
  score: number
  /** 每项特征的原始值（0..1）；缺失项不出现 */
  parts: Partial<Record<FeatureKey, number>>
  /** 每项特征在本次打分中的实际权重（已按缺失项重新归一） */
  weights?: Partial<Record<FeatureKey, number>>
  /** 主召回来源 */
  recall?: RecallSource
  /** 命中的降权 / 过滤说明，供「为什么推荐」与测试核对 */
  notes?: string[]
  reason: string
}

export interface MusicPersona {
  /** 人格 id，快照与海报使用 */
  id: string
  name: string
  title: string
  desc: string
  /** 人格主色（十六进制） */
  color: string
  /** 关键特征，全部由画像数值与行为推导 */
  features: string[]
  axes: { key: string; label: string; low: string; high: string; value: number }[]
  topGenres: { name: string; weight: number }[]
  confidence: number
  /** 样本不足时的「初步画像」 */
  initial: boolean
}
