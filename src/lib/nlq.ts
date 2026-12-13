/**
 * 自然语言点歌：本地解析层
 * ---------------------------------------------------------------
 * 设计原则：
 *   1. 解析器是纯函数、不依赖曲库与网络，因此没有模型密钥时依然可用，
 *      也可以在 Node 里直接跑单元测试（见 scripts/test-nlq.ts）。
 *   2. 只输出「结构化条件」，不生成任何曲目。曲目一律由 lib/nlsearch
 *      在真实曲库里检索，参考曲目也必须能被本地目录解析到。
 *   3. 区分两类条件：
 *        strict —— 用户明确要求或可从元数据严格核对的（语言、年代、排除项、无人声）
 *        soft   —— 可放宽的偏好（流派倾向、能量区间、乐器、探索程度）
 *      严格条件无法确认时由检索层给出提示与可选放宽项，绝不悄悄忽略。
 *   4. 多轮追问用「增量」语义：再安静一点 / 换成纯音乐 / 多一些吉他 /
 *      不要重复歌手 / 再冷门一点。未提到的条件原样保留。
 */
import { toSimplified } from './simplify'

/** 心情预设 id（与 engine.MOOD_PRESETS 对应，这里独立声明避免循环依赖） */
export type NLMoodId = 'calm' | 'focus' | 'warm' | 'melancholy' | 'energetic' | 'dark' | 'dreamy' | 'groove'

export type NLLanguageId =
  | 'mandarin'
  | 'cantonese'
  | 'japanese'
  | 'korean'
  | 'english'
  | 'latin'
  | 'french'
  | 'german'
  | 'southasian'

export type NLExplore = 'familiar' | 'balanced' | 'explore' | 'deep'

export interface NLReference {
  /** 原始引用文本，例如「Hotel California」「陶喆」 */
  text: string
  /** 用户在文中给出的补充说明，例如「早期」 */
  hint?: string
}

export interface NLQuery {
  /** 最近一次用于解析的原始输入，仅本地使用，可随查询发送给模型（需用户同意） */
  raw: string
  /** 归一化流派（曲库 cg 取值），strict 表示必须满足 */
  genres: string[]
  genreMode: 'prefer' | 'must'
  moods: NLMoodId[]
  scenes: string[]
  languages: NLLanguageId[]
  /** 年代：十年段起始年字符串，如 '1990'；half-open 区间用 [from, to] 表示 */
  eras: { from: number; to: number }[]
  instruments: string[]
  /** 人声条件：instrumental 为严格无人声诉求 */
  vocals: 'instrumental' | 'vocal' | null
  /** 能量区间（0..1），由「安静 / 不要太快 / 嗨起来」等推导 */
  energy: { min: number; max: number } | null
  /** 律动区间，由节奏描述推导 */
  dance: { min: number; max: number } | null
  refs: NLReference[]
  refArtists: string[]
  exploration: NLExplore | null
  /** 主流倾向 0 小众 … 1 大众 */
  mainstream: number | null
  /** 排除项：原文，检索层负责解析成具体艺人与流派 */
  excludeTexts: string[]
  excludeArtists: string[]
  excludeGenres: string[]
  noRepeatArtist: boolean
  /** 未能归类的自由词，用于标题 / 艺人模糊检索 */
  keywords: string[]
}

export function emptyQuery(raw = ''): NLQuery {
  return {
    raw,
    genres: [],
    genreMode: 'prefer',
    moods: [],
    scenes: [],
    languages: [],
    eras: [],
    instruments: [],
    vocals: null,
    energy: null,
    dance: null,
    refs: [],
    refArtists: [],
    exploration: null,
    mainstream: null,
    excludeTexts: [],
    excludeArtists: [],
    excludeGenres: [],
    noRepeatArtist: false,
    keywords: [],
  }
}

// ── 词典 ────────────────────────────────────────────────────────────

type Dict = { keys: string[]; apply: (q: NLQuery) => void }[]

/** 曲库 cg 取值（数据核对于 data/library.json） */
const GENRE_TERMS: { keys: string[]; genre: string }[] = [
  { keys: ['华语流行', '华语', '国语流行', '中文流行', 'mandopop'], genre: '华语流行' },
  { keys: ['粤语流行', '粤语', '广东歌', '香港流行', 'cantopop'], genre: '粤语流行' },
  { keys: ['日本流行', '日语流行', 'j-pop', 'jpop', '日系'], genre: '日本流行' },
  { keys: ['韩国流行', 'k-pop', 'kpop', '韩系'], genre: '韩国流行' },
  { keys: ['节奏布鲁斯', 'r&b', 'rnb', '节奏蓝调'], genre: '节奏布鲁斯' },
  { keys: ['灵魂乐灵魂', '灵魂乐', '灵魂', 'soul'], genre: '灵魂放克' },
  { keys: ['灵魂放克', '放克', 'funk'], genre: '灵魂放克' },
  { keys: ['嘻哈', '说唱', '饶舌', 'rap', 'hiphop', 'hip-hop', 'trap'], genre: '嘻哈' },
  { keys: ['另类独立', '独立音乐', '独立', '另类', 'indie', 'alternative'], genre: '另类独立' },
  { keys: ['电子', '电音', 'electronic', 'edm', 'house', 'techno', '铁克诺'], genre: '电子' },
  { keys: ['摇滚', 'rock', 'band', '乐队'], genre: '摇滚' },
  { keys: ['金属', 'metal', '重金屬', '重金属'], genre: '金属' },
  { keys: ['朋克', 'punk'], genre: '朋克' },
  { keys: ['爵士', 'jazz', 'bebop', 'swing'], genre: '爵士' },
  { keys: ['蓝调', 'blues'], genre: '蓝调' },
  { keys: ['古典', 'classical', '巴洛克', '交响', '管弦'], genre: '古典' },
  { keys: ['器乐', '纯音乐', '演奏曲', 'instrumental', '轻音乐'], genre: '器乐' },
  { keys: ['民谣', 'folk', '唱作', 'singer-songwriter', '不插电'], genre: '民谣' },
  { keys: ['乡村', 'country', 'americana'], genre: '乡村' },
  { keys: ['原声', '原声带', 'soundtrack', '影视配乐', '游戏音乐', 'ost'], genre: '原声带' },
  { keys: ['动漫', '二次元', 'anime', 'acg'], genre: '动漫游戏' },
  { keys: ['雷鬼', 'reggae', 'dub', 'ska'], genre: '雷鬼' },
  { keys: ['拉丁', 'latin', 'reggaeton', 'bossa nova', 'samba'], genre: '拉丁' },
  { keys: ['非洲', 'afro', 'afrobeat', 'amapiano'], genre: '非洲音乐' },
  { keys: ['世界音乐', 'world', '民族音乐', 'celtic', '凯尔特'], genre: '世界音乐' },
  { keys: ['流行', 'pop', '主流歌'], genre: '流行' },
]

const MOOD_TERMS: { keys: string[]; mood: NLMoodId }[] = [
  { keys: ['孤独', '孤单', '寂寞', '一个人', '独处'], mood: 'melancholy' },
  { keys: ['悲伤', '难过', '伤感', '失落', 'emo', '心碎', '失恋', '哭'], mood: 'melancholy' },
  { keys: ['压抑', '阴郁', '沉重', '暗黑', '黑暗', '致郁'], mood: 'dark' },
  { keys: ['安静', '宁静', '平静', '舒缓', '不吵'], mood: 'calm' },
  { keys: ['温柔', '温暖', '治愈', '惬意', '舒服', '甜'], mood: 'warm' },
  { keys: ['开心', '快乐', '愉快', '阳光', '明亮', '轻快'], mood: 'warm' },
  { keys: ['浪漫', '暧昧', '心动'], mood: 'warm' },
  { keys: ['燃', '热血', '亢奋', '带劲', '有力', '澎湃'], mood: 'energetic' },
  { keys: ['梦幻', '空灵', '飘渺', '氛围感', '迷幻', 'shoegaze'], mood: 'dreamy' },
  { keys: ['律动', '摇摆', '跟着点头', 'groove', 'funky'], mood: 'groove' },
  { keys: ['专注', '写代码', '写论文', '工作', '学习', '看书', '办公'], mood: 'focus' },
]

const SCENE_TERMS: { keys: string[]; scene: string }[] = [
  { keys: ['开车', '驾驶', '车上', '兜风', '公路'], scene: 'commute' },
  { keys: ['通勤', '上班路上', '地铁', '公交', '路上'], scene: 'commute' },
  { keys: ['深夜', '晚上', '夜里', '凌晨', '入睡', '睡前'], scene: 'night' },
  { keys: ['写代码', '工作', '学习', '专注', '看书', '办公'], scene: 'focus' },
  { keys: ['运动', '跑步', '健身', '锻炼', '跑步机'], scene: 'workout' },
  { keys: ['放松', '休息', '发呆', '周末', '喝咖啡', '咖啡馆'], scene: 'relax' },
  { keys: ['派对', '聚会', '蹦迪', '夜店'], scene: 'shuffle' },
]

const LANGUAGE_TERMS: { keys: string[]; lang: NLLanguageId }[] = [
  { keys: ['华语', '中文', '国语', '普通话'], lang: 'mandarin' },
  { keys: ['粤语', '广东话', '香港歌'], lang: 'cantonese' },
  { keys: ['日语', '日文', '日本歌'], lang: 'japanese' },
  { keys: ['韩语', '韩文', '韩国歌'], lang: 'korean' },
  { keys: ['英语', '英文', '欧美', '外语'], lang: 'english' },
  { keys: ['拉丁语', '西语', '西班牙语', '葡萄牙语'], lang: 'latin' },
  { keys: ['法语', '法文'], lang: 'french' },
  { keys: ['德语', '德文'], lang: 'german' },
  { keys: ['南亚', '印度歌', '旁遮普'], lang: 'southasian' },
]

const ERA_TERMS: { keys: string[]; era: { from: number; to: number } }[] = [
  { keys: ['50年代', '五十年代', '1950s'], era: { from: 1950, to: 1960 } },
  { keys: ['60年代', '六十年代', '1960s'], era: { from: 1960, to: 1970 } },
  { keys: ['70年代', '七十年代', '1970s'], era: { from: 1970, to: 1980 } },
  { keys: ['80年代', '八十年代', '1980s'], era: { from: 1980, to: 1990 } },
  { keys: ['90年代', '九十年代', '1990s'], era: { from: 1990, to: 2000 } },
  { keys: ['00年代', '千禧年代', '2000s'], era: { from: 2000, to: 2010 } },
  { keys: ['10年代', '2010s'], era: { from: 2010, to: 2020 } },
  { keys: ['20年代', '2020s'], era: { from: 2020, to: 2030 } },
  { keys: ['老歌', '经典老歌', '怀旧', '复古', 'vintage', '上世纪'], era: { from: 1960, to: 2005 } },
  { keys: ['新歌', '新发行', '最近发', '今年', '最新的'], era: { from: new Date().getFullYear() - 2, to: 2100 } },
]

const INSTRUMENT_TERMS: { keys: string[]; id: string; label: string }[] = [
  { keys: ['吉他', 'guitar', '木吉他', '电吉他', '指弹'], id: 'guitar', label: '吉他' },
  { keys: ['钢琴', 'piano', '琴声', '键盘'], id: 'piano', label: '钢琴' },
  { keys: ['小提琴', '大提琴', '弦乐', 'violin', 'cello', 'strings'], id: 'strings', label: '弦乐' },
  { keys: ['萨克斯', 'sax', 'saxophone', '小号', '管乐'], id: 'sax', label: '管乐' },
  { keys: ['合成器', 'synth', '电子音色', 'pad'], id: 'synth', label: '合成器' },
  { keys: ['鼓', '鼓点', '节拍', 'beat', 'drums', '打击乐'], id: 'drums', label: '鼓组' },
  { keys: ['贝斯', 'bass', '低音'], id: 'bass', label: '贝斯' },
  { keys: ['口琴', 'harmonica'], id: 'harmonica', label: '口琴' },
  { keys: ['古筝', '二胡', '琵琶', '笛子', '民乐'], id: 'chinese', label: '民乐' },
]

const EXCLUDE_MARK = /(不要|别放|别来|不想听|不想再听|除了|排除|去掉|不要有|别整)/

/** 关键词 → 听感调整（能量 / 律动），用于「不要太快」「再安静一点」这类描述 */
const ENERGY_TERMS: { keys: string[]; min?: number; max?: number; dMin?: number; dMax?: number }[] = [
  { keys: ['不要太快', '别太快', '不快的', '慢节奏', '慢歌', '慢一点', '舒缓一点'], max: 0.55, dMax: 0.6 },
  { keys: ['快节奏', '快歌', '节奏快', '速度感', '快一点'], min: 0.62, dMin: 0.6 },
  { keys: ['不要太吵', '不吵', '别太吵', '安静一点', '再安静', '轻声'], max: 0.45 },
  { keys: ['嗨', '炸', '强烈', '激烈', '劲爆', '高能'], min: 0.72, dMin: 0.7 },
  { keys: ['中速', '不快不慢'], min: 0.42, max: 0.68 },
  { keys: ['有节奏感', '律动强', '强拍', '好摇'], dMin: 0.72 },
  { keys: ['不要太悲伤', '别太悲伤', '不过分悲伤', '不要悲伤'], min: 0.28 },
]

const EXPLORE_TERMS: { keys: string[]; mode: NLExplore; mainstream?: number }[] = [
  { keys: ['小众', '冷门', '不为人知', '少人听', '独立小众', 'underground', '地下'], mode: 'deep', mainstream: 0.2 },
  { keys: ['尽量小众', '再冷门', '更冷门', '冷门一点'], mode: 'deep', mainstream: 0.15 },
  { keys: ['探索', '新鲜', '没听过', '新面孔', '拓宽'], mode: 'explore', mainstream: 0.35 },
  { keys: ['热门', '爆款', '大众', '流行歌', '榜单'], mode: 'familiar', mainstream: 0.85 },
  { keys: ['熟悉', '常听', '老口味', '稳妥'], mode: 'familiar' },
]

/** 表面词条，按长度降序匹配并遮蔽，避免「华语流行」被「流行」抢占 */
interface Surface {
  text: string
  kind: 'genre' | 'mood' | 'scene' | 'lang' | 'era' | 'inst' | 'energy' | 'explore' | 'vocal' | 'misc'
  payload: unknown
}

function buildSurfaces(): Surface[] {
  const out: Surface[] = []
  for (const g of GENRE_TERMS) for (const k of g.keys) out.push({ text: k, kind: 'genre', payload: g.genre })
  for (const m of MOOD_TERMS) for (const k of m.keys) out.push({ text: k, kind: 'mood', payload: m.mood })
  for (const s of SCENE_TERMS) for (const k of s.keys) out.push({ text: k, kind: 'scene', payload: s.scene })
  for (const l of LANGUAGE_TERMS) for (const k of l.keys) out.push({ text: k, kind: 'lang', payload: l.lang })
  for (const e of ERA_TERMS) for (const k of e.keys) out.push({ text: k, kind: 'era', payload: e.era })
  for (const i of INSTRUMENT_TERMS) for (const k of i.keys) out.push({ text: k, kind: 'inst', payload: i.id })
  for (const e of ENERGY_TERMS)
    for (const k of e.keys)
      out.push({ text: k, kind: 'energy', payload: { min: e.min, max: e.max, dMin: e.dMin, dMax: e.dMax } })
  for (const e of EXPLORE_TERMS) for (const k of e.keys) out.push({ text: k, kind: 'explore', payload: e })
  for (const k of ['纯音乐', '无人声', '不要人声', '没有人声', '无歌词', '没有歌词', '纯器乐', '不要唱', ' instrumental', '伴奏'])
    out.push({ text: k, kind: 'vocal', payload: 'instrumental' })
  for (const k of ['有人声', '要人声', '带唱的', '有歌词', '女声', '男声'])
    out.push({ text: k, kind: 'vocal', payload: 'vocal' })
  for (const k of ['不要重复歌手', '不重复歌手', '同个歌手只留一首', '一个歌手一首', '歌手别重复'])
    out.push({ text: k, kind: 'misc', payload: 'noRepeatArtist' })
  out.push({ text: '必须', kind: 'misc', payload: 'must' })
  out.push({ text: '只要', kind: 'misc', payload: 'must' })
  return out.sort((a, b) => b.text.length - a.text.length)
}

const SURFACES = buildSurfaces()

const norm = (s: string) => toSimplified(s).toLowerCase().replace(/\s+/g, ' ').trim()

/**
 * 扫描词典：同一类别内按最长匹配并遮蔽（避免「华语流行」被「流行」抢占），
 * 不同类别之间互不遮蔽（「写代码」同时是专注场景与专注情绪，两者都应留下）。
 * 返回被任一类命中过的字符掩码，用于提取剩余自由关键词。
 */
function scan(q: NLQuery, text: string): { masked: string; hits: { kind: string; payload: unknown }[] } {
  const hits: { kind: string; payload: unknown }[] = []
  const anyHit = new Array(text.length).fill(false)
  const kinds = [...new Set(SURFACES.map((x) => x.kind))]
  for (const kind of kinds) {
    const list = SURFACES.filter((x) => x.kind === kind)
    const filled = new Array(text.length).fill(false)
    for (const surface of list) {
      let from = 0
      for (;;) {
        const at = text.indexOf(surface.text, from)
        if (at < 0) break
        let covered = false
        for (let k = 0; k < surface.text.length; k++) if (filled[at + k]) covered = true
        if (covered) {
          from = at + 1
          continue
        }
        for (let k = 0; k < surface.text.length; k++) {
          filled[at + k] = true
          anyHit[at + k] = true
        }
        hits.push({ kind, payload: surface.payload })
        from = at + surface.text.length
      }
    }
  }
  let out = ''
  for (let i = 0; i < text.length; i++) out += anyHit[i] ? ' ' : text[i]
  return { masked: out, hits }
}

function addUnique<T>(arr: T[], v: T) {
  if (!arr.includes(v)) arr.push(v)
}

function mergeEnergy(q: NLQuery, e: { min?: number; max?: number; dMin?: number; dMax?: number }) {
  if (e.min != null || e.max != null) {
    const cur = q.energy || { min: 0, max: 1 }
    q.energy = {
      min: Math.max(cur.min, e.min ?? 0),
      max: Math.min(cur.max, e.max ?? 1),
    }
    if (q.energy.min > q.energy.max) {
      const mid = (q.energy.min + q.energy.max) / 2
      q.energy = { min: mid, max: mid }
    }
  }
  if (e.dMin != null || e.dMax != null) {
    const cur = q.dance || { min: 0, max: 1 }
    q.dance = { min: Math.max(cur.min, e.dMin ?? 0), max: Math.min(cur.max, e.dMax ?? 1) }
    if (q.dance.min > q.dance.max) {
      const mid = (q.dance.min + q.dance.max) / 2
      q.dance = { min: mid, max: mid }
    }
  }
}

const REF_TRIGGER = /(?:类似于|类似|听起来像|接近|照着|仿照|像)\s*/g
const REF_CUT = ['的', '，', '。', '；', '、', ',', ';', '！', '!', '?', '？', '那样', '那种', '一样', '风格', '时期', '早期', '中期', '晚期', '巅峰', '新专辑', '的歌']

/**
 * 识别「类似 X」「像 X 那样」引用。
 * 手工截断而不是用惰性正则：后者在「类似 Hotel California 的吉他独奏」里
 * 只会捕获 1 个字符。
 */
function extractRefs(text: string): { refs: NLReference[]; rest: string } {
  const refs: NLReference[] = []
  let rest = text
  let guard = 0
  while (guard++ < 6) {
    REF_TRIGGER.lastIndex = 0
    const m = REF_TRIGGER.exec(rest)
    if (!m) break
    const start = m.index + m[0].length
    let tail = rest.slice(start, start + 46)
    let cutAt = tail.length
    for (const token of REF_CUT) {
      const at = tail.indexOf(token)
      if (at >= 0 && at < cutAt) cutAt = at
    }
    let raw = tail.slice(0, cutAt).trim().replace(/^(一首|一个|一些|点|the|a)\s*/i, '').trim()
    const consumed = rest.slice(m.index, start + cutAt)
    if (raw.length < 2 || /^(我|你|它|这|那|自己|现在|之前|刚才|上次)/.test(raw)) {
      // 不是有效引用（例如「像这样安静一点」），只移除触发词继续
      rest = rest.replace(m[0], ' ')
      continue
    }
    let hint: string | undefined
    const hintM = raw.match(/(早期|中期|晚期|最近|出道|巅峰期)/)
    if (hintM) {
      hint = hintM[1]
      raw = raw.replace(hintM[0], '').trim()
    }
    raw = raw.replace(/(的|风格|歌曲|曲子|独奏)$/g, '').trim()
    if (raw.length >= 2 && !refs.some((r) => r.text === raw)) refs.push({ text: raw, hint })
    rest = rest.replace(consumed, ' ')
  }
  return { refs, rest }
}

/**
 * 识别排除从句：不要 X / 除了 X / 排除 X。
 * 三点约束：
 *   - 「不要太快 / 不要人声」不是排除对象，而是程度或编制条件，交给词典处理
 *   - 「不要周杰伦的华语歌」只排除「周杰伦」，后面的「华语歌」仍是正向条件
 *   - 匹配不到具体对象时由检索层按标题关键词排除
 */
const EXCLUDE_SKIP = /^(太|那么|这么|很|再|重复|有|整|是|让|把|听|唱|人声|人唱|人|歌词|悲伤|难过|吵|快|慢|电子味)/

function extractExcludes(text: string): { excludes: string[]; rest: string } {
  const excludes: string[] = []
  let rest = text
  const re = /(?:不要|别放|别来|不想听|不想再听|除了|排除|去掉|别整)([^，。；、,;！!？?]{1,24})/g
  let m: RegExpExecArray | null
  while ((m = re.exec(text))) {
    let body = (m[1] || '').trim()
    if (!body || EXCLUDE_SKIP.test(body)) continue
    const ofAt = body.indexOf('的')
    if (ofAt > 0) {
      // 只排除「的」之前的具体对象，其余部分留在原句里继续解析
      const keep = body.slice(ofAt + 1)
      rest = rest.replace(m[0], ' ' + keep)
      body = body.slice(0, ofAt)
    } else {
      rest = rest.replace(m[0], ' ')
    }
    if (body.length >= 1) excludes.push(body)
  }
  return { excludes, rest }
}

export interface ParseResult {
  query: NLQuery
  /** 本次解析改变了什么，用于界面上「已调整」提示 */
  changes: string[]
  /** 日志：命中来源 local / remote(merged) */
  source: 'local' | 'remote'
}

/** 基础解析（第一轮输入） */
export function parseQuery(input: string, source: ParseResult['source'] = 'local'): ParseResult {
  const q = emptyQuery(input)
  const changes: string[] = []
  const raw = toSimplified(input).replace(/\s+/g, ' ').trim()
  const text = norm(input)
  if (!text) return { query: q, changes, source }

  // 排除项先剥离，避免「不要悲伤」被当成情绪偏好
  const ex = extractExcludes(text)
  q.excludeTexts = ex.excludes
  for (const e of ex.excludes) {
    if (q.vocals !== 'instrumental' && /人声|人唱|歌词|唱/.test(e)) q.vocals = 'instrumental'
  }

  // 参考项在保留大小写的原句上提取（「Hotel California」不应变成全小写）
  const rfRaw = extractRefs(raw)
  q.refs = rfRaw.refs

  const { masked, hits } = scan(q, norm(rfRaw.rest))
  for (const h of hits) {
    switch (h.kind) {
      case 'genre':
        addUnique(q.genres, h.payload as string)
        break
      case 'mood':
        addUnique(q.moods, h.payload as NLMoodId)
        break
      case 'scene':
        addUnique(q.scenes, h.payload as string)
        break
      case 'lang':
        addUnique(q.languages, h.payload as NLLanguageId)
        break
      case 'era':
        q.eras.push(h.payload as { from: number; to: number })
        break
      case 'inst':
        addUnique(q.instruments, h.payload as string)
        break
      case 'energy':
        mergeEnergy(q, h.payload as { min?: number; max?: number; dMin?: number; dMax?: number })
        break
      case 'explore': {
        const e = h.payload as { mode: NLExplore; mainstream?: number }
        q.exploration = e.mode
        if (e.mainstream != null) q.mainstream = e.mainstream
        break
      }
      case 'vocal':
        q.vocals = h.payload as NLQuery['vocals']
        break
      case 'misc':
        if (h.payload === 'noRepeatArtist') q.noRepeatArtist = true
        if (h.payload === 'must') q.genreMode = 'must'
        break
    }
  }

  // 情绪强度：太悲伤 → 降低明亮度诉求（由 moods 之外的 energy 表达）
  if (/太.{0,2}悲伤|过分.{0,2}悲伤|别太.{0,2}(丧|悲)/.test(text)) {
    q.moods = q.moods.filter((m) => m !== 'dark')
    mergeEnergy(q, { min: 0.3 })
    changes.push('压低了悲伤强度')
  }
  // 「不要太 X」中的 X 已经被视为排除项，避免同时当作正向偏好
  if (ex.excludes.length && /太快|太慢|太吵|太吵|太悲伤/.test(ex.excludes.join(' '))) {
    q.excludeTexts = []
  }

  // 年代：兼容「1950 年代」「90 年代」两种写法
  const fullEra = text.match(/(19|20)(\d{2})\s*年代/)
  if (fullEra) {
    const from = Number(fullEra[1] + fullEra[2])
    q.eras.push({ from, to: from + 10 })
  } else {
    const shortEra = text.match(/(?:^|[^\d])([1-9])\d\s*年代/)
    if (shortEra) {
      const from = 1900 + Number(shortEra[0].replace(/[^\d]/g, ''))
      if (from >= 1900 && from < 2030) q.eras.push({ from, to: from + 10 })
    }
  }

  // 自由关键词：遮蔽后剩下的实词
  const leftovers = masked
    .replace(/[，。；、,;！!？?·\-—…\s]+/g, ' ')
    .trim()
    .split(' ')
    .map((w) => w.trim())
    .filter(
      (w) =>
        w.length >= 2 &&
        !/^(的|了|点|一些|一点|有一点|有些|稍微|适合|想要|想听|来点|给我|推荐|歌曲|音乐|歌|那种|感觉|有点|但是|不过|而且|还有|最好|可以|能|不要|别|时候|现在|一个|个人)$/.test(w)
    )
    .slice(0, 6)
  q.keywords = leftovers

  return { query: q, changes, source }
}

// ── 多轮追问：增量语义 ──────────────────────────────────────────────

const DEEPER: Record<NLExplore, NLExplore> = {
  familiar: 'balanced',
  balanced: 'explore',
  explore: 'deep',
  deep: 'deep',
}
const FLATTER: Record<NLExplore, NLExplore> = {
  deep: 'explore',
  explore: 'balanced',
  balanced: 'familiar',
  familiar: 'familiar',
}

export interface RefineResult {
  query: NLQuery
  /** 一句话说明本次改了什么，为空表示没听懂 */
  changes: string[]
}

/**
 * 追问。支持：
 *   再安静一点 / 再冷门一点 / 慢一点 / 换成纯音乐 / 多一些吉他 /
 *   不要重复歌手 / 不要周杰伦 / 少一点电子 / 再热门一点
 */
export function refineQuery(prev: NLQuery, input: string): RefineResult {
  const q: NLQuery = {
    ...prev,
    genres: [...prev.genres],
    moods: [...prev.moods],
    scenes: [...prev.scenes],
    languages: [...prev.languages],
    eras: prev.eras.map((e) => ({ ...e })),
    instruments: [...prev.instruments],
    energy: prev.energy ? { ...prev.energy } : null,
    dance: prev.dance ? { ...prev.dance } : null,
    refs: prev.refs.map((r) => ({ ...r })),
    refArtists: [...prev.refArtists],
    excludeTexts: [...prev.excludeTexts],
    excludeArtists: [...prev.excludeArtists],
    excludeGenres: [...prev.excludeGenres],
    keywords: [...prev.keywords],
    raw: `${prev.raw}；${input}`.slice(-240),
  }
  const text = norm(input)
  const changes: string[] = []
  if (!text) return { query: q, changes }

  const replaceMode = /^(换成|改成|改为|只要|全部换成|只留)/.test(text)

  // 降温 / 升温
  if (/安静|舒缓|轻声|柔和|轻一点|小声|不吵/.test(text) && /再|更|一点|一些|稍微|多/.test(text)) {
    const cur = q.energy || { min: 0, max: 1 }
    q.energy = { min: cur.min, max: Math.max(0.2, cur.max - 0.12) }
    if (!q.moods.includes('calm')) q.moods.push('calm')
    changes.push('能量再低一档')
  }
  if (/快|激烈|嗨|带劲|燃/.test(text) && /再|更|一点|一些|稍微|多/.test(text)) {
    const cur = q.energy || { min: 0, max: 1 }
    q.energy = { min: Math.min(0.85, cur.min + 0.12), max: cur.max }
    changes.push('能量再高一档')
  }
  if (/悲伤|伤感|丧/.test(text) && /少|别|不要太|不要/.test(text)) {
    q.moods = q.moods.filter((m) => m !== 'melancholy' && m !== 'dark')
    const cur = q.energy || { min: 0, max: 1 }
    q.energy = { min: Math.max(0.3, cur.min), max: cur.max }
    changes.push('移除忧郁倾向')
  }

  // 人声
  if (/纯音乐|无人声|不要人声|没有人声|无歌词|纯器乐|不要唱|器乐/.test(text)) {
    q.vocals = 'instrumental'
    changes.push('改为纯音乐')
  }
  if (/换成人声|要人声|带唱|有歌词/.test(text)) {
    q.vocals = 'vocal'
    changes.push('改为有人声')
  }

  // 乐器增减
  for (const ins of INSTRUMENT_TERMS) {
    if (!ins.keys.some((k) => text.includes(k))) continue
    if (/少|别|不要|去掉|减少/.test(text)) {
      q.instruments = q.instruments.filter((x) => x !== ins.id)
      changes.push(`减少${ins.label}`)
    } else {
      addUnique(q.instruments, ins.id)
      changes.push(`多一些${ins.label}`)
    }
    break
  }

  // 流派替换 / 增加
  for (const g of GENRE_TERMS) {
    if (!g.keys.some((k) => text.includes(k))) continue
    if (/少|别|不要|去掉|不喜欢/.test(text)) {
      q.genres = q.genres.filter((x) => x !== g.genre)
      q.excludeGenres = [...q.excludeGenres, g.genre]
      changes.push(`排除${g.genre}`)
    } else if (replaceMode) {
      q.genres = [g.genre]
      changes.push(`改为${g.genre}`)
    } else {
      addUnique(q.genres, g.genre)
      changes.push(`加入${g.genre}`)
    }
    break
  }

  // 探索程度
  if (/冷门|小众|独立一点|不出名/.test(text)) {
    q.exploration = DEEPER[q.exploration || 'balanced']
    q.mainstream = Math.max(0.1, (q.mainstream ?? 0.5) - 0.15)
    changes.push('更冷门一档')
  }
  if (/热门|大众|主流一点|流行一点/.test(text)) {
    q.exploration = FLATTER[q.exploration || 'balanced']
    q.mainstream = Math.min(0.95, (q.mainstream ?? 0.5) + 0.15)
    changes.push('更主流一档')
  }

  // 不重复歌手
  if (/不要重复歌手|不重复歌手|歌手别重复|一个歌手一首|同个歌手/.test(text)) {
    q.noRepeatArtist = true
    changes.push('同一歌手只留一首')
  }

  // 语言 / 年代增量
  for (const l of LANGUAGE_TERMS) {
    if (!l.keys.some((k) => text.includes(k))) continue
    if (replaceMode) {
      q.languages = [l.lang]
      changes.push('语言改为' + l.lang)
    } else {
      addUnique(q.languages, l.lang)
      changes.push('加入语言条件')
    }
    break
  }
  for (const e of ERA_TERMS) {
    if (!e.keys.some((k) => text.includes(k))) continue
    if (replaceMode) {
      q.eras = [e.era]
      changes.push('年代改为 ' + e.era.from + 's')
    } else {
      q.eras.push(e.era)
      changes.push('加入年代条件')
    }
    break
  }

  // 排除项（最后处理，避免与上面冲突）
  const ex = extractExcludes(text)
  for (const body of ex.excludes) {
    if (/重复歌手|人声|歌词|太快|太慢|太吵|悲伤/.test(body)) continue
    q.excludeTexts = [...q.excludeTexts, body]
    changes.push(`排除「${body}」`)
  }

  // 若整句没命中任何增量语义，退化为「补充条件」：把新出现的正向条件并进来
  if (!changes.length) {
    const { masked, hits } = scan(emptyQuery(''), text)
    void masked
    for (const h of hits) {
      if (h.kind === 'genre') {
        addUnique(q.genres, h.payload as string)
        changes.push(`加入${h.payload as string}`)
      } else if (h.kind === 'mood') {
        addUnique(q.moods, h.payload as NLMoodId)
        changes.push('补充情绪条件')
      } else if (h.kind === 'lang') {
        addUnique(q.languages, h.payload as NLLanguageId)
        changes.push('补充语言条件')
      } else if (h.kind === 'era') {
        q.eras.push(h.payload as { from: number; to: number })
        changes.push('补充年代条件')
      } else if (h.kind === 'energy') {
        mergeEnergy(q, h.payload as { min?: number; max?: number })
        changes.push('调整节奏')
      }
    }
  }

  return { query: q, changes }
}

// ── 展示：筛选项与删除 ──────────────────────────────────────────────

export interface Chip {
  key: string
  label: string
  kind: 'strict' | 'soft'
}

const MOOD_LABEL: Record<NLMoodId, string> = {
  calm: '安静',
  focus: '专注',
  warm: '温暖',
  melancholy: '忧郁',
  energetic: '亢奋',
  dark: '暗黑',
  dreamy: '梦幻',
  groove: '律动',
}

const LANG_LABEL: Record<NLLanguageId, string> = {
  mandarin: '华语',
  cantonese: '粤语',
  japanese: '日语',
  korean: '韩语',
  english: '英语',
  latin: '拉丁',
  french: '法语',
  german: '德语',
  southasian: '南亚',
}

const INST_LABEL: Record<string, string> = Object.fromEntries(INSTRUMENT_TERMS.map((i) => [i.id, i.label]))

const SCENE_LABEL: Record<string, string> = {
  commute: '通勤/驾驶',
  night: '深夜',
  focus: '专注',
  workout: '运动',
  relax: '放松',
  shuffle: '派对',
}

export function chipsOf(q: NLQuery): Chip[] {
  const out: Chip[] = []
  for (const g of q.genres) out.push({ key: `genre:${g}`, label: `流派 · ${g}`, kind: q.genreMode === 'must' ? 'strict' : 'soft' })
  for (const m of q.moods) out.push({ key: `mood:${m}`, label: MOOD_LABEL[m], kind: 'soft' })
  for (const s of q.scenes) out.push({ key: `scene:${s}`, label: `场景 · ${SCENE_LABEL[s] || s}`, kind: 'soft' })
  for (const l of q.languages) out.push({ key: `lang:${l}`, label: `语言 · ${LANG_LABEL[l]}`, kind: 'strict' })
  for (const e of q.eras) out.push({ key: `era:${e.from}`, label: `年代 · ${e.from}—${Math.min(e.to, 2026)}`, kind: 'strict' })
  for (const i of q.instruments) out.push({ key: `inst:${i}`, label: `${INST_LABEL[i] || i}（按流派推断）`, kind: 'soft' })
  if (q.vocals === 'instrumental') out.push({ key: 'vocal', label: '无人声', kind: 'strict' })
  if (q.vocals === 'vocal') out.push({ key: 'vocal', label: '有人声', kind: 'soft' })
  if (q.energy) {
    const { min, max } = q.energy
    if (max <= 0.5) out.push({ key: 'energy', label: '低能量 / 安静', kind: 'soft' })
    else if (min >= 0.6) out.push({ key: 'energy', label: '高能量', kind: 'soft' })
    else out.push({ key: 'energy', label: '中等能量', kind: 'soft' })
  }
  if (q.dance && q.dance.min >= 0.65) out.push({ key: 'dance', label: '强律动', kind: 'soft' })
  for (const r of q.refs) out.push({ key: `ref:${r.text}`, label: `类似《${r.text}》`, kind: 'soft' })
  for (const a of q.refArtists) out.push({ key: `refartist:${a}`, label: `参考艺人 · ${a}`, kind: 'soft' })
  if (q.exploration) {
    const label =
      q.exploration === 'deep' ? '尽量冷门' : q.exploration === 'explore' ? '偏探索' : q.exploration === 'familiar' ? '偏熟悉' : '均衡探索'
    out.push({ key: 'explore', label, kind: 'soft' })
  }
  if (q.noRepeatArtist) out.push({ key: 'noRepeat', label: '歌手不重复', kind: 'strict' })
  for (const a of q.excludeArtists) out.push({ key: `xartist:${a}`, label: `排除 ${a}`, kind: 'strict' })
  for (const g of q.excludeGenres) out.push({ key: `xgenre:${g}`, label: `排除 ${g}`, kind: 'strict' })
  for (const t of q.excludeTexts) out.push({ key: `xtext:${t}`, label: `排除「${t}」`, kind: 'strict' })
  for (const k of q.keywords) out.push({ key: `kw:${k}`, label: `关键词 · ${k}`, kind: 'soft' })
  return out
}

/** 删除某个筛选项，返回新查询（不修改入参） */
export function removeChip(q: NLQuery, key: string): NLQuery {
  const next: NLQuery = {
    ...q,
    genres: [...q.genres],
    moods: [...q.moods],
    scenes: [...q.scenes],
    languages: [...q.languages],
    eras: q.eras.map((e) => ({ ...e })),
    instruments: [...q.instruments],
    refs: q.refs.map((r) => ({ ...r })),
    refArtists: [...q.refArtists],
    excludeTexts: [...q.excludeTexts],
    excludeArtists: [...q.excludeArtists],
    excludeGenres: [...q.excludeGenres],
    keywords: [...q.keywords],
  }
  const [kind, ...rest] = key.split(':')
  const val = rest.join(':')
  switch (kind) {
    case 'genre':
      next.genres = next.genres.filter((g) => g !== val)
      break
    case 'mood':
      next.moods = next.moods.filter((m) => m !== val)
      break
    case 'scene':
      next.scenes = next.scenes.filter((s) => s !== val)
      break
    case 'lang':
      next.languages = next.languages.filter((l) => l !== val)
      break
    case 'era':
      next.eras = next.eras.filter((e) => String(e.from) !== val)
      break
    case 'inst':
      next.instruments = next.instruments.filter((i) => i !== val)
      break
    case 'vocal':
      next.vocals = null
      break
    case 'energy':
      next.energy = null
      break
    case 'dance':
      next.dance = null
      break
    case 'ref':
      next.refs = next.refs.filter((r) => r.text !== val)
      break
    case 'refartist':
      next.refArtists = next.refArtists.filter((a) => a !== val)
      break
    case 'explore':
      next.exploration = null
      next.mainstream = null
      break
    case 'noRepeat':
      next.noRepeatArtist = false
      break
    case 'xartist':
      next.excludeArtists = next.excludeArtists.filter((a) => a !== val)
      break
    case 'xgenre':
      next.excludeGenres = next.excludeGenres.filter((g) => g !== val)
      break
    case 'xtext':
      next.excludeTexts = next.excludeTexts.filter((t) => t !== val)
      break
    case 'kw':
      next.keywords = next.keywords.filter((k) => k !== val)
      break
  }
  return next
}

/** 是否还有任何可检索条件（空查询不发起检索） */
export function hasAnyCondition(q: NLQuery): boolean {
  return Boolean(
    q.genres.length ||
      q.moods.length ||
      q.scenes.length ||
      q.languages.length ||
      q.eras.length ||
      q.instruments.length ||
      q.vocals ||
      q.energy ||
      q.dance ||
      q.refs.length ||
      q.refArtists.length ||
      q.exploration ||
      q.excludeTexts.length ||
      q.excludeArtists.length ||
      q.excludeGenres.length ||
      q.keywords.length
  )
}

/** 供模型解析结果校验：把远端 JSON 归一化为 NLQuery（严格白名单） */
export function fromModel(raw: unknown, text: string): NLQuery | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  const q = emptyQuery(text)
  const strArr = (v: unknown): string[] =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, 12) : []
  const inRange = (v: unknown, lo: number, hi: number) => typeof v === 'number' && v >= lo && v <= hi

  const genreAllow = new Set(GENRE_TERMS.map((g) => g.genre))
  q.genres = strArr(o.genres).filter((g) => genreAllow.has(g))
  const moodAllow = new Set<NLMoodId>(Object.keys(MOOD_LABEL) as NLMoodId[])
  q.moods = strArr(o.moods).filter((m): m is NLMoodId => moodAllow.has(m as NLMoodId))
  q.scenes = strArr(o.scenes).filter((s) => Object.keys(SCENE_LABEL).includes(s))
  const langAllow = new Set(Object.keys(LANG_LABEL))
  q.languages = strArr(o.languages).filter((l): l is NLLanguageId => langAllow.has(l))
  if (Array.isArray(o.eras)) {
    for (const e of o.eras) {
      if (e && typeof e === 'object') {
        const from = Number((e as Record<string, unknown>).from)
        const to = Number((e as Record<string, unknown>).to)
        if (Number.isFinite(from) && Number.isFinite(to) && from >= 1900 && to <= 2100 && from < to) q.eras.push({ from, to })
      }
    }
    q.eras = q.eras.slice(0, 4)
  }
  q.instruments = strArr(o.instruments).filter((i) => Boolean(INST_LABEL[i]))
  q.vocals = o.vocals === 'instrumental' || o.vocals === 'vocal' ? o.vocals : null
  if (o.energy && typeof o.energy === 'object') {
    const e = o.energy as Record<string, unknown>
    if (inRange(e.min, 0, 1) && inRange(e.max, 0, 1) && Number(e.min) < Number(e.max)) {
      q.energy = { min: Number(e.min), max: Number(e.max) }
    }
  }
  if (Array.isArray(o.refs)) {
    for (const r of o.refs.slice(0, 3)) {
      if (r && typeof r === 'object') {
        const t = String((r as Record<string, unknown>).text || '').trim()
        if (t.length >= 2 && t.length <= 60) q.refs.push({ text: t, hint: String((r as Record<string, unknown>).hint || '') || undefined })
      }
    }
  }
  q.refArtists = strArr(o.refArtists).slice(0, 3)
  const exAllow: NLExplore[] = ['familiar', 'balanced', 'explore', 'deep']
  q.exploration = exAllow.includes(o.exploration as NLExplore) ? (o.exploration as NLExplore) : null
  q.mainstream = inRange(o.mainstream, 0, 1) ? Number(o.mainstream) : null
  q.excludeTexts = strArr(o.excludeTexts).slice(0, 6)
  q.excludeArtists = strArr(o.excludeArtists).slice(0, 6)
  q.excludeGenres = strArr(o.excludeGenres).filter((g) => genreAllow.has(g))
  q.noRepeatArtist = o.noRepeatArtist === true
  q.keywords = strArr(o.keywords).slice(0, 6)
  q.genreMode = o.genreMode === 'must' ? 'must' : 'prefer'
  return q
}

/** 汇总成一句可核对的解析摘要（不含任何曲目） */
export function summarize(q: NLQuery): string {
  const chips = chipsOf(q).map((c) => c.label)
  return chips.length ? chips.join(' · ') : '未识别到明确条件'
}
