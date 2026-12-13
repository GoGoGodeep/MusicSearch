import fs from 'node:fs'
import { recommend, diversify, scoreTrack } from '../src/lib/engine'
import type { TasteVector, Track } from '../src/lib/types'

const lib = JSON.parse(fs.readFileSync('data/library.json', 'utf8'))
const tracks: Track[] = lib.tracks

const taste: TasteVector = {
  e: 0.44, v: 0.52, a: 0.54, d: 0.56, spread: 0.29,
  genres: { 华语流行: 1, 爵士: 0.72, 另类独立: 0.58, 电子: 0.4 },
  tags: { mandopop: 0.9, jazz: 0.7, indie: 0.6, lofi: 0.4 },
  regions: { tw: 1, us: 0.75, jp: 0.5 },
  eras: { '2010': 1, '2000': 0.85, '1990': 0.5 },
  mainstream: 0.62, novelty: 0.58,
}

const ctx = { playCount: {}, liked: new Set<number>(), disliked: new Set<number>(), recent: [], likedTracks: [] }

console.log('=== 各流派最高分 ===')
const byGenre = new Map<string, { score: number; title: string; parts: any }>()
for (const t of tracks) {
  const s = scoreTrack(t, taste, ctx)
  if (!s) continue
  const cur = byGenre.get(t.cg)
  if (!cur || s.score > cur.score) {
    byGenre.set(t.cg, { score: s.score, title: `${t.t} / ${t.ar}`, parts: s.parts })
  }
}
const ranked = [...byGenre.entries()].sort((a, b) => b[1].score - a[1].score)
for (const [g, v] of ranked.slice(0, 10)) {
  console.log(
    `  ${g.padEnd(8)} ${v.score.toFixed(3)}  mood=${v.parts.mood.toFixed(2)} genre=${v.parts.genre.toFixed(2)}  ${v.title}`
  )
}

console.log('\n=== recommend(limit=32) 输出流派序列 ===')
const rec = recommend(tracks, taste, { limit: 32, ctx, sharpness: 0.62 })
rec.forEach((r, i) => {
  console.log(
    `  ${String(i + 1).padStart(2)} ${(r.track.cg || '').padEnd(8)} ${r.score.toFixed(3)}  ${r.track.t.slice(0, 22).padEnd(24)} ${r.reason}`
  )
})
