/**
 * 音乐语义特征库
 * ---------------------------------------------------------------
 * iTunes 公开接口不提供 BPM / 能量 / 情绪等高阶特征，因此这里用
 * 「流派语义 → 多维情绪向量」的映射来重建曲目的听感空间。
 *
 * 四个连续轴：
 *   e (energy)       安静  0 ──────── 1 激烈
 *   v (valence)      忧郁  0 ──────── 1 明亮
 *   a (acousticity)  电子  0 ──────── 1 原声
 *   d (dance)        自由拍 0 ──────── 1 强律动
 *
 * 匹配策略：按 key 长度降序做子串匹配（最长优先），命中即累加，
 * 最终对命中的规则取加权平均，避免多标签互相抵消。
 */

export const MOOD_RULES = [
  // ── 金属 / 硬核 ────────────────────────────────────────────────
  { k: ['重金屬', '重金属', '死亡金屬', 'black metal', 'death metal', 'heavy metal', 'metal', 'hardcore', '金屬', '金属'], e: 0.96, v: 0.26, a: 0.62, d: 0.44, tag: 'metal' },
  { k: ['硬式搖滾', '硬摇滚', 'hard rock'], e: 0.9, v: 0.42, a: 0.66, d: 0.5, tag: 'rock' },
  { k: ['龐克', '朋克', 'punk', 'screamo', 'emo'], e: 0.9, v: 0.46, a: 0.6, d: 0.6, tag: 'punk' },

  // ── 摇滚家族 ──────────────────────────────────────────────────
  { k: ['grunge', '車庫', '车库', 'garage rock', 'surf rock'], e: 0.82, v: 0.42, a: 0.7, d: 0.5, tag: 'rock' },
  { k: ['獨立搖滾', '独立摇滚', 'indie rock', 'indie', '另類', '另类', 'alternative'], e: 0.62, v: 0.5, a: 0.66, d: 0.5, tag: 'indie' },
  { k: ['後搖', '后摇', 'post-rock', 'math rock', 'shoegaze', 'dream pop', '瞪鞋'], e: 0.5, v: 0.4, a: 0.72, d: 0.38, tag: 'indie' },
  { k: ['britpop', '英式搖滾', '英式摇滚'], e: 0.68, v: 0.6, a: 0.66, d: 0.56, tag: 'rock' },
  { k: ['搖滾', '摇滚', 'rock', '流行樂/搖滾', '流行/摇滚'], e: 0.74, v: 0.54, a: 0.64, d: 0.52, tag: 'rock' },

  // ── 电子家族 ──────────────────────────────────────────────────
  { k: ['drum and bass', 'drum & bass', '鼓打貝斯', 'dnb', 'jungle', 'breakbeat'], e: 0.92, v: 0.46, a: 0.04, d: 0.9, tag: 'dnb' },
  { k: ['dubstep', '迴響貝斯', 'riddim', 'bass music'], e: 0.9, v: 0.4, a: 0.03, d: 0.82, tag: 'bass' },
  { k: ['techno', '鐵克諾', '工业电子', 'industrial'], e: 0.88, v: 0.44, a: 0.04, d: 0.93, tag: 'techno' },
  { k: ['trance', '出神', 'psytrance'], e: 0.85, v: 0.7, a: 0.04, d: 0.88, tag: 'trance' },
  { k: ['house', '豪斯', 'deep house', 'tech house', 'garage'], e: 0.8, v: 0.66, a: 0.05, d: 0.95, tag: 'house' },
  { k: ['synthwave', 'synth pop', 'synthpop', 'vaporwave', 'chillwave', 'city pop', 'シティポップ', '城市流行'], e: 0.62, v: 0.68, a: 0.08, d: 0.72, tag: 'synth' },
  { k: ['downtempo', 'trip hop', 'trip-hop', '緩拍', 'chillout', 'lounge', '沙發'], e: 0.38, v: 0.48, a: 0.24, d: 0.58, tag: 'downtempo' },
  { k: ['ambient', '氛圍', '氛围', 'drone', 'new age', '新世紀', '新世纪', 'meditation', '冥想'], e: 0.18, v: 0.55, a: 0.44, d: 0.22, tag: 'ambient' },
  { k: ['lo-fi', 'lofi', 'chillhop', 'jazzhop', 'bedroom pop'], e: 0.3, v: 0.56, a: 0.4, d: 0.5, tag: 'lofi' },
  { k: ['電子', '电子', 'electronic', 'electronica', 'dance', '舞曲', 'edm', 'idm'], e: 0.8, v: 0.62, a: 0.06, d: 0.9, tag: 'electronic' },

  // ── 嘻哈 / R&B ───────────────────────────────────────────────
  { k: ['trap', 'drill', 'phonk', 'grime', 'jersey club'], e: 0.78, v: 0.36, a: 0.06, d: 0.88, tag: 'trap' },
  { k: ['boom bap', 'old school', 'g-funk', 'conscious'], e: 0.64, v: 0.5, a: 0.28, d: 0.82, tag: 'boombap' },
  { k: ['嘻哈', '饒舌', '饶舌', '说唱', '說唱', 'hip hop', 'hip-hop', 'rap'], e: 0.72, v: 0.52, a: 0.12, d: 0.86, tag: 'hiphop' },
  { k: ['neo soul', 'neo-soul', '新靈魂'], e: 0.54, v: 0.62, a: 0.42, d: 0.74, tag: 'neosoul' },
  { k: ['節奏藍調', '节奏布鲁斯', 'r&b', 'rnb', 'contemporary r&b', 'quiet storm'], e: 0.5, v: 0.58, a: 0.32, d: 0.76, tag: 'rnb' },
  { k: ['靈魂', '灵魂', 'soul', 'motown'], e: 0.56, v: 0.68, a: 0.56, d: 0.74, tag: 'soul' },
  { k: ['funk', '放克', 'disco', '迪斯可'], e: 0.78, v: 0.82, a: 0.42, d: 0.93, tag: 'funk' },

  // ── 爵士 / 蓝调 ──────────────────────────────────────────────
  { k: ['bebop', 'hard bop', 'bop'], e: 0.54, v: 0.52, a: 0.92, d: 0.48, tag: 'jazz' },
  { k: ['smooth jazz', '爵士', 'jazz', 'swing', 'big band'], e: 0.44, v: 0.6, a: 0.9, d: 0.44, tag: 'jazz' },
  { k: ['藍調', '蓝调', 'blues', 'delta'], e: 0.5, v: 0.34, a: 0.92, d: 0.46, tag: 'blues' },

  // ── 古典 / 器乐 ──────────────────────────────────────────────
  { k: ['管弦', 'orchestra', '交響', '交响', 'symphony', 'chamber', '弦樂', '弦乐'], e: 0.42, v: 0.5, a: 0.99, d: 0.18, tag: 'orchestral' },
  { k: ['古典', 'classical', '巴洛克', 'baroque', 'opera', '歌劇', '歌剧'], e: 0.38, v: 0.5, a: 0.99, d: 0.18, tag: 'classical' },
  { k: ['鋼琴', '钢琴', 'piano', 'solo piano'], e: 0.24, v: 0.44, a: 0.99, d: 0.18, tag: 'piano' },
  { k: ['soundtrack', '原聲帶', '原声带', 'score', 'film music', 'game music', '遊戲', '游戏'], e: 0.52, v: 0.48, a: 0.6, d: 0.4, tag: 'soundtrack' },

  // ── 民谣 / 乡村 ──────────────────────────────────────────────
  { k: ['bluegrass', '鄉村', '乡村', 'country', 'americana', 'folk rock'], e: 0.56, v: 0.72, a: 0.9, d: 0.52, tag: 'country' },
  { k: ['民謠', '民谣', '台灣民謠', '台湾民谣', '中國地方民謠', 'folk', 'acoustic', '不插電', 'unplugged'], e: 0.38, v: 0.54, a: 0.94, d: 0.38, tag: 'folk' },
  { k: ['singer/songwriter', '唱作', '創作歌手', '创作歌手', 'cantautor'], e: 0.36, v: 0.46, a: 0.92, d: 0.32, tag: 'songwriter' },

  // ── 世界音乐 ────────────────────────────────────────────────
  { k: ['reggae', '雷鬼', 'dub', 'ska', 'rocksteady'], e: 0.54, v: 0.82, a: 0.5, d: 0.82, tag: 'reggae' },
  { k: ['afrobeat', 'afrobeats', 'amapiano', 'afro', 'highlife', '非洲'], e: 0.72, v: 0.84, a: 0.28, d: 0.92, tag: 'afro' },
  { k: ['bossa nova', 'bossa', 'samba', 'mpb', 'pagode', 'sertanejo', '巴西'], e: 0.42, v: 0.76, a: 0.72, d: 0.68, tag: 'brazil' },
  { k: ['flamenco', 'tango', 'fado', '西班牙', '佛朗明哥'], e: 0.6, v: 0.46, a: 0.86, d: 0.62, tag: 'iberia' },
  { k: ['reggaeton', 'cumbia', 'salsa', 'merengue', 'bachata', 'latin', '拉丁', 'mariachi', 'norteño', 'banda', 'ranchera'], e: 0.7, v: 0.78, a: 0.4, d: 0.88, tag: 'latin' },
  { k: ['bollywood', 'punjabi', 'qawwali', 'filmi', '印度'], e: 0.66, v: 0.76, a: 0.45, d: 0.82, tag: 'india' },
  { k: ['世界音樂', '世界音乐', 'world', 'celtic', 'gospel', '福音', 'christian', '敬拜', 'worship'], e: 0.55, v: 0.82, a: 0.66, d: 0.55, tag: 'world' },

  // ── 亚洲流行 ────────────────────────────────────────────────
  { k: ['k-pop', 'kpop', '케이팝', '발라드', '韓國', '韩国'], e: 0.76, v: 0.8, a: 0.12, d: 0.82, tag: 'kpop' },
  { k: ['j-pop', 'jpop', '邦楽', 'アニソン', 'アニメ', 'anime', '日本', '渋谷系'], e: 0.72, v: 0.74, a: 0.24, d: 0.74, tag: 'jpop' },
  { k: ['粵語', '粤语', 'cantopop', '廣東歌', '广东歌', '香港'], e: 0.54, v: 0.56, a: 0.5, d: 0.56, tag: 'cantopop' },
  { k: ['華語', '华语', '國語', '国语', '台灣流行', '台湾流行', '中文流行', 'mandopop'], e: 0.54, v: 0.6, a: 0.5, d: 0.55, tag: 'mandopop' },
  { k: ['老歌', '經典', '经典', '傳統', '传统', '復古', '复古', 'oldies'], e: 0.4, v: 0.56, a: 0.82, d: 0.42, tag: 'vintage' },

  // ── 流行 / 其他 ──────────────────────────────────────────────
  { k: ['兒童', '儿童', 'children', 'kids', 'family'], e: 0.62, v: 0.9, a: 0.5, d: 0.62, tag: 'kids' },
  { k: ['comedy', '喜劇', '喜剧', 'spoken', '有聲書', '有声书'], e: 0.5, v: 0.8, a: 0.7, d: 0.3, tag: 'spoken' },
  { k: ['vocal', '聲樂', '声乐', 'crooner', '人聲', '人声', 'a cappella'], e: 0.4, v: 0.58, a: 0.9, d: 0.35, tag: 'vocal' },
  { k: ['easy listening', '輕音樂', '轻音乐', '背景音樂'], e: 0.26, v: 0.66, a: 0.6, d: 0.34, tag: 'easy' },
  { k: ['流行', '流行樂', 'pop', '華語流行樂', '台灣流行樂', 'idol', 'mainstream'], e: 0.62, v: 0.72, a: 0.3, d: 0.7, tag: 'pop' },
]

/** 采集查询自带情绪倾向：用于对曲目特征做 <30% 的软修正 */
export const QUERY_MOOD = {
  sleep: { e: 0.15, v: 0.5, d: 0.2 },
  'study music': { e: 0.24, v: 0.58, d: 0.3 },
  focus: { e: 0.26, v: 0.56, d: 0.3 },
  chill: { e: 0.32, v: 0.6, d: 0.5 },
  'rainy day': { e: 0.3, v: 0.4, d: 0.42 },
  'late night': { e: 0.32, v: 0.38, d: 0.5 },
  'coffee shop': { e: 0.34, v: 0.66, d: 0.52 },
  sad: { e: 0.3, v: 0.16, d: 0.4 },
  happy: { e: 0.7, v: 0.9, d: 0.72 },
  party: { e: 0.9, v: 0.82, d: 0.95 },
  workout: { e: 0.92, v: 0.66, d: 0.9 },
  'road trip': { e: 0.7, v: 0.7, d: 0.62 },
  華語流行: { e: 0.54, v: 0.62, d: 0.55 },
  抒情: { e: 0.32, v: 0.42, d: 0.36 },
  情歌: { e: 0.34, v: 0.44, d: 0.38 },
  華語搖滾: { e: 0.76, v: 0.5, d: 0.55 },
  獨立音樂: { e: 0.58, v: 0.52, d: 0.48 },
  華語嘻哈: { e: 0.74, v: 0.54, d: 0.86 },
  華語電子: { e: 0.78, v: 0.6, d: 0.88 },
  經典老歌: { e: 0.4, v: 0.54, d: 0.42 },
  粵語流行: { e: 0.54, v: 0.56, d: 0.55 },
  粵語情歌: { e: 0.32, v: 0.4, d: 0.36 },
  廣東歌: { e: 0.52, v: 0.55, d: 0.54 },
  香港搖滾: { e: 0.74, v: 0.48, d: 0.54 },
  'j-pop': { e: 0.72, v: 0.76, d: 0.74 },
  邦楽ロック: { e: 0.78, v: 0.62, d: 0.66 },
  '日本のヒップホップ': { e: 0.72, v: 0.5, d: 0.84 },
  アニソン: { e: 0.78, v: 0.82, d: 0.72 },
  'k-pop': { e: 0.78, v: 0.82, d: 0.84 },
  발라드: { e: 0.3, v: 0.4, d: 0.34 },
  'korean indie': { e: 0.46, v: 0.48, d: 0.48 },
  britpop: { e: 0.68, v: 0.62, d: 0.56 },
  'uk indie': { e: 0.62, v: 0.52, d: 0.5 },
  grime: { e: 0.84, v: 0.36, d: 0.88 },
  'uk garage': { e: 0.78, v: 0.6, d: 0.92 },
  chanson: { e: 0.36, v: 0.5, d: 0.38 },
  'french pop': { e: 0.58, v: 0.66, d: 0.66 },
  krautrock: { e: 0.6, v: 0.5, d: 0.6 },
  'german pop': { e: 0.6, v: 0.68, d: 0.68 },
  mpb: { e: 0.4, v: 0.68, d: 0.58 },
  samba: { e: 0.6, v: 0.84, d: 0.82 },
  bollywood: { e: 0.66, v: 0.78, d: 0.82 },
  punjabi: { e: 0.74, v: 0.8, d: 0.85 },
}

/**
 * 区域 → 展示名，用于画像中的地理维度
 */
export const REGION_LABEL = {
  us: '欧美',
  gb: '英国',
  de: '德国',
  fr: '法国',
  br: '巴西',
  tw: '华语',
  hk: '粤语',
  jp: '日本',
  kr: '韩国',
  in: '印度',
}

/**
 * 把单首曲目归一化到听感向量
 * @param {string} genre  primaryGenreName（可能是中文或英文）
 * @param {string[]} terms 命中该曲目的采集查询词
 * @param {number} year    发行年份，0 表示未知
 */
export function deriveMood(genre, terms, year) {
  const hits = []
  const tags = new Set()

  const scan = (text, weight) => {
    if (!text) return
    const lower = String(text).toLowerCase()
    for (const rule of MOOD_RULES) {
      for (const key of rule.k) {
        if (lower.includes(key.toLowerCase())) {
          hits.push({ e: rule.e, v: rule.v, a: rule.a, d: rule.d, w: weight * (1 + key.length * 0.03) })
          tags.add(rule.tag)
          break
        }
      }
    }
  }

  // 流派是主信号，查询词是辅信号
  scan(genre, 1.0)
  for (const t of terms) scan(t, 0.34)

  let e, v, a, d
  if (hits.length === 0) {
    e = 0.58; v = 0.6; a = 0.4; d = 0.62
  } else {
    const sumW = hits.reduce((s, h) => s + h.w, 0)
    e = hits.reduce((s, h) => s + h.e * h.w, 0) / sumW
    v = hits.reduce((s, h) => s + h.v * h.w, 0) / sumW
    a = hits.reduce((s, h) => s + h.a * h.w, 0) / sumW
    d = hits.reduce((s, h) => s + h.d * h.w, 0) / sumW
  }

  // 年代对「电子感」和「明亮度」有系统性影响：越早的录音越粗糙、越偏原声
  if (year > 0) {
    const age = Math.min(1, Math.max(0, (2026 - year) / 70))
    a = a * (1 - 0.32 * age) + 0.32 * age * 0.85
    v = v * (1 - 0.1 * age) + 0.1 * age * 0.55
  }

  return {
    e: round2(clamp01(e)),
    v: round2(clamp01(v)),
    a: round2(clamp01(a)),
    d: round2(clamp01(d)),
    tags: [...tags].slice(0, 4),
  }
}

export const clamp01 = (x) => Math.max(0, Math.min(1, x))
export const round2 = (x) => Math.round(x * 100) / 100

/**
 * 核心流派归一化
 * ---------------------------------------------------------------
 * iTunes 的 primaryGenreName 会随地区本地化，并存在大量细分子类
 * （Hard Rock / 搖滾 / ロック 实际同源）。这里统一收敛到一组
 * 规范流派，供筛选、画像与冷启动使用，顺序敏感（先匹配先赢）。
 */
export const CORE_GENRES = [
  // 亚洲流行必须排在通用「流行」之前，否则「華語流行樂」会被 pop 规则抢先匹配
  { id: 'mandopop', name: '华语流行', keys: ['華語流行', '华语流行', '中文流行', '國語流行', '国语流行', '台灣流行', '台湾流行', 'mandopop'] },
  { id: 'cantopop', name: '粤语流行', keys: ['粵語', '粤语', 'cantopop', '廣東歌', '广东歌', '香港流行'] },
  { id: 'jpop', name: '日本流行', keys: ['j-pop', 'jpop', '日本流行', '邦楽', 'city pop', 'シティポップ', 'kayokyoku', '渋谷系'] },
  { id: 'kpop', name: '韩国流行', keys: ['k-pop', 'kpop', '韓國流行', '韩国流行', '케이팝'] },
  { id: 'anime', name: '动漫游戏', keys: ['動漫', '动漫', 'anime', 'アニソン', 'アニメ', '遊戲音樂', '游戏音乐', 'vocaloid'] },
  { id: 'metal', name: '金属', keys: ['重金屬', '重金属', 'metal', '金屬', '金属', 'metalcore', 'death metal', 'black metal'] },
  { id: 'punk', name: '朋克', keys: ['龐克', '朋克', 'punk', 'emo', 'screamo'] },
  { id: 'alternative', name: '另类独立', keys: ['獨立搖滾', '独立摇滚', 'indie', '另類', '另类', 'alternative', 'grunge', 'shoegaze', 'dream pop', '瞪鞋', '後搖', '后摇', 'post-rock', 'lo-fi', 'lofi', 'bedroom', 'britpop', '車庫', '车库', 'garage rock', 'surf rock', 'psychedelic'] },
  { id: 'rock', name: '摇滚', keys: ['搖滾', '摇滚', 'rock', 'ロック', 'hard rock', 'glam rock', 'british invasion'] },
  { id: 'hiphop', name: '嘻哈', keys: ['嘻哈', '饒舌', '饶舌', '说唱', '說唱', 'hip-hop', 'hip hop', 'rap', 'trap', 'drill', 'grime', 'phonk', 'boom bap', 'ラップ', '地下饒舌'] },
  { id: 'rnb', name: '节奏布鲁斯', keys: ['節奏藍調', '节奏布鲁斯', '當代 r&b', '当代 r&b', 'r&b', 'rnb', 'quiet storm', 'urban'] },
  { id: 'soul', name: '灵魂放克', keys: ['靈魂', '灵魂', 'soul', 'funk', '放克', 'disco', '迪斯可', 'motown', '摩城', 'neo soul'] },
  { id: 'jazz', name: '爵士', keys: ['爵士', 'jazz', 'bebop', 'swing', '當代爵士', '当代爵士', 'big band', 'ジャズ'] },
  { id: 'blues', name: '蓝调', keys: ['藍調', '蓝调', 'blues', 'ブルース'] },
  { id: 'classical', name: '古典', keys: ['古典', 'classical', '管弦', 'orchestra', '交響', '交响', 'symphony', 'chamber', 'baroque', '巴洛克', 'opera', '歌劇', '歌剧', 'クラシック', 'crossover'] },
  { id: 'instrumental', name: '器乐', keys: ['鋼琴', '钢琴', 'piano', 'violin', 'cello', 'instrumental', '器樂', '器乐', '新世紀', '新世纪', 'new age', 'ambient', '氛圍', '氛围', 'drone', 'meditation', '冥想'] },
  { id: 'soundtrack', name: '原声带', keys: ['原聲帶', '原声带', 'soundtrack', 'score', 'film music', '電影原聲', 'musical', '音樂劇', '音乐剧', 'サウンドトラック', 'disney'] },
  { id: 'folk', name: '民谣', keys: ['民謠', '民谣', 'folk', 'acoustic', '不插電', 'unplugged', 'bluegrass', 'americana', 'フォーク'] },
  { id: 'country', name: '乡村', keys: ['鄉村', '乡村', 'country', 'norteño', 'ranchera', 'banda'] },
  { id: 'songwriter', name: '唱作人', keys: ['唱作', 'singer/songwriter', 'singer songwriter', '創作歌手', '创作歌手', 'cantautor'] },
  { id: 'electronic', name: '电子', keys: ['電子', '电子', 'electronic', 'electronica', 'idm', 'エレクトロニカ', 'edm', 'dance', '舞曲', 'house', 'techno', '鐵克諾', '铁克诺', 'テクノ', 'trance', '出神', 'dubstep', '貝斯', '贝斯', 'bass', 'drum and bass', 'breakbeat', 'synth', 'vaporwave', 'chillwave', 'downtempo', 'trip hop', '緩拍', '缓拍', 'chillout', 'lounge'] },
  { id: 'reggae', name: '雷鬼', keys: ['reggae', '雷鬼', 'dub', 'ska', 'rocksteady', 'レゲエ'] },
  { id: 'latin', name: '拉丁', keys: ['latin', '拉丁', 'salsa', 'bossa', 'samba', 'tango', 'flamenco', 'reggaeton', 'cumbia', 'merengue', 'bachata', 'urbano', 'mpb', 'pagode', 'sertanejo', 'forró', 'ラテン'] },
  { id: 'african', name: '非洲音乐', keys: ['afro', 'amapiano', 'highlife', '非洲', 'soca', 'アフロ'] },
  { id: 'world', name: '世界音乐', keys: ['世界音樂', '世界音乐', 'world', 'celtic', 'india', '印度', 'bollywood', 'punjabi', 'qawwali', 'tamil', 'farsi', 'turkish', 'gospel', '福音', 'christian', '敬拜', 'worship', 'islamic', 'sufi'] },
  { id: 'children', name: '儿童', keys: ['兒童', '儿童', 'children', 'kids', 'family', 'enfants'] },
  { id: 'spoken', name: '语言类', keys: ['有聲書', '有声书', 'spoken', 'comedy', '喜劇', '喜剧', 'humour', 'poetry'] },
  { id: 'fitness', name: '健身训练', keys: ['fitness', 'workout', '健身', 'exercise'] },
  { id: 'holiday', name: '节日音乐', keys: ['聖誕', '圣诞', 'christmas', 'holiday', '節日', '节日'] },
  // 通用「流行」兜底，必须放在最后
  { id: 'pop', name: '流行', keys: ['流行樂/搖滾', '流行/摇滚', '流行摇滚', '流行樂', '流行乐', '流行', 'pop', 'idol', 'easy listening', '美聲', '美声', 'vocal', 'schlager', 'chanson', 'adult contemporary'] },
]

/** 原始流派名 → { id, name } */
export function coreGenre(raw) {
  if (!raw) return { id: 'other', name: '其他' }
  const lower = String(raw).toLowerCase()
  for (const g of CORE_GENRES) {
    for (const k of g.keys) {
      if (lower.includes(k)) return { id: g.id, name: g.name }
    }
  }
  return { id: 'other', name: '其他' }
}
