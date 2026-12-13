import puppeteer from 'puppeteer-core'
const EDGE='/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'
const B=process.argv[2]||'http://localhost:3001'
const b=await puppeteer.launch({executablePath:EDGE,headless:'new',args:['--no-sandbox','--mute-audio','--autoplay-policy=no-user-gesture-required'],defaultViewport:{width:1440,height:940}})
const p=await b.newPage()
const errs=[]
p.on('pageerror',e=>errs.push('ERR '+e.message))
p.on('console',m=>{if(m.type()==='error')errs.push('CON '+m.text().slice(0,130))})
p.on('requestfailed',r=>{const u=r.url();if(!/analytics|jsdelivr/.test(u))errs.push('FAIL '+u.slice(0,60))})
await p.goto(B,{waitUntil:'domcontentloaded'})
await p.waitForSelector('.onb__chip',{timeout:50000})
const chips=await p.evaluate(()=>[...document.querySelectorAll('.onb__chip')].map(n=>n.textContent.trim()).slice(0,10))
console.log('冷启动流派:',JSON.stringify(chips))
for(const n of ['华语流行','爵士','电子']){
  await p.evaluate(l=>{[...document.querySelectorAll('.onb__chip')].find(e=>e.textContent.trim()===l)?.click()},n)
}
await new Promise(r=>setTimeout(r,300))
await p.evaluate(()=>document.querySelector('.onb__foot .btn--primary')?.click())
await p.waitForSelector('.onb__moodcard',{timeout:10000})
await p.evaluate(()=>document.querySelector('.onb__moodcard')?.click())
await new Promise(r=>setTimeout(r,300))
await p.evaluate(()=>{const bt=[...document.querySelectorAll('.onb__foot .btn--primary')];bt[bt.length-1]?.click()})
await new Promise(r=>setTimeout(r,4500))
const home=await p.evaluate(()=>({
  h1:document.querySelector('h1')?.textContent,
  nav:[...document.querySelectorAll('nav a,nav button')].map(n=>n.textContent.trim()).filter(Boolean).slice(0,8),
  songTitles:[...document.querySelectorAll('[class*=card__title],[class*=row__title]')].slice(0,5).map(n=>n.textContent.trim()),
}))
console.log('主页:',JSON.stringify(home,null,1))
for(const r of ['playlists','persona','profile','settings']){
  await p.evaluate(h=>{location.hash='#/'+h},r)
  await new Promise(r=>setTimeout(r,1700))
  const s=await p.evaluate(()=>({hash:location.hash,t:document.querySelector('h1')?.textContent?.slice(0,18),n:document.querySelectorAll('[class*=card],[class*=row]').length}))
  console.log(r,'→',JSON.stringify(s))
}
// 播放 + 队列
await p.evaluate(()=>{location.hash='#/home'})
await new Promise(r=>setTimeout(r,1400))
await p.evaluate(()=>{const x=document.querySelector('[class*=tile__play]')||document.querySelector('[class*=hero] button');x?.click()})
await new Promise(r=>setTimeout(r,4000))
const play=await p.evaluate(()=>({title:document.querySelector('[class*=playerbar__title]')?.textContent,playing:!!document.querySelector('[class*=playerbar] [class*=pause]')}))
console.log('播放:',JSON.stringify(play))
await p.evaluate(()=>{const q=[...document.querySelectorAll('button')].find(b=>/队列/.test(b.textContent));q?.click()})
await new Promise(r=>setTimeout(r,1200))
const queue=await p.evaluate(()=>({panel:document.body.innerText.includes('队列'),items:document.querySelectorAll('[class*=queue] [class*=row],[class*=queue] li').length}))
console.log('队列:',JSON.stringify(queue))
await p.screenshot({path:'/tmp/t-home.png'})
console.log('错误:',errs.length?errs.slice(0,5):'无')
await b.close()
