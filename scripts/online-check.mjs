import puppeteer from 'puppeteer-core'
const EDGE='/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'
const URL='https://echo-taste.app.workbuddy.host/?sharecode=RGRTB7J2KY'
const b=await puppeteer.launch({executablePath:EDGE,headless:'new',args:['--no-sandbox','--mute-audio'],defaultViewport:{width:1440,height:940}})
const p=await b.newPage()
const errs=[]
p.on('pageerror',e=>errs.push(e.message))
p.on('requestfailed',r=>{ const u=r.url(); if(!/analytics|jsdelivr/.test(u)) errs.push('FAIL '+u.slice(0,70)) })
await p.goto(URL,{waitUntil:'domcontentloaded'})
await p.waitForSelector('.onb__chip',{timeout:45000})
await new Promise(r=>setTimeout(r,700))
const step1=await p.evaluate(()=>({title:document.querySelector('.onb__title')?.textContent, chips:document.querySelectorAll('.onb__chip').length}))
console.log('冷启动:',JSON.stringify(step1))
await p.screenshot({path:'/tmp/onl-1.png'})

// 选三个流派
const names=['华语流行','爵士','电子']
for(const n of names){
  await p.evaluate((label)=>{
    const el=[...document.querySelectorAll('.onb__chip')].find(e=>e.textContent.trim()===label)
    if(el) el.click()
  },n)
}
await new Promise(r=>setTimeout(r,400))
await p.evaluate(()=>document.querySelector('.onb__foot .btn--primary')?.click())
await p.waitForSelector('.onb__moodcard',{timeout:8000})
await p.evaluate(()=>{
  const cards=[...document.querySelectorAll('.onb__moodcard')]
  cards[0]?.click(); cards[6]?.click()
})
await new Promise(r=>setTimeout(r,400))
await p.screenshot({path:'/tmp/onl-2.png'})
await p.evaluate(()=>{
  const btns=[...document.querySelectorAll('.onb__foot .btn--primary')]
  btns[btns.length-1]?.click()
})
await p.waitForSelector('.hero__title',{timeout:30000})
await new Promise(r=>setTimeout(r,1200))
const home=await p.evaluate(()=>({
  hero:document.querySelector('.hero__title')?.textContent,
  rows:document.querySelectorAll('.rows .row').length,
  persona:document.querySelector('.tastemini__name')?.textContent,
  genres:[...document.querySelectorAll('.rows .row .row__meta')].slice(0,6).map(n=>n.textContent.split('·')[1]?.trim())
}))
console.log('推荐页:',JSON.stringify(home,null,1))
await p.screenshot({path:'/tmp/onl-3.png'})

// 播一首
await p.click('.hero__actions .btn--primary')
await new Promise(r=>setTimeout(r,3000))
const play=await p.evaluate(()=>({
  bar:!document.querySelector('.player')?.classList.contains('player--empty'),
  title:document.querySelector('.player__title')?.textContent,
  playing:!!document.querySelector('.player__play svg rect')
}))
console.log('播放:',JSON.stringify(play))
console.log('错误:',errs.length?errs.slice(0,5):'无')
await b.close()
