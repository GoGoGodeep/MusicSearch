import puppeteer from 'puppeteer-core'
const EDGE='/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'
const b=await puppeteer.launch({executablePath:EDGE,headless:'new',args:['--no-sandbox','--mute-audio'],defaultViewport:{width:1440,height:1200}})
const p=await b.newPage()
await p.goto('http://localhost:3000/',{waitUntil:'domcontentloaded'})
await p.waitForSelector('.onb__chip',{timeout:45000})
await new Promise(r=>setTimeout(r,500))
for(const n of ['华语流行','粤语流行','日本流行']){
  await p.evaluate((label)=>{const el=[...document.querySelectorAll('.onb__chip')].find(e=>e.textContent.trim()===label); if(el) el.click()},n)
}
await new Promise(r=>setTimeout(r,300))
await p.evaluate(()=>document.querySelector('.onb__foot .btn--primary')?.click())
await p.waitForSelector('.onb__moodcard',{timeout:8000})
await p.evaluate(()=>{const c=[...document.querySelectorAll('.onb__moodcard')]; c[0]?.click()})
await new Promise(r=>setTimeout(r,300))
await p.evaluate(()=>{const btns=[...document.querySelectorAll('.onb__foot .btn--primary')]; btns[btns.length-1]?.click()})
await p.waitForSelector('.hero__title',{timeout:40000})
await new Promise(r=>setTimeout(r,1200))
const zh = await p.evaluate(()=>document.body.innerText.split('\n').map(s=>s.trim()).filter(s=>/[\u4e00-\u9fff]/.test(s)))
console.log('中文行样本:'); console.log(zh.slice(0,20).join('\n'))
await p.screenshot({path:'/tmp/echo-home-after.png'})
// 播放一首中文歌并看歌词
await p.evaluate(()=>{const row=[...document.querySelectorAll('.row')].find(r=>/[\u4e00-\u9fff]/.test(r.textContent||'')); row?.click()})
await new Promise(r=>setTimeout(r,2500))
await p.evaluate(()=>document.querySelector('.playerbar__now')?.click())
await new Promise(r=>setTimeout(r,4000))
const info = await p.evaluate(()=>({
  title: document.querySelector('.np__title')?.textContent,
  artist: document.querySelector('.np__artist')?.textContent,
  lyrics: [...document.querySelectorAll('.lyric')].slice(0,6).map(e=>e.textContent),
  state: document.querySelector('.lyrics__state')?.textContent?.trim()||''
}))
console.log('播放器:',JSON.stringify(info,null,1))
await p.screenshot({path:'/tmp/echo-player-zh.png'})
await b.close()
