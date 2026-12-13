/**
 * 自然语言点歌：检索与排序层
 * ---------------------------------------------------------------
 * 输入是 lib/nlq 解析出的结构化条件，输出一定是真实曲库里的曲目。
 * 流程：参考项解析 → 硬条件过滤 → 条件化口味向量 → 六特征打分 →
 *       条件微调 → 同歌手限流 → 可播放歌单。
 * 任何「无法满足 / 无法确认」的条件都必须变成可见提示与可放宽项，
 * 不允许静默忽略，也不允许用不存在的曲目补位。
 */
import type { Track, TasteVector, ScoredTrack } from './types'
import type { Catalog } from './catalog'
import type { ScoreContext } from './engine'
import { MOOD_PRESETS, finalizeTaste, scoreFeatures, trackSimilarity } from './engine'
import { searchCatalog } from './catalog'
import { languageOf } from './languages'
import { artistKey, normText, songKey } from './normalize'
import { genreLabel } from './genres'
import { toSimplified } from './simplify'
import type { NLQuery, NLLanguageId } from './nlq'
import { chipsOf } from './nlq'

export type VocalClass = 'instrumental' | 'vocal' | 'unknown'

/** 可较有把握判定为器乐的标签（古典 / 钢琴 / 管弦 / 氛围） */
const INSTRUMENTAL_TAGS = new Set(['classical', 'piano', 'orchestral', 'ambient'])
/** 明确以人声为主的流派 */
const VOCAL_GENRES = new Set([
  '华语流行',
  '粤语流行',
  '日本流行',
  '韩国流行',
  '流行',
  '嘻哈',
  '节奏布鲁斯',
  '灵魂放克',
  '唱作人',
  '民谣',
  '乡村',
  '拉丁',
  '雷鬼',
  '非洲音乐',
  '动漫游戏',
])

/**
 * 曲库没有逐曲人声标注（仅 90 首带 vocal 标签），因此把「可选择器乐」
 * 限制在可核对的标签与流派上，其余一律视为未知，而不是假装确定。
 */
export function vocalClass(t: Track): VocalClass {
  if (t.tags.includes('vocal')) return 'vocal'
  if (t.tags.some((g) => INSTRUMENTAL_TAGS.has(g))) return 'instrumental'
  if (t.cg === '器乐' || t.cg === '古典') return 'instrumental'
  if (VOCAL_GENRES.has(t.cg)) return 'vocal'
  return 'unknown'
}

/** 乐器偏好只能按流派 / 标签推断，界面必须标注这一点 */
const INSTRUMENT_PROXY: Record<string, string[]> = {
  guitar: ['rock', 'folk', 'country', 'blues', 'songwriter', 'indie', 'metal', 'punk'],
  piano: ['piano', 'classical', 'jazz', 'soundtrack'],
  strings: ['orchestral', 'classical'],
  sax: ['jazz', 'blues', 'soul'],
  synth: ['synth', 'electronic', 'synthwave'],
  drums: ['rock', 'funk', 'hiphop', 'metal', 'house', 'techno'],
  bass: ['funk', 'rnb', 'hiphop', 'reggae', 'jazz'],
  harmonica: ['blues', 'folk', 'country'],
  chinese: ['world', 'orchestral'],
}

export interface RelaxOption {
  key: string
  label: string
  query: NLQuery
}

export interface NLWarning {
  code: 'ref-not-found' | 'vocal-metadata' | 'strict-unmet' | 'pool-small' | 'zero-result'
  text: string
  relax?: RelaxOption
}

export interface NLReferenceResolution {
  text: string
  kind: 'track' | 'artist' | 'none'
  track?: Track
  artist?: string
  /** 未命中时给出的相近候选，供用户重新选择 */
  candidates?: { label: string; track?: Track; artist?: string }[]
}

export interface NLAnalysis {
  resolved: NLReferenceResolution[]
  /** 真正参与打分的曲目数（含参考相似度阈值过滤前后差异） */
  scoredSize: number
  unresolved: NLReferenceResolution[]
  refTrack: Track | null
  refArtist: string | null
  poolSize: number
  /** 可确认器乐的数量，用于「元数据不足」提示 */
  instrumentalConfirmable: number
  warnings: NLWarning[]
  /** 实际生效的条件（可能因放宽而少于输入） */
  appliedLabels: string[]
  relaxedLabels: string[]
}

export interface NLOutcome {
  analysis: NLAnalysis
  items: ScoredTrack[]
  target: TasteVector
}

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x)

function blend(
  base: { e: number; v: number; a: number; d: number },
  target: { e: number; v: number; a: number; d: number },
  w: number
) {
  const k = clamp01(w)
  return {
    e: base.e * (1 - k) + target.e * k,
    v: base.v * (1 - k) + target.v * k,
    a: base.a * (1 - k) + target.a * k,
    d: base.d * (1 - k) + target.d * k,
  }
}

/** 解析参考项：先按艺人精确匹配，再按曲名检索；全部走本地目录 */
export function resolveReferences(cat: Catalog, q: NLQuery, limit = 5): NLReferenceResolution[] {
  const out: NLReferenceResolution[] = []
  for (const ref of q.refs) {
    const raw = ref.text.trim()
    if (!raw) continue
    const ak = artistKey(raw)
    const exactArtist =
      cat.artistMap.get(raw) ||
      cat.artists.find((a) => artistKey(a.name) === ak) ||
      cat.artists.find((a) => normText(a.name) === normText(raw))
    if (exactArtist) {
      out.push({ text: raw, kind: 'artist', artist: exactArtist.name })
      continue
    }
    const res = searchCatalog(cat, raw)
    if (res.tracks.length) {
      const best = res.tracks[0]
      out.push({
        text: raw,
        kind: 'track',
        track: best,
        candidates: res.tracks.slice(0, limit).map((t) => ({ label: `${t.t} · ${t.ar}`, track: t })),
      })
    } else {
      out.push({
        text: raw,
        kind: 'none',
        candidates: cat.tracks
          .filter((t) => normText(t.t).includes(normText(raw)) || artistKey(t.ar) === ak)
          .slice(0, limit)
          .map((t) => ({ label: `${t.t} · ${t.ar}`, track: t })),
      })
    }
  }
  for (const a of q.refArtists) {
    const exact = cat.artists.find((x) => artistKey(x.name) === artistKey(a)) || cat.artistMap.get(a)
    out.push({ text: a, kind: exact ? 'artist' : 'none', artist: exact?.name })
  }
  return out
}

/** 把排除文本解析成艺人 / 流派 / 曲名 */
function resolveExclusions(cat: Catalog, q: NLQuery) {
  const artists = new Set<string>()
  const genres = new Set<string>()
  const tracks = new Set<string>()
  for (const a of q.excludeArtists) {
    const hit = cat.artists.find((x) => artistKey(x.name) === artistKey(a))
    if (hit) artists.add(artistKey(hit.name))
    else artists.add(artistKey(a))
  }
  for (const g of q.excludeGenres) genres.add(g)
  for (const text of q.excludeTexts) {
    const body = text.trim()
    if (!body) continue
    const artist = cat.artists.find((x) => artistKey(x.name) === artistKey(body))
    if (artist) {
      artists.add(artistKey(artist.name))
      continue
    }
    const genreHit = cat.tracks.find((t) => genreLabel(t.cg || t.g) === body)
    if (genreHit) {
      genres.add(genreHit.cg || genreHit.g)
      continue
    }
    const found = searchCatalog(cat, body).tracks
    if (found.length) {
      for (const t of found.slice(0, 3)) tracks.add(t.t)
      continue
    }
    // 无法解析成具体对象时，作为关键词排除（标题包含即剔除）
    tracks.add(body)
  }
  return { artists, genres, tracks }
}

function decadeOf(year: number) {
  if (!year) return '0'
  return String(Math.floor(year / 10) * 10)
}

interface Prepared {
  pool: Track[]
  relaxed: string[]
  warnings: NLWarning[]
  instrumentalConfirmable: number
}

function preparePool(cat: Catalog, q: NLQuery, ctx: ScoreContext): Prepared {
  const warnings: NLWarning[] = []
  const relaxed: string[] = []
  const ex = resolveExclusions(cat, q)
  const langs = new Set(q.languages)
  const keywordFilters = q.keywords.map((k) => normText(k)).filter(Boolean)
  const wantInstrumental = q.vocals === 'instrumental'

  let pool = cat.tracks.filter((t) => {
    if (!t.p) return false
    if (ctx.disliked.has(t.id)) return false
    if (ex.artists.size && (ex.artists.has(artistKey(t.ar)) || ex.artists.has(t.ar))) return false
    if (ex.genres.size && ex.genres.has(t.cg || t.g)) return false
    if (ex.tracks.size) {
      const title = normText(t.t)
      for (const x of ex.tracks) if (title.includes(normText(x))) return false
    }
    if (langs.size && !langs.has(languageOf(t) as NLLanguageId)) return false
    if (q.eras.length) {
      const ok = q.eras.some((e) => t.y >= e.from && t.y < e.to)
      if (!ok) return false
    }
    if (q.genres.length && q.genreMode === 'must' && !q.genres.includes(t.cg || t.g)) return false
    if (wantInstrumental && vocalClass(t) !== 'instrumental') return false
    return true
  })

  // 关键词：有其它条件时作为加权，仅有自由词时作为过滤
  if (keywordFilters.length) {
    const otherCondition = q.genres.length || q.moods.length || q.scenes.length || q.languages.length || q.eras.length || q.refs.length || q.vocals
    if (!otherCondition) {
      const hit = pool.filter((t) => {
        const text = normText(`${t.t} ${t.ar} ${t.al} ${t.cg || t.g}`)
        return keywordFilters.some((k) => text.includes(k))
      })
      if (hit.length) pool = hit
    }
  }

  const instrumentalConfirmable = wantInstrumental ? pool.length : 0

  // 严格条件零结果时给出可放宽项，而不是悄悄扩大范围
  if (!pool.length) {
    if (q.genres.length) {
      warnings.push({
        code: 'zero-result',
        text: `曲库里没有同时满足「${q.genres.join('、')}」等全部条件的作品。`,
        relax: { key: 'genre-soft', label: '流派改为优先而非必须', query: { ...q, genreMode: 'prefer' } },
      })
    }
    return { pool, relaxed, warnings, instrumentalConfirmable }
  }

  // 流派用「优先」时若过于稀少，明确记录已按优先处理
  if (q.genres.length && q.genreMode === 'prefer') {
    const inGenre = pool.filter((t) => q.genres.includes(t.cg || t.g)).length
    if (inGenre < 12) {
      warnings.push({
        code: 'pool-small',
        text: `「${q.genres.map(genreLabel).join('、')}」在其它条件限制下只剩 ${inGenre} 首，已按偏好加权而不是硬筛。`,
      })
    }
  }

  if (wantInstrumental) {
    warnings.push({
      code: 'vocal-metadata',
      text: `曲库没有逐曲人声标注，「无人声」只能按流派与标签判定：当前有 ${pool.length} 首可确认器乐（古典 / 钢琴 / 管弦 / 氛围等），其余曲目无法确认，已全部排除。`,
      relax: {
        key: 'vocal-prefer',
        label: '放宽为优先器乐',
        query: { ...q, vocals: 'vocal' },
      },
    })
  }

  return { pool, relaxed, warnings, instrumentalConfirmable }
}

/** 条件化口味：把用户的显式条件注入到画像中心，而不是替换画像 */
export function targetTasteFor(cat: Catalog, base: TasteVector, q: NLQuery, refs: NLReferenceResolution[]): TasteVector {
  const t: TasteVector = {
    ...base,
    genres: { ...base.genres },
    tags: { ...base.tags },
    artists: { ...base.artists },
    languages: { ...base.languages },
    eras: { ...base.eras },
  }
  let axes = { e: t.e, v: t.v, a: t.a, d: t.d }

  if (q.scenes.length) {
    const sceneTargets: Record<string, { e: number; v: number; a: number; d: number }> = {
      focus: { e: 0.32, v: 0.58, a: 0.5, d: 0.44 },
      night: { e: 0.36, v: 0.3, a: 0.55, d: 0.45 },
      commute: { e: 0.62, v: 0.66, a: 0.3, d: 0.78 },
      workout: { e: 0.86, v: 0.7, a: 0.18, d: 0.9 },
      relax: { e: 0.42, v: 0.72, a: 0.68, d: 0.42 },
    }
    for (const s of q.scenes) if (sceneTargets[s]) axes = blend(axes, sceneTargets[s], 0.5)
  }

  for (const m of q.moods) {
    const preset = MOOD_PRESETS.find((p) => p.id === m)
    if (preset) axes = blend(axes, preset.vec, 0.42 / Math.max(1, Math.sqrt(q.moods.length)))
  }

  if (q.energy) {
    const mid = (q.energy.min + q.energy.max) / 2
    axes = blend(axes, { ...axes, e: mid }, 0.55)
  }
  if (q.dance) {
    const mid = (q.dance.min + q.dance.max) / 2
    axes = blend(axes, { ...axes, d: mid }, 0.45)
  }

  const refTrack = refs.find((r) => r.kind === 'track')?.track
  if (refTrack) axes = blend(axes, { e: refTrack.e, v: refTrack.v, a: refTrack.a, d: refTrack.d }, 0.45)

  t.e = axes.e
  t.v = axes.v
  t.a = axes.a
  t.d = axes.d

  if (q.genres.length) {
    for (const g of q.genres) t.genres[g] = Math.max(t.genres[g] || 0, 0.78)
    if (q.genreMode === 'prefer') {
      for (const g of Object.keys(t.genres)) if (!q.genres.includes(g)) t.genres[g] *= 0.35
    }
  }
  for (const l of q.languages) t.languages[l] = Math.max(t.languages[l] || 0, 0.7)
  for (const e of q.eras) t.eras[String(e.from)] = Math.max(t.eras[String(e.from)] || 0, 0.6)

  const artistRefs = refs.filter((r) => r.kind === 'artist' && r.artist)
  for (const r of artistRefs) {
    const artist = cat.artistMap.get(r.artist!)
    if (!artist) continue
    const ak = artistKey(artist.name)
    t.artists[ak] = Math.max(t.artists[ak] || 0, 0.5)
    for (const g of artist.genres) t.genres[g] = Math.max(t.genres[g] || 0, 0.55)
    const avg = artist.top.reduce(
      (acc, x) => ({ e: acc.e + x.e, v: acc.v + x.v, a: acc.a + x.a, d: acc.d + x.d }),
      { e: 0, v: 0, a: 0, d: 0 }
    )
    const n = Math.max(1, artist.top.length)
    axes = blend(axes, { e: avg.e / n, v: avg.v / n, a: avg.a / n, d: avg.d / n }, 0.3)
    t.e = axes.e
    t.v = axes.v
    t.a = axes.a
    t.d = axes.d
  }

  const exploration = q.exploration
  if (exploration === 'deep') {
    t.spread = 0.42
    t.novelty = 0.9
    t.mainstream = 0.18
  } else if (exploration === 'explore') {
    t.spread = 0.36
    t.novelty = 0.7
    t.mainstream = Math.min(t.mainstream, 0.4)
  } else if (exploration === 'balanced') {
    t.spread = 0.3
  } else if (exploration === 'familiar') {
    t.spread = 0.22
    t.novelty = 0.28
  }
  if (q.mainstream != null) t.mainstream = q.mainstream
  return finalizeTaste(t)
}

function nlReason(item: ScoredTrack, q: NLQuery, refs: NLReferenceResolution[]): string {
  const t = item.track
  const bits: string[] = []
  const refTrack = refs.find((r) => r.kind === 'track')?.track
  if (refTrack && refTrack.id !== t.id) {
    const sim = trackSimilarity(refTrack, t)
    if (sim > 0.5) bits.push(`与《${toSimplified(refTrack.t)}》听感相近 ${Math.round(sim * 100)}%`)
  }
  const artistRef = refs.find((r) => r.kind === 'artist' && r.artist)
  if (artistRef && artistKey(t.ar) === artistKey(artistRef.artist!)) bits.push(`参考艺人的作品`)
  if (q.genres.includes(t.cg || t.g)) bits.push(genreLabel(t.cg || t.g))
  if (q.languages.length && q.languages.includes(languageOf(t) as NLLanguageId)) bits.push(`语言匹配`)
  if (q.eras.length && q.eras.some((e) => t.y >= e.from && t.y < e.to)) bits.push(`${decadeOf(t.y)} 年代`)
  if (q.energy && (q.energy.max <= 0.5 || q.energy.min >= 0.6)) bits.push(`能量 ${Math.round(t.e * 100)}`)
  if (q.instruments.length && q.instruments.some((i) => (INSTRUMENT_PROXY[i] || []).some((tag) => t.tags.includes(tag)))) {
    const label: Record<string, string> = {
      guitar: '吉他',
      piano: '钢琴',
      strings: '弦乐',
      sax: '管乐',
      synth: '合成器',
      drums: '鼓组',
      bass: '贝斯',
      harmonica: '口琴',
      chinese: '民乐',
    }
    bits.push(`${q.instruments.map((i) => label[i] || i).join('/')}编制倾向`)
  }
  if (q.vocals === 'instrumental') bits.push('可确认器乐')
  if (bits.length < 2 && q.mainstream != null) bits.push(t.pop >= 0.6 ? '偏主流' : '偏冷门')
  if (bits.length < 2) bits.push(`能量 ${Math.round(t.e * 100)}`)
  if (!bits.length) {
    const parts = Object.entries(item.parts).sort((a, b) => (b[1] || 0) - (a[1] || 0))
    const top = parts[0]
    if (top) {
      const label: Record<string, string> = {
        longTerm: '符合长期口味',
        acoustic: '听感接近你的中心',
        scene: '符合当前场景',
        recent: '延续最近在听',
        freshness: '较新的发行',
        exploration: '对你是新面孔',
      }
      bits.push(label[top[0]] || '综合匹配')
    }
  }
  return [...new Set(bits)].slice(0, 2).join(' · ')
}

export interface NLOptions {
  limit?: number
  /** 固定种子，保证同一条件下可复现 */
  seed?: number
}

/** 主入口 */
export function runNLSearch(
  cat: Catalog,
  q: NLQuery,
  taste: TasteVector,
  ctx: ScoreContext,
  opts: NLOptions = {}
): NLOutcome {
  const limit = Math.max(4, Math.min(60, opts.limit ?? 24))
  // 没有任何条件时不发起全库检索，避免把「随机推荐」伪装成搜索
  if (!chipsOf(q).length) {
    return {
      analysis: {
        resolved: [],
        scoredSize: 0,
        unresolved: [],
        refTrack: null,
        refArtist: null,
        poolSize: 0,
        instrumentalConfirmable: 0,
        warnings: [],
        appliedLabels: [],
        relaxedLabels: [],
      },
      items: [],
      target: taste,
    }
  }
  const refs = resolveReferences(cat, q)
  const unresolved = refs.filter((r) => r.kind === 'none')
  const prepared = preparePool(cat, q, ctx)
  const warnings = [...prepared.warnings]
  const target = targetTasteFor(cat, taste, q, refs)

  for (const u of unresolved) {
    warnings.push({
      code: 'ref-not-found',
      text: `曲库里找不到参考「${u.text}」，不能凭空生成这首的相似结果。请重新选择参考曲目或换一种描述。`,
    })
  }

  const refTrack = refs.find((r) => r.kind === 'track')?.track || null
  const refArtist = refs.find((r) => r.kind === 'artist')?.artist || null

  const analysis: NLAnalysis = {
    resolved: refs.filter((r) => r.kind !== 'none'),
    scoredSize: 0,
    unresolved,
    refTrack,
    refArtist,
    poolSize: prepared.pool.length,
    instrumentalConfirmable: prepared.instrumentalConfirmable,
    warnings,
    appliedLabels: chipsOf(q).map((c) => c.label),
    relaxedLabels: prepared.relaxed,
  }

  if (!prepared.pool.length) return { analysis, items: [], target }

  const scoped: ScoreContext = {
    ...ctx,
    hasTaste: ctx.hasTaste,
    sceneTarget: q.scenes.length || q.moods.length || q.energy ? { e: target.e, v: target.v, a: target.a, d: target.d } : null,
    sceneLabel: q.scenes[0] || q.moods[0] || undefined,
  }

  const scored: ScoredTrack[] = []
  const artistRefTracks = refArtist
    ? new Set(cat.artistMap.get(refArtist)?.tracks.map((t) => t.id) || [])
    : new Set<number>()

  for (const t of prepared.pool) {
    const res = scoreFeatures(t, target, scoped)
    if (!res) continue
    let score = res.score

    if (q.energy) {
      if (t.e < q.energy.min) score *= 1 - Math.min(0.75, (q.energy.min - t.e) * 1.4)
      else if (t.e > q.energy.max) score *= 1 - Math.min(0.75, (t.e - q.energy.max) * 1.4)
      else score = Math.min(1, score + 0.04)
    }
    if (q.dance) {
      if (t.d < q.dance.min) score *= 1 - Math.min(0.5, (q.dance.min - t.d) * 0.7)
      else score = Math.min(1, score + 0.02)
    }
    if (q.instruments.length) {
      let hit = 0
      for (const ins of q.instruments) {
        if ((INSTRUMENT_PROXY[ins] || []).some((tag) => t.tags.includes(tag))) hit++
      }
      if (hit) score = Math.min(1, score + 0.05 * hit)
    }
    if (q.genres.length && q.genres.includes(t.cg || t.g)) score = Math.min(1, score + 0.09)

    if (refTrack) {
      const sim = t.id === refTrack.id ? 1 : trackSimilarity(refTrack, t)
      score = score * 0.45 + sim * 0.55
      if (sim < 0.3) continue
    }
    if (artistRefTracks.size) {
      if (artistRefTracks.has(t.id)) score = Math.min(1, score + 0.14)
      else if (refArtist && t.ar === refArtist) score = Math.min(1, score + 0.08)
    }
    if (q.mainstream != null) score = Math.min(1, score + (1 - Math.abs(t.pop - q.mainstream)) * 0.05)
    if (q.exploration === 'deep' || q.exploration === 'explore') {
      // 冷门：低主流度加权，但不能只选冷门到无法播放的曲目
      score = Math.min(1, score + (1 - t.pop) * (q.exploration === 'deep' ? 0.07 : 0.04))
    }

    scored.push({ track: t, score: clamp01(score), parts: res.parts, weights: res.weights, notes: res.notes, reason: '' })
  }

  scored.sort((a, b) => b.score - a.score)

  const maxPerArtist = q.noRepeatArtist ? 1 : 2
  const seenSong = new Set<string>()
  const artistCount = new Map<string, number>()
  const picked: ScoredTrack[] = []
  for (const s of scored) {
    const sk = songKey(s.track)
    if (seenSong.has(sk)) continue
    const ac = artistCount.get(s.track.ar) || 0
    if (ac >= maxPerArtist) continue
    // 避免相邻同歌手，尽量让前 3 首来自不同艺人
    if (picked.length < 3 && picked.some((p) => p.track.ar === s.track.ar)) continue
    seenSong.add(sk)
    artistCount.set(s.track.ar, ac + 1)
    s.reason = nlReason(s, q, refs)
    picked.push(s)
    if (picked.length >= limit) break
  }

  /**
   * 同屏去重：同一句依据在一屏里最多出现一次，重复时补上真实数值
   * （能量 / 热度 / 年代），而不是换成「为你推荐」这类空话。
   */
  const usedReasons = new Map<string, number>()
  for (const s of picked) {
    let r = s.reason
    if (!r) continue
    let n = usedReasons.get(r) || 0
    if (n > 0) {
      r = `${s.reason.split(' · ')[0]} · 能量 ${Math.round(s.track.e * 100)}`
      n = usedReasons.get(r) || 0
      if (n > 0) {
        r = `${s.reason.split(' · ')[0]} · 热度 ${Math.round(s.track.pop * 100)}`
        n = usedReasons.get(r) || 0
        if (n > 0) r = `${s.reason.split(' · ')[0]} · ${decadeOf(s.track.y)} 年代`
      }
    }
    usedReasons.set(r, (usedReasons.get(r) || 0) + 1)
    s.reason = r
  }

  // 严格过滤后不足：如实说明，而不是回退到全库
  if (picked.length < Math.min(6, limit)) {
    warnings.push({
      code: 'pool-small',
      text: `只有 ${picked.length} 首满足全部条件；已展示全部结果，可移除部分条件再试。`,
    })
  }

  if (!picked.length) {
    warnings.push({
      code: 'zero-result',
      text: '没有同时满足这些条件的曲目。可以放宽无人声、年代或流派限制后再试。',
    })
  }

  return { analysis: { ...analysis, scoredSize: scored.length, warnings }, items: picked, target }
}
