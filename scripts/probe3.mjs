import puppeteer from 'puppeteer-core'
const EDGE='/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'
const B='http://localhost:3001'
const b=await puppeteer.launch({executablePath:EDGE,headless:'new',args:['--no-sandbox','--mute-audio','--autoplay-policy=no-user-gesture-required'],defaultViewport:{width:1440,height:940}})
const p=await b.newPage()
const errs=[]
p.on('pageerror',e=>errs.push('ERR '+e.message))
p.on('console',m=>{if(m.type()==='error')errs.push('CON '+m.text().slice(0,140))})

// 完成引导
await p.goto(B,{waitUntil:'domcontentloaded'})
await p.waitForSelector('.onb__chip',{timeout:40000})
for(const n of ['华语流行','爵士','电子']){
  await p.evaluate(l=>{[...document.querySelectorAll('.onb__chip')].find(e=>e.textContent.trim()===l)?.click()},n)
}
await new Promise(r=>setTimeout(r,300))
await p.evaluate(()=>document.querySelector('.onb__foot .btn--primary')?.click())
await p.waitForSelector('.onb__moodcard',{timeout:8000})
await p.evaluate(()=>document.querySelector('.onb__moodcard')?.click())
await new Promise(r=>setTimeout(r,300))
await p.evaluate(()=>{const bt=[...document.querySelectorAll('.onb__foot .btn--primary')];bt[bt.length-1]?.click()})
await new Promise(r=>setTimeout(r,3000))

// 逐页
for(const r of ['home','search','discover','library','profile','settings']){
  await p.evaluate(h=>{location.hash='#/'+h},r)
  await new Promise(r=>setTimeout(r,1800))
  const s=await p.evaluate(()=>({
    hash:location.hash,
    h:[...document.querySelectorAll('h1,h2')].map(n=>n.textContent.trim()).slice(0,3),
    cards:document.querySelectorAll('[class*=card]').length,
    empty:!!document.querySelector('[class*=empty]')
  }))
  console.log(r,'→',JSON.stringify(s))
  await p.screenshot({path:`/tmp/n-${r}.png`})
}

// 播放测试
await p.evaluate(()=>{location.hash='#/home'})
await new Promise(r=>setTimeout(r,1500))
const clicked=await p.evaluate(()=>{
  const btn=document.querySelector('[class*=hero] button, [class*=play]')
  if(btn){btn.click();return btn.className}
  return null
})
await new Promise(r=>setTimeout(r,3500))
const play=await p.evaluate(()=>({
  nowTitle:document.querySelector('[class*=playerbar__title],[class*=playerbar] [class*=title]')?.textContent,
  paused:(()=>{const a=document.querySelector('audio');return a?a.paused:null})(),
  playingIcon:!!document.querySelector('[class*=playerbar] [class*=pause], [class*=playerbar] svg rect')
}))
console.log('播放:',JSON.stringify(play),'点击:',clicked)
await p.screenshot({path:'/tmp/n-playing.png'})

// 移动端
await p.setViewport({width:390,height:844,isMobile:true,hasTouch:true})
await new Promise(r=>setTimeout(r,1200))
await p.screenshot({path:'/tmp/n-mobile.png'})
console.log('错误:',errs.length?errs.slice(0,6):'无')
await b.close()
