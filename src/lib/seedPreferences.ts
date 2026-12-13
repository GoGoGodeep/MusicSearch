/**
 * 偏好种子
 * ---------------------------------------------------------------
 * 首次访问的偏好设置以「流派 / 歌手 / 歌曲 / 语言地区 / 使用场景」五类真实
 * 选择为输入，换算成一组四轴听感坐标 + 流派 / 标签 / 地区 / 年代权重。
 * 所有输入都来自曲库实体，没有虚构条目；换算过程可核对：
 *   · 流派 → 该流派曲目的平均坐标（按样本量对数加权）
 *   · 歌曲 → 所选曲目坐标平均（权重最高，因为是最直接的表达）
 *   · 歌手 → 其热门曲目坐标平均
 *   · 语言地区 → 对应采集区域的亲和度 + 该语言曲目的平均坐标
 *   · 场景 → 场景氛围目标坐标
 */
import type { Catalog } from './catalog'
import type { TasteVector, Track } from './types'
import type { GenreProfile } from './engine'
import { emptyTaste, finalizeTaste, seedTaste } from './engine'
import { sceneDef } from './scenes'
import { SCENE_ORDER } from './session'
import type { SceneId } from './session'
import { languageDef, languageOf, languageRegions } from './languages'
import { artistKey } from './normalize'

export interface SeedPrefs {
  genres: string[]
  artists: string[]
  tracks: number[]
  languages: string[]
  scenes: SceneId[]
}

const LIMITS = { genres: 10, artists: 10, tracks: 12, languages: 6, scenes: 5 }

const clamp01 = (x: number) => Math.max(0, Math.min(1, x))
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x))
const uniq = (arr: string[]) => [...new Set(arr.filter(Boolean))]

export const emptySeedPrefs = (): SeedPrefs => ({
  genres: [],
  artists: [],
  tracks: [],
  languages: [],
  scenes: [],
})

export function normalizeSeedPrefs(raw: unknown): SeedPrefs {
  const o = (raw || {}) as Record<string, unknown>
  const strArr = (v: unknown) => (Array.isArray(v) ? uniq(v.filter((x): x is string => typeof x === 'string')) : [])
  const numArr = (v: unknown) =>
    Array.isArray(v)
      ? [...new Set(v.filter((x): x is number => typeof x === 'number' && Number.isFinite(x)))]
      : []
  return {
    genres: strArr(o.genres).slice(0, LIMITS.genres),
    artists: strArr(o.artists).slice(0, LIMITS.artists),
    tracks: numArr(o.tracks).slice(0, LIMITS.tracks),
    languages: strArr(o.languages).slice(0, LIMITS.languages),
    scenes: strArr(o.scenes)
      .filter((s): s is SceneId => SCENE_ORDER.includes(s as SceneId) && s !== 'foryou')
      .slice(0, LIMITS.scenes),
  }
}

/** 旧档案只有 seeds.genres，读档时补齐为新结构 */
export function seedPrefsFromLegacy(genres: string[] = []): SeedPrefs {
  return normalizeSeedPrefs({ genres })
}

export function seedPrefsCount(prefs: SeedPrefs): number {
  return prefs.genres.length + prefs.artists.length + prefs.tracks.length + prefs.languages.length + prefs.scenes.length
}

type Vec = { e: number; v: number; a: number; d: number }

const avgTracks = (tracks: Track[]): Vec => {
  const n = tracks.length || 1
  return {
    e: tracks.reduce((s, t) => s + t.e, 0) / n,
    v: tracks.reduce((s, t) => s + t.v, 0) / n,
    a: tracks.reduce((s, t) => s + t.a, 0) / n,
    d: tracks.reduce((s, t) => s + t.d, 0) / n,
  }
}

export function buildSeedTaste(prefs: SeedPrefs, profiles: GenreProfile[], cat: Catalog): TasteVector {
  const taste = emptyTaste()
  const genreProfiles = profiles.filter((p) => prefs.genres.includes(p.genre))
  const trackSel = prefs.tracks
    .map((id) => cat.byId.get(id))
    .filter((t): t is Track => !!t)
  const artistSel = prefs.artists
    .map((name) => cat.artistMap.get(name))
    .filter((a): a is NonNullable<typeof a> => !!a)
  const artistTracks = artistSel.flatMap((a) => a.top.slice(0, 4))
  const scenes = prefs.scenes.map((id) => sceneDef(id)).filter((s) => !!s.target)

  const parts: { vec: Vec; w: number }[] = []
  let popSum = 0
  let popWeight = 0

  if (genreProfiles.length) {
    let ws = 0
    let e = 0
    let v = 0
    let a = 0
    let d = 0
    for (const p of genreProfiles) {
      const w = Math.log10(p.count + 10)
      ws += w
      e += p.e * w
      v += p.v * w
      a += p.a * w
      d += p.d * w
      popSum += p.pop * w
      popWeight += w
    }
    parts.push({ vec: { e: e / ws, v: v / ws, a: a / ws, d: d / ws }, w: 1.5 })
    for (const p of genreProfiles) taste.genres[p.genre] = 1
    for (const p of genreProfiles) {
      for (const tag of p.tags) taste.tags[tag] = clamp01((taste.tags[tag] || 0) + 0.6)
      for (const [region, n] of Object.entries(p.regions)) {
        taste.regions[region] = clamp01((taste.regions[region] || 0) + (n / p.count) * 0.7)
      }
      for (const [era, n] of Object.entries(p.eras)) {
        taste.eras[era] = clamp01((taste.eras[era] || 0) + (n / p.count) * 0.5)
      }
    }
  }

  if (trackSel.length) {
    parts.push({ vec: avgTracks(trackSel), w: 2.2 })
    for (const t of trackSel) {
      const g = t.cg || t.g
      if (g) taste.genres[g] = clamp01((taste.genres[g] || 0) + 0.5)
      for (const tag of t.tags.slice(0, 3)) taste.tags[tag] = clamp01((taste.tags[tag] || 0) + 0.35)
      if (t.r) taste.regions[t.r] = clamp01((taste.regions[t.r] || 0) + 0.4)
      const dec = t.y ? String(Math.floor(t.y / 10) * 10) : ''
      if (dec) taste.eras[dec] = clamp01((taste.eras[dec] || 0) + 0.4)
      const ak = artistKey(t.ar)
      if (ak) taste.artists[ak] = clamp01((taste.artists[ak] || 0) + 0.6)
      const lang = languageOf(t)
      if (lang) taste.languages[lang] = clamp01((taste.languages[lang] || 0) + 0.5)
      popSum += t.pop * 1.2
      popWeight += 1.2
    }
  }

  if (artistTracks.length) {
    parts.push({ vec: avgTracks(artistTracks), w: 1.4 })
    for (const a of artistSel) {
      for (const g of a.genres) taste.genres[g] = clamp01((taste.genres[g] || 0) + 0.25)
      const ak = artistKey(a.name)
      if (ak) taste.artists[ak] = 1
    }
    for (const t of artistTracks) {
      const lang = languageOf(t)
      if (lang) taste.languages[lang] = clamp01((taste.languages[lang] || 0) + 0.2)
      for (const tag of t.tags.slice(0, 2)) taste.tags[tag] = clamp01((taste.tags[tag] || 0) + 0.2)
      if (t.r) taste.regions[t.r] = clamp01((taste.regions[t.r] || 0) + 0.15)
    }
    popSum += artistTracks.reduce((s, t) => s + t.pop, 0) * 0.8
    popWeight += artistTracks.length * 0.8
  }

  if (prefs.languages.length) {
    for (const id of prefs.languages) {
      for (const r of languageRegions(id)) taste.regions[r] = clamp01((taste.regions[r] || 0) + 0.6)
    }
    const langDefs = prefs.languages.map((id) => languageDef(id)).filter((l): l is NonNullable<typeof l> => !!l)
    const langTracks: Track[] = []
    for (const t of cat.tracks) {
      if (langTracks.length >= 500) break
      if (langDefs.some((l) => l.match(t))) langTracks.push(t)
    }
    if (langTracks.length >= 10) {
      parts.push({ vec: avgTracks(langTracks), w: 0.7 })
      const share = new Map<string, number>()
      for (const t of langTracks) {
        const id = languageOf(t)
        share.set(id, (share.get(id) || 0) + 1)
      }
      for (const [id, n] of share) taste.languages[id] = clamp01((taste.languages[id] || 0) + (n / langTracks.length) * 0.8)
    }
  }

  if (scenes.length) {
    const n = scenes.length
    const vec: Vec = {
      e: scenes.reduce((s, x) => s + (x.target?.e || 0), 0) / n,
      v: scenes.reduce((s, x) => s + (x.target?.v || 0), 0) / n,
      a: scenes.reduce((s, x) => s + (x.target?.a || 0), 0) / n,
      d: scenes.reduce((s, x) => s + (x.target?.d || 0), 0) / n,
    }
    parts.push({ vec, w: 0.8 })
  }

  if (parts.length) {
    const total = parts.reduce((s, p) => s + p.w, 0)
    taste.e = parts.reduce((s, p) => s + p.vec.e * p.w, 0) / total
    taste.v = parts.reduce((s, p) => s + p.vec.v * p.w, 0) / total
    taste.a = parts.reduce((s, p) => s + p.vec.a * p.w, 0) / total
    taste.d = parts.reduce((s, p) => s + p.vec.d * p.w, 0) / total
  } else {
    taste.spread = 0.34
  }

  if (popWeight > 0) taste.mainstream = clamp01(popSum / popWeight)

  const diversity =
    prefs.genres.length +
    prefs.artists.length * 0.5 +
    prefs.tracks.length * 0.3 +
    prefs.languages.length * 0.4
  taste.spread = clamp(0.2 + Math.min(0.22, diversity * 0.022), 0.16, 0.44)

  // 选了具体的歌手与歌曲，说明用户愿意从熟悉的东西开始；只选语言/场景则更偏探索
  taste.novelty = clamp(
    0.58 - Math.min(0.18, prefs.artists.length * 0.035 + prefs.tracks.length * 0.02) + (prefs.languages.length > 2 ? 0.04 : 0),
    0.25,
    0.85
  )

  return finalizeTaste(taste)
}

export function describeSeedPrefs(prefs: SeedPrefs): string[] {
  const out: string[] = []
  if (prefs.genres.length) out.push(`流派 ${prefs.genres.length} 项`)
  if (prefs.artists.length) out.push(`歌手 ${prefs.artists.length} 位`)
  if (prefs.tracks.length) out.push(`歌曲 ${prefs.tracks.length} 首`)
  if (prefs.languages.length) out.push(`语言地区 ${prefs.languages.length} 项`)
  if (prefs.scenes.length) out.push(`场景 ${prefs.scenes.length} 个`)
  return out
}

/** 旧接口兼容：只按流派生成初始口味时复用同一套换算 */
export function legacySeedTaste(genres: string[], moods: string[], profiles: GenreProfile[]): TasteVector {
  return seedTaste(genres, moods, profiles)
}
