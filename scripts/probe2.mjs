import puppeteer from 'puppeteer-core'
const EDGE='/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'
const B='http://localhost:3001'
const b=await puppeteer.launch({executablePath:EDGE,headless:'new',args:['--no-sandbox','--mute-audio'],defaultViewport:{width:1440,height:940}})
const p=await b.newPage()
const errs=[]
p.on('pageerror',e=>errs.push('ERR '+e.message))
p.on('console',m=>{if(m.type()==='error')errs.push('CON '+m.text().slice(0,150))})
await p.goto(B,{waitUntil:'domcontentloaded'})
await p.waitForSelector('.onb__chip',{timeout:40000})
for(const n of ['华语流行','爵士','电子']){
  await p.evaluate(l=>{[...document.querySelectorAll('.onb__chip')].find(e=>e.textContent.trim()===l)?.click()},n)
}
await new Promise(r=>setTimeout(r,300))
await p.evaluate(()=>document.querySelector('.onb__foot .btn--primary')?.click())
await p.waitForSelector('.onb__moodcard',{timeout:8000})
await p.evaluate(()=>{const c=[...document.querySelectorAll('.onb__moodcard')];c[0]?.click()})
await new Promise(r=>setTimeout(r,300))
await p.evaluate(()=>{const bt=[...document.querySelectorAll('.onb__foot .btn--primary')];bt[bt.length-1]?.click()})
await new Promise(r=>setTimeout(r,3500))

const info=await p.evaluate(()=>({
  hash: location.hash,
  nav: [...document.querySelectorAll('nav a,nav button,[role=navigation] button')].map(n=>n.textContent.trim().replace(/\s+/g,' ')).filter(Boolean).slice(0,16),
  links: [...document.querySelectorAll('[data-nav],[data-route]')].map(n=>n.textContent.trim()).slice(0,10),
  headings: [...document.querySelectorAll('h1,h2')].map(n=>n.textContent.trim()).slice(0,8),
  classes: [...new Set([...document.querySelectorAll('#root > * , #root > * > *')].map(e=>typeof e.className==='string'?e.className:'').filter(Boolean))].slice(0,20),
  text: document.body.innerText.slice(0,260).replace(/\n+/g,' | ')
}))
console.log(JSON.stringify(info,null,1))
console.log('错误:',errs.slice(0,6))
await p.screenshot({path:'/tmp/n-home.png'})
await b.close()
