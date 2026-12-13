/**
 * 实体归一
 * ---------------------------------------------------------------
 * 曲库来自 iTunes 多地区商店，同一个对象会有多种写法：
 *   · 艺人：`Frank Sinatra` / `Frank Sinatra & Count Basie` / `Frank Sinatra feat. X`
 *   · 曲名：`Song` / `Song - Remastered 2011` / `Song (Live at …)` / `Song (feat. Y)`
 * 若不做归一，「屏蔽歌手」会漏掉合作曲目、同一首歌的多个版本会同时进推荐列表，
 * 也是「推荐重复」的主要来源之一。
 *
 * 这里只提供纯字符串能力，不读曲库、不写状态，便于在测试里固定输入输出。
 */
import { toSimplified } from './simplify'

/** 合作艺人分隔符：`&`、`feat.`、`ft.`、`with`、`×`、逗号等 */
const COLLAB = /\s*(?:&|＆|,|，|、|\+|×|x)\s*|\s+(?:feat\.?|ft\.?|featuring|with|vs\.?|presents)\s+/gi

/** 版本/母带标记：命中表示这是同一作品的另一版，而非另一首歌 */
const VERSION_WORDS =
  /(remaster(ed)?|deluxe|expanded|anniversary|reissue|bonus track|album version|single version|radio edit|mono|stereo|explicit|clean|digital remaster|日本盤|期間限定|初回限定)/i

/** 明确改变录音形态的版本：与录音室版不是同一条音频，但在列表里仍算重复曲目 */
const VARIANT_WORDS = /(live|unplugged|acoustic|remix|re-?mix|demo|instrumental|karaoke|cover|edit|version|ライブ| acoustic)/i

const PUNCT = /[\s\-–—_·•.,!?'"“”‘’`~@#$%^&*()（）[\]【】{}<>/\\|:;：；、]/g

/** 归一化文本：繁简 + 大小写 + 标点 + 空白 */
export function normText(text: string | undefined | null): string {
  const raw = toSimplified(text == null ? '' : String(text))
  return raw
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\u2010-\u2015]/g, '-')
    .replace(PUNCT, '')
    .trim()
}

/**
 * 曲名主干：去掉括号内的补充说明、` - Remastered` 一类后缀与 feat. 段。
 * 保留「live / remix」等信息由 variantOf 单独提取。
 */
export function titleCore(title: string | undefined | null): string {
  let s = toSimplified(title == null ? '' : String(title)).normalize('NFKC')
  // 括号 / 方括号内的版本说明
  s = s.replace(/[（(\[【][^）)\]】]*[）)\]】]/g, ' ')
  // 连字符后缀：`Song - Remastered 2011`
  const dash = s.split(/\s+[-–—]\s+/)
  if (dash.length > 1) s = dash[0]
  // 标题里的 feat. 段
  s = s.replace(/\s+(?:feat\.?|ft\.?|featuring)\s+.*$/i, '')
  return normText(s)
}

/** 版本类型：studio / live / remix / acoustic / demo / instrumental */
export function variantOf(title: string | undefined | null): string {
  const t = toSimplified(title == null ? '' : String(title))
  if (/live|ライブ|unplugged/i.test(t)) return 'live'
  if (/remix|re-?mix|bootleg/i.test(t)) return 'remix'
  if (/acoustic|unplugged|不插電|不插电/i.test(t)) return 'acoustic'
  if (/demo/i.test(t)) return 'demo'
  if (/instrumental|karaoke|伴奏/i.test(t)) return 'instrumental'
  if (VERSION_WORDS.test(t)) return 'studio'
  return 'studio'
}

/** 是否只是同一录音的另一种发行写法（母带 / 再版 / 单曲版） */
export function isSameRecording(title: string | undefined | null): boolean {
  const t = toSimplified(title == null ? '' : String(title))
  return VERSION_WORDS.test(t) && !VARIANT_WORDS.test(t)
}

/**
 * 艺人主键：取第一顺位艺人，去掉开头的 The、末尾的乐队后缀。
 * `The Beatles` 与 `Beatles` 视为同一实体。
 */
export function artistKey(artist: string | undefined | null): string {
  const first = splitArtists(artist)[0] || ''
  let key = normText(first)
  key = key.replace(/^the/, '')
  key = key.replace(/(band|orchestra|quartet|trio|ensemble)$/, '')
  return key || normText(artist)
}

/** 拆出全部合作艺人主键，屏蔽歌手时逐一比对 */
export function artistKeys(artist: string | undefined | null): string[] {
  const list = splitArtists(artist)
  const keys = list.map((a) => artistKey(a)).filter(Boolean)
  return keys.length ? [...new Set(keys)] : [artistKey(artist)]
}

function splitArtists(artist: string | undefined | null): string[] {
  const raw = toSimplified(artist == null ? '' : String(artist)).trim()
  if (!raw) return []
  return raw
    .split(COLLAB)
    .map((s) => s.trim())
    .filter(Boolean)
}

/** 展示用主艺人（保留原名，只取第一顺位） */
export function primaryArtist(artist: string): string {
  const list = splitArtists(artist)
  return list[0] || artist || ''
}

/**
 * 曲目身份键：同一艺人 + 同一曲名主干 + 同一版本类型。
 * 用于跨模块去重与列表内版本收敛；remaster / 再版与录音室版共用同一键。
 */
export function trackKey(track: { ar: string; t: string }): string {
  return `${artistKey(track.ar)}::${titleCore(track.t)}::${variantOf(track.t)}`
}

/** 不含版本类型的键：用于「同一首歌的现场版 / 录音室版」互斥 */
export function songKey(track: { ar: string; t: string }): string {
  return `${artistKey(track.ar)}::${titleCore(track.t)}`
}

/** 艺人是否命中屏蔽名单（合作曲目的任一艺人均可比对） */
export function isArtistBlocked(artist: string, blocked: Set<string> | undefined): boolean {
  if (!blocked?.size) return false
  if (blocked.has(artist)) return true
  for (const k of artistKeys(artist)) {
    if (blocked.has(k)) return true
  }
  // 名单里可能存的是原始写法，比较归一化后的形式
  for (const b of blocked) {
    if (artistKeys(b).some((k) => artistKeys(artist).includes(k))) return true
  }
  return false
}
