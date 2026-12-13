// 回归：用户报告的 6 首导入失败曲目
const B = process.env.BASE || 'http://127.0.0.1:3000'
const TRACKS = [
  { t: '我不是神 , 我只是平凡却直拗爱着你的人', ar: '林宥嘉' },
  { t: '只愿一生爱一人', ar: '张学友' },
  { t: '明日坐标 (王者荣耀十周年版本主题曲)', ar: '林俊杰 & Honor of Kings' },
  { t: '想着你', ar: '郭顶' },
  { t: '山羊', ar: '王以太 & 艾热AIR' },
  { t: 'summer', ar: 'keshi' },
]
const res = await fetch(B + '/api/applemusic/match', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ tracks: TRACKS }),
  signal: AbortSignal.timeout(600000),
}).then((r) => r.json())
for (const r of res.results) {
  console.log(
    (r.track ? 'OK   ' : 'MISS ') +
      r.reason.padEnd(11) +
      `${r.t} | ${r.ar}` +
      (r.track ? `   ->   ${r.track.t} | ${r.track.ar} | ${r.track.al}` : '')
  )
}
console.log(`matched ${res.matched}/${res.total}`)
