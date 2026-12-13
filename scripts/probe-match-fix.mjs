/**
 * 验证「 - 版本后缀」归一修复：库里存在的歌，换个后缀写法应当仍能命中。
 * 打的是本机桥接（默认 3102，避免干扰用户正在用的 3101）。
 */
import fs from 'node:fs'

const PORT = Number(process.argv[2] || 3102)
const TOKEN = fs.readFileSync('data/bridge-token.txt', 'utf8').trim()
const BASE = `http://127.0.0.1:${PORT}`

const lib = JSON.parse(fs.readFileSync('data/library.json', 'utf8'))
const tracks = lib.tracks

// 取有专辑信息、曲名不含括号的样本，确保干扰最小
const sample = tracks
  .filter((t) => t.t && t.ar && !/[\(\[（【]/.test(t.t) && t.t.length > 3)
  .slice(0, 10)

const variants = {
  '原样': (t) => t.t,
  '连字符 Remastered': (t) => `${t.t} - Remastered 2011`,
  '连字符 Live': (t) => `${t.t} - Live`,
  '连字符 From 影视': (t) => `${t.t} - From "Some Movie"`,
  '括号 Deluxe': (t) => `${t.t} (Deluxe Edition)`,
}

const post = async (body) => {
  const res = await fetch(`${BASE}/api/applemusic/match`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(180000),
  })
  return res.json()
}

console.log(`样本 ${sample.length} 首 · 目标 ${BASE}\n`)

const summary = []
for (const [label, make] of Object.entries(variants)) {
  const tracksIn = sample.map((t) => ({ t: make(t), ar: t.ar, al: t.al, ms: t.ms }))
  const json = await post({ tracks: tracksIn })
  const results = json.results || []
  const hits = results.filter((r) => r.track).length
  const misses = results.filter((r) => !r.track)
  summary.push({ label, hits, total: results.length })
  console.log(`【${label}】命中 ${hits}/${results.length}`)
  for (const m of misses.slice(0, 3)) {
    console.log(`   未中: ${m.t} · ${m.ar} → ${m.reason}`)
  }
}

console.log('\n汇总')
for (const s of summary) {
  console.log(`  ${s.label.padEnd(18)} ${s.hits}/${s.total}  (${((s.hits / s.total) * 100).toFixed(0)}%)`)
}
