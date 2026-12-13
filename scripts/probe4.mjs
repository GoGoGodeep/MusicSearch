import puppeteer from 'puppeteer-core'
const EDGE='/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'
const B='http://localhost:3001'
const b=await puppeteer.launch({executablePath:EDGE,headless:'new',args:['--no-sandbox','--mute-audio','--autoplay-policy=no-user-gesture-required'],defaultViewport:{width:1440,height:940}})
const p=await b.newPage()
const errs=[]
p.on('pageerror',e=>errs.push('ERR '+e.message))
p.on('console',m=>{if(m.type()==='error')errs.push('CON '+m.text().slice(0,140))})
await p.goto(B,{waitUntil:'domcontentloaded'})
await p.waitForSelector('.onb__chip',{timeout:45000})
for(const n of ['华语流行','爵士','电子']){
  await p.evaluate(l=>{[...document.querySelectorAll('.onb__chip')].find(e=>e.textContent.trim()===l)?.click()},n)
}
await new Promise(r=>setTimeout(r,300))
await p.evaluate(()=>document.querySelector('.onb__foot .btn--primary')?.click())
await p.waitForSelector('.onb__moodcard',{timeout:8000})
await p.evaluate(()=>document.querySelector('.onb__moodcard')?.click())
await new Promise(r=>setTimeout(r,300))
await p.evaluate(()=>{const bt=[...document.querySelectorAll('.onb__foot .btn--primary')];bt[bt.length-1]?.click()})
await new Promise(r=>setTimeout(r,4000))
const home=await p.evaluate(()=>({
  hash:location.hash,
  h1:document.querySelector('h1')?.textContent,
  nav:[...document.querySelectorAll('nav a,nav button')].map(n=>n.textContent.trim().replace(/\s+/g,' ')).filter(Boolean).slice(0,10),
  account:document.body.innerText.includes('登录')||document.body.innerText.includes('账号')
}))
console.log('主页:',JSON.stringify(home))
for(const r of ['search','discover','library','profile','settings']){
  await p.evaluate(h=>{location.hash='#/'+h},r)
  await new Promise(r=>setTimeout(r,1800))
  const s=await p.evaluate(()=>({h:[...document.querySelectorAll('h1,h2')].map(n=>n.textContent.trim()).slice(0,2),cards:document.querySelectorAll('[class*=card],[class*=row]').length}))
  console.log(r,'→',JSON.stringify(s))
  await p.screenshot({path:`/tmp/v3-${r}.png`})
}
await p.evaluate(()=>{location.hash='#/home'})
await new Promise(r=>setTimeout(r,1500))
await p.evaluate(()=>document.querySelector('[class*=tile__play]')?.click())
await new Promise(r=>setTimeout(r,3500))
const play=await p.evaluate(()=>({title:document.querySelector('[class*=playerbar__title]')?.textContent,playing:!!document.querySelector('[class*=playerbar] [class*=pause]')}))
console.log('播放:',JSON.stringify(play))
await p.screenshot({path:'/tmp/v3-playing.png'})
console.log('错误:',errs.length?errs.slice(0,5):'无')
await b.close()
