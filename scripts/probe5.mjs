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
await p.screenshot({path:'/tmp/w-home.png'})

for(const r of ['playlists','persona','profile','settings']){
  await p.evaluate(h=>{location.hash='#/'+h},r)
  await new Promise(r=>setTimeout(r,1900))
  const s=await p.evaluate(()=>({
    hash:location.hash,
    title:document.querySelector('h1')?.textContent||document.querySelector('[class*=topbar]')?.textContent,
    cards:document.querySelectorAll('[class*=card],[class*=row],[class*=tile]').length,
    empty:document.body.innerText.includes('还没有')||document.body.innerText.includes('空空')
  }))
  console.log(r,'→',JSON.stringify(s))
  await p.screenshot({path:`/tmp/w-${r}.png`})
}

// 播放
await p.evaluate(()=>{location.hash='#/home'})
await new Promise(r=>setTimeout(r,1600))
await p.evaluate(()=>{const b=document.querySelector('[class*=tile__play]')||document.querySelector('[class*=hero] button');b?.click()})
await new Promise(r=>setTimeout(r,4000))
const play=await p.evaluate(()=>({
  title:document.querySelector('[class*=playerbar__title]')?.textContent,
  artist:document.querySelector('[class*=playerbar__artist]')?.textContent,
  playing:!!document.querySelector('[class*=playerbar] [class*=pause]'),
  panel:document.querySelector('[class*=panel]')?.innerText.slice(0,60)
}))
console.log('播放:',JSON.stringify(play))
await p.screenshot({path:'/tmp/w-playing.png'})

// 移动端
await p.setViewport({width:390,height:844,isMobile:true,hasTouch:true})
await new Promise(r=>setTimeout(r,1200))
await p.screenshot({path:'/tmp/w-mobile.png'})
console.log('错误:',errs.length?errs.slice(0,5):'无')
await b.close()
