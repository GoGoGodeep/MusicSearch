/**
 * 流派展示层
 * ---------------------------------------------------------------
 * iTunes 返回的 primaryGenreName 会随区域本地化（如「華語流行樂」），
 * 这里统一转写为简体并与家族归类，供筛选器与画像页分组使用。
 * 繁简转换统一走 lib/simplify（OpenCC），本文件只保留人工打磨过的显示名。
 */
import { toSimplified } from './simplify'

const GENRE_DISPLAY: Record<string, string> = {
  '華語流行樂': '华语流行',
  '台灣流行樂': '台湾流行',
  '粵語流行樂': '粤语流行',
  '中文流行音樂': '中文流行',
  '流行樂': '流行',
  '流行樂/搖滾': '流行摇滚',
  '流行': '流行',
  '獨立搖滾': '独立摇滚',
  '搖滾': '摇滚',
  '硬式搖滾': '硬摇滚',
  '另類': '另类',
  '重金屬': '重金属',
  '龐克': '朋克',
  '嘻哈/饒舌': '嘻哈',
  '華語嘻哈': '华语嘻哈',
  '節奏藍調': '节奏布鲁斯',
  '靈魂': '灵魂乐',
  '電子': '电子',
  '電子舞曲': '电子舞曲',
  '舞曲': '舞曲',
  '鐵克諾': '铁克诺',
  '出神': '出神',
  '迴響貝斯': '回响贝斯',
  '鼓打貝斯': '鼓打贝斯',
  '氛圍': '氛围',
  '緩拍': '缓拍',
  '爵士': '爵士',
  '藍調': '蓝调',
  '古典': '古典',
  '管弦': '管弦',
  '鋼琴': '钢琴',
  '鄉村': '乡村',
  '民謠': '民谣',
  '台灣民謠': '台湾民谣',
  '中國地方民謠': '中国地方民谣',
  '傳統民謠': '传统民谣',
  '世界音樂': '世界音乐',
  '原聲帶': '原声带',
  '老歌': '老歌',
  '新世紀': '新世纪',
  '福音': '福音',
  '兒童': '儿童',
  '有聲書': '有声书',
  '輕音樂': '轻音乐',
  '聲樂': '声乐',
  '歌劇': '歌剧',
  '喜劇': '喜剧',
  '電影原聲帶': '电影原声',
  '遊戲': '游戏',
  '動漫': '动漫',
  '韩国流行乐': '韩国流行',
  'Fitness & Workout': '健身训练',
  'Urbano latino': '拉丁都市',
  'Pop Latino': '拉丁流行',
  'Punjabi Pop': '旁遮普流行',
  'Christian': '基督教音乐',
  'Gospel': '福音',
  'Vocal': '人声',
  'Easy Listening': '轻音乐',
  'Singer/Songwriter': '唱作人',
  'Hip-Hop/Rap': '嘻哈',
  'R&B/Soul': '节奏布鲁斯',
  'Alternative': '另类摇滚',
  'Indie Rock': '独立摇滚',
  'Hard Rock': '硬摇滚',
  'Classical': '古典',
  'Soundtrack': '原声带',
  'New Age': '新世纪',
  'World': '世界音乐',
  'Children\'s Music': '儿童音乐',
  'Anime': '动漫',
  'K-Pop': '韩国流行',
  'J-Pop': '日本流行',
  'Mandopop': '华语流行',
  'Cantopop': '粤语流行',
}

const FAMILIES: { id: string; label: string; keys: string[] }[] = [
  { id: 'pop', label: '流行', keys: ['流行', 'pop', 'idol', 'easy listening', '轻音乐', '人声', 'vocal'] },
  { id: 'rock', label: '摇滚', keys: ['摇滚', 'rock', '另类', 'alternative', '朋克', 'punk', '金属', 'metal', 'grunge', '瞪鞋', 'shoegaze', '后摇'] },
  { id: 'electronic', label: '电子', keys: ['电子', 'electronic', '舞曲', 'dance', 'house', 'techno', '铁克诺', '出神', 'trance', '贝斯', 'bass', '氛围', 'ambient', '缓拍', 'downtempo', 'trip', 'synth', 'lo-fi', 'lofi', 'idm', 'edm'] },
  { id: 'hiphop', label: '嘻哈节奏', keys: ['嘻哈', 'hip', 'rap', '饶舌', '说唱', 'trap', 'grime', 'drill'] },
  { id: 'soul', label: '灵魂放克', keys: ['节奏布鲁斯', 'r&b', 'soul', '灵魂', 'funk', '放克', 'disco', 'motown', 'neosoul'] },
  { id: 'jazz', label: '爵士蓝调', keys: ['爵士', 'jazz', '蓝调', 'blues', 'bebop', 'swing'] },
  { id: 'classical', label: '古典器乐', keys: ['古典', 'classical', '管弦', 'orchestra', '钢琴', 'piano', '歌剧院', 'opera', '新世纪', 'new age', '原声', 'soundtrack', '游戏', 'game', '动漫', 'anime', 'score'] },
  { id: 'folk', label: '民谣乡村', keys: ['民谣', 'folk', '乡村', 'country', '唱作', 'singer', 'acoustic', '不插电', 'bluegrass', 'americana'] },
  { id: 'world', label: '世界音乐', keys: ['世界', 'world', '雷鬼', 'reggae', '拉丁', 'latin', '巴西', 'brazil', '非洲', 'afro', '印度', 'india', 'celtic', 'flamenco', 'tango', 'bossa', 'samba', 'reggaeton', 'amapiano', 'gospel', '福音', '基督教', 'christian'] },
  { id: 'asia', label: '亚洲流行', keys: ['华语', '粤语', '台湾', '香港', '中文', 'mandopop', 'cantopop', '日本', 'j-pop', 'jpop', '韩国', 'k-pop', 'kpop', '动漫', 'anime'] },
]

export function simplify(text: string): string {
  return toSimplified(text)
}

export function genreLabel(raw: string | undefined): string {
  if (!raw) return '未分类'
  if (GENRE_DISPLAY[raw]) return GENRE_DISPLAY[raw]
  return simplify(raw)
}

/**
 * 不作为「流派」展示的取值：
 * 健身训练属于使用场景（见 lib/scenes 的「运动」），其他 / 语言类是聚合桶。
 * 曲库数据保留原值，只在流派选择、探索与搜索的流派分类里排除。
 */
const NON_GENRE = new Set(['健身训练', '其他', '语言类'])

export function isSelectableGenre(genre: string | undefined): boolean {
  if (!genre) return false
  return !NON_GENRE.has(genre) && !NON_GENRE.has(genreLabel(genre))
}

export function genreFamily(raw: string | undefined): string {
  if (!raw) return 'other'
  const text = (genreLabel(raw) + ' ' + raw).toLowerCase()
  for (const f of FAMILIES) {
    if (f.keys.some((k) => text.includes(k.toLowerCase()))) return f.id
  }
  return 'other'
}

export function familyLabel(id: string): string {
  return FAMILIES.find((f) => f.id === id)?.label || '其他'
}

export const FAMILY_ORDER = [...FAMILIES.map((f) => f.id), 'other']

export function familyColor(id: string): string {
  switch (id) {
    case 'pop': return '#E5A34A'
    case 'rock': return '#D4694A'
    case 'electronic': return '#5B8DEE'
    case 'hiphop': return '#C86FD4'
    case 'soul': return '#E0705F'
    case 'jazz': return '#C9A227'
    case 'classical': return '#7FA6A0'
    case 'folk': return '#9BB05E'
    case 'world': return '#5FAF8D'
    case 'asia': return '#E06A8B'
    default: return '#8A8F9C'
  }
}

export function formatDuration(ms: number): string {
  if (!ms || ms < 0) return '--:--'
  const s = Math.round(ms / 1000)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

export function formatYear(y: number): string {
  return y ? String(y) : '—'
}

/** 取不重复的封面（同一专辑的曲目会共用封面），用于歌单拼贴 */
export function uniqueArtwork(tracks: { art: string }[], size = 150, n = 4): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const t of tracks) {
    if (!t.art || seen.has(t.art)) continue
    seen.add(t.art)
    out.push(artwork(t.art, size))
    if (out.length >= n) break
  }
  return out
}

/** 把 400x400 封面换成指定尺寸，减少首屏流量 */
export function artwork(url: string, size = 400): string {
  if (!url) return ''
  return url.replace(/\/\d+x\d+bb\.(jpg|png)$/, `/${size}x${size}bb.$1`)
}
