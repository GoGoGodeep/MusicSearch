/**
 * 曲库目录层：把扁平曲目聚合为专辑 / 歌手，提供搜索、榜单与每日推荐。
 */
import type { Library, Track, TasteVector } from './types'
import type { ScoreContext } from './engine'
import type { Playlist } from './userstore'
import { recommend, hashSeed } from './engine'
import { genreLabel, isSelectableGenre } from './genres'

export interface Album {
  key: string
  name: string
  artist: string
  year: number
  art: string
  tracks: Track[]
  genre: string
  pop: number
}

export interface Artist {
  name: string
  art: string
  tracks: Track[]
  albums: Album[]
  top: Track[]
  genres: string[]
  listeners: number
}

export interface Catalog {
  tracks: Track[]
  byId: Map<number, Track>
  albums: Album[]
  artists: Artist[]
  albumMap: Map<string, Album>
  artistMap: Map<string, Artist>
}

export const albumKeyOf = (t: Track) => `${t.ar}::${t.al || t.t}`

export function buildCatalog(lib: Library): Catalog {
  const byId = new Map<number, Track>()
  const albumBuckets = new Map<string, Track[]>()
  const artistBuckets = new Map<string, Track[]>()

  for (const t of lib.tracks) {
    byId.set(t.id, t)
    const ak = albumKeyOf(t)
    const ab = albumBuckets.get(ak)
    if (ab) ab.push(t)
    else albumBuckets.set(ak, [t])
    const rb = artistBuckets.get(t.ar)
    if (rb) rb.push(t)
    else artistBuckets.set(t.ar, [t])
  }

  const albums: Album[] = []
  const albumMap = new Map<string, Album>()
  for (const [key, tracks] of albumBuckets) {
    const sorted = [...tracks].sort((a, b) => a.id - b.id)
    const genreCount: Record<string, number> = {}
    for (const t of sorted) genreCount[t.cg] = (genreCount[t.cg] || 0) + 1
    const genre = Object.entries(genreCount).sort((a, b) => b[1] - a[1])[0]?.[0] || ''
    const album: Album = {
      key,
      name: sorted[0].al || sorted[0].t,
      artist: sorted[0].ar,
      year: Math.max(...sorted.map((t) => t.y || 0)),
      art: sorted[0].art,
      tracks: sorted,
      genre,
      pop: sorted.reduce((s, t) => s + t.pop, 0) / sorted.length,
    }
    albums.push(album)
    albumMap.set(key, album)
  }

  // 按艺人预先分桶，避免在艺人循环里对全部专辑做一次 filter（O(艺人 × 专辑)）
  const albumsByArtist = new Map<string, Album[]>()
  for (const album of albums) {
    const list = albumsByArtist.get(album.artist)
    if (list) list.push(album)
    else albumsByArtist.set(album.artist, [album])
  }

  const artists: Artist[] = []
  const artistMap = new Map<string, Artist>()
  for (const [name, tracks] of artistBuckets) {
    const ownAlbums = (albumsByArtist.get(name) || []).sort((a, b) => b.year - a.year || b.pop - a.pop)
    const top = [...tracks].sort((a, b) => b.pop - a.pop).slice(0, 10)
    const genreCount: Record<string, number> = {}
    for (const t of tracks) genreCount[t.cg] = (genreCount[t.cg] || 0) + 1
    const genres = Object.entries(genreCount)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([g]) => g)
    const artist: Artist = {
      name,
      art: ownAlbums[0]?.art || tracks[0].art,
      tracks,
      albums: ownAlbums,
      top,
      genres,
      listeners: 8000 + (hashSeed('listeners:' + name) % 9000000),
    }
    artists.push(artist)
    artistMap.set(name, artist)
  }

  albums.sort((a, b) => b.pop - a.pop)
  artists.sort((a, b) => b.tracks.length - a.tracks.length)

  return { tracks: lib.tracks, byId, albums, artists, albumMap, artistMap }
}

// ── 搜索 ────────────────────────────────────────────────────────────

export interface GenreMatch {
  genre: string
  label: string
  count: number
  art: string
}

export interface SearchResults {
  tracks: Track[]
  albums: Album[]
  artists: Artist[]
  playlists: Playlist[]
  genres: GenreMatch[]
}

export function searchCatalog(cat: Catalog, q: string, playlists: Playlist[] = []): SearchResults {
  const term = q.trim().toLowerCase()
  if (!term) return { tracks: [], albums: [], artists: [], playlists: [], genres: [] }

  const scoreText = (text: string) => {
    const s = text.toLowerCase()
    if (s === term) return 3
    if (s.startsWith(term)) return 2
    if (s.includes(term)) return 1
    return 0
  }

  const tracks = cat.tracks
    .map((t) => ({
      t,
      s:
        Math.max(scoreText(t.t) * 1.2, scoreText(t.ar), scoreText(t.al) * 0.8, scoreText(t.cg) * 0.9) +
        t.pop * 0.25,
    }))
    .filter((x) => x.s > 0.3)
    .sort((a, b) => b.s - a.s)
    .slice(0, 60)
    .map((x) => x.t)

  const albums = cat.albums
    .map((a) => ({ a, s: Math.max(scoreText(a.name) * 1.2, scoreText(a.artist)) + a.pop * 0.2 }))
    .filter((x) => x.s > 0.3)
    .sort((a, b) => b.s - a.s)
    .slice(0, 16)
    .map((x) => x.a)

  const artists = cat.artists
    .map((a) => ({ a, s: scoreText(a.name) * 2 + Math.min(1, a.tracks.length / 20), hit: scoreText(a.name) > 0 }))
    .filter((x) => x.hit)
    .sort((a, b) => b.s - a.s)
    .slice(0, 12)
    .map((x) => x.a)

  const matchedPlaylists = playlists
    .map((p) => ({ p, s: Math.max(scoreText(p.name) * 1.5, scoreText(p.desc) * 0.6) }))
    .filter((x) => x.s > 0.5)
    .sort((a, b) => b.s - a.s)
    .slice(0, 12)
    .map((x) => x.p)

  // 流派：按归一化流派名匹配，命中后给出样本量与一张真实封面
  const genreBuckets = new Map<string, { count: number; art: string }>()
  for (const t of cat.tracks) {
    if (!t.cg) continue
    const cur = genreBuckets.get(t.cg)
    if (cur) cur.count++
    else genreBuckets.set(t.cg, { count: 1, art: t.art })
  }
  const genres: GenreMatch[] = [...genreBuckets.entries()]
    .filter(([genre]) => isSelectableGenre(genre))
    .map(([genre, v]) => ({ genre, label: genreLabel(genre), count: v.count, art: v.art }))
    .filter((g) => scoreText(g.genre) > 0 || scoreText(g.label) > 0)
    .sort((a, b) => b.count - a.count)
    .slice(0, 12)

  return { tracks, albums, artists, playlists: matchedPlaylists, genres }
}

// ── 榜单 / 推荐 ─────────────────────────────────────────────────────

export function trendingTracks(cat: Catalog, n = 50): Track[] {
  // 实时榜单曲目优先（名次越小越靠前），其余按主流度
  const sorted = [...cat.tracks].sort(
    (a, b) => (a.chart || 999) - (b.chart || 999) || b.pop - a.pop
  )
  const out: Track[] = []
  const perArtist = new Map<string, number>()
  for (const t of sorted) {
    const c = perArtist.get(t.ar) || 0
    if (c >= 2) continue
    perArtist.set(t.ar, c + 1)
    out.push(t)
    if (out.length >= n) break
  }
  return out
}

export function popularAlbums(cat: Catalog, n = 12): Album[] {
  return cat.albums.filter((a) => a.tracks.length >= 3).slice(0, n)
}

export function newReleaseAlbums(cat: Catalog, n = 12): Album[] {
  return [...cat.albums]
    .filter((a) => a.year >= 2024 && a.tracks.length >= 2)
    .sort((a, b) => b.year - a.year || b.pop - a.pop)
    .slice(0, n)
}

export interface DailyMix {
  id: string
  name: string
  genre: string
  desc: string
  art: string
  tracks: Track[]
}

export function dailyMixes(
  cat: Catalog,
  taste: TasteVector,
  ctx: ScoreContext,
  n = 4
): DailyMix[] {
  const dayKey = new Date().toISOString().slice(0, 10)
  const preferred = Object.entries(taste.genres)
    .sort((a, b) => b[1] - a[1])
    .map(([g]) => g)
  const fallback = ['华语流行', '流行', '电子', '嘻哈', '摇滚', '节奏布鲁斯', '爵士', '另类独立']
  const genres = [...preferred, ...fallback.filter((g) => !preferred.includes(g))].slice(0, n)

  const mixes: DailyMix[] = []
  for (const g of genres) {
    const pool = cat.tracks.filter((t) => t.cg === g)
    if (pool.length < 8) continue
    const items = recommend(pool, taste, {
      limit: 25,
      ctx: { ...ctx, seed: hashSeed(dayKey + g) },
      sharpness: 0.72,
    })
    if (items.length < 6) continue
    mixes.push({
      id: 'mix-' + g,
      name: `${genreLabel(g)} 每日推荐`,
      genre: g,
      desc: `根据口味每天更新 · ${dayKey.slice(5).replace('-', ' 月 ')} 日`,
      art: items[0].track.art,
      tracks: items.map((i) => i.track),
    })
  }
  return mixes
}

export function relatedArtists(cat: Catalog, artist: Artist, n = 8): Artist[] {
  const genres = new Set(artist.genres)
  return cat.artists
    .filter((a) => a.name !== artist.name && a.genres.some((g) => genres.has(g)))
    .map((a) => ({
      a,
      s: a.genres.filter((g) => genres.has(g)).length * 2 + Math.min(1, a.tracks.length / 15),
    }))
    .sort((x, y) => y.s - x.s)
    .slice(0, n)
    .map((x) => x.a)
}

export function formatListeners(n: number): string {
  if (n >= 10000) return (n / 10000).toFixed(1).replace(/\.0$/, '') + ' 万'
  return String(n)
}

export function formatTotal(ms: number): string {
  const min = Math.round(ms / 60000)
  if (min < 60) return `${min} 分钟`
  return `${Math.floor(min / 60)} 小时 ${min % 60} 分钟`
}
