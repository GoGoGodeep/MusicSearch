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
  /** 年代亲和度，键为十年段起始年，如 '1990' */
  eras: Record<string, number>
  /** 主流倾向：0 偏爱小众，1 偏爱热门 */
  mainstream: number
  /** 求新程度：0 保守，1 猎奇 */
  novelty: number
}

export type FeedbackKind =
  | 'complete'
  | 'like'
  | 'unlike'
  | 'skip'
  | 'replay'
  | 'dislike'
  | 'open'

export interface FeedbackEvent {
  kind: FeedbackKind
  trackId: number
  /** 播放进度比例 0..1 */
  ratio: number
  at: number
}

export interface ScoredTrack {
  track: Track
  score: number
  /** 各分量，用于解释与调试 */
  parts: {
    mood: number
    genre: number
    tag: number
    era: number
    pop: number
    novelty: number
    affinity: number
  }
  reason: string
}

export interface MusicPersona {
  name: string
  title: string
  desc: string
  axes: { key: string; label: string; low: string; high: string; value: number }[]
  topGenres: { name: string; weight: number }[]
  confidence: number
}
