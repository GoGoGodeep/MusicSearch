import puppeteer from 'puppeteer-core'
const EDGE='/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'
const URL='https://echo-taste.app.workbuddy.host/?sharecode=RGRTB7J2KY'
const b=await puppeteer.launch({executablePath:EDGE,headless:'new',args:['--no-sandbox','--mute-audio','--autoplay-policy=no-user-gesture-required'],defaultViewport:{width:1440,height:940}})
const p=await b.newPage()
const errs=[]
p.on('pageerror',e=>errs.push('ERR '+e.message))
p.on('requestfailed',r=>{const u=r.url();if(!/analytics|jsdelivr/.test(u))errs.push('FAIL '+u.slice(0,60))})
p.on('console',m=>{if(m.type()==='error')errs.push('CON '+m.text().slice(0,120))})
await p.goto(URL,{waitUntil:'domcontentloaded'})
await p.waitForSelector('.onb__chip',{timeout:50000})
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
const home=await p.evaluate(()=>({h1:document.querySelector('h1')?.textContent,nav:[...document.querySelectorAll('nav a,nav button')].map(n=>n.textContent.trim()).filter(Boolean).slice(0,6)}))
console.log('线上主页:',JSON.stringify(home))
await p.evaluate(()=>{const b=document.querySelector('[class*=tile__play]')||document.querySelector('[class*=hero] button');b?.click()})
await new Promise(r=>setTimeout(r,4000))
const play=await p.evaluate(()=>({title:document.querySelector('[class*=playerbar__title]')?.textContent,playing:!!document.querySelector('[class*=playerbar] [class*=pause]')}))
console.log('播放:',JSON.stringify(play))
for(const r of ['playlists','persona','settings']){
  await p.evaluate(h=>{location.hash='#/'+h},r)
  await new Promise(r=>setTimeout(r,1700))
  const s=await p.evaluate(()=>({hash:location.hash,t:document.querySelector('h1')?.textContent}))
  console.log(r,'→',JSON.stringify(s))
}
await p.evaluate(()=>{location.hash='#/home'})
await new Promise(r=>setTimeout(r,1500))
await p.screenshot({path:'/tmp/final-online.png'})
console.log('错误:',errs.length?errs.slice(0,6):'无')
await b.close()
