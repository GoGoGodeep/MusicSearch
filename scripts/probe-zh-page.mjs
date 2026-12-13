import puppeteer from 'puppeteer-core'
import * as OpenCC from 'opencc-js/t2cn'
const t2s = OpenCC.Converter({from:'t',to:'cn'})
const EDGE='/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'
const URL='https://echo-taste.app.workbuddy.host/?sharecode=RGRTB7J2KY'
const b=await puppeteer.launch({executablePath:EDGE,headless:'new',args:['--no-sandbox','--mute-audio'],defaultViewport:{width:1440,height:1200}})
const p=await b.newPage()
await p.goto(URL,{waitUntil:'domcontentloaded'})
await p.waitForSelector('.onb__chip',{timeout:45000})
await new Promise(r=>setTimeout(r,600))
for(const n of ['华语流行','爵士','电子']){
  await p.evaluate((label)=>{const el=[...document.querySelectorAll('.onb__chip')].find(e=>e.textContent.trim()===label); if(el) el.click()},n)
}
await new Promise(r=>setTimeout(r,300))
await p.evaluate(()=>document.querySelector('.onb__foot .btn--primary')?.click())
await p.waitForSelector('.onb__moodcard',{timeout:8000})
await p.evaluate(()=>{const c=[...document.querySelectorAll('.onb__moodcard')]; c[0]?.click(); c[6]?.click()})
await new Promise(r=>setTimeout(r,300))
await p.evaluate(()=>{const btns=[...document.querySelectorAll('.onb__foot .btn--primary')]; btns[btns.length-1]?.click()})
await p.waitForSelector('.hero__title',{timeout:40000})
await new Promise(r=>setTimeout(r,1500))
const text = await p.evaluate(()=>document.body.innerText)
await p.screenshot({path:'/tmp/echo-home-before.png',fullPage:false})
const lines = text.split('\n').map(s=>s.trim()).filter(Boolean)
const trad = lines.filter(l=>t2s(l)!==l)
console.log('总行数',lines.length,'含繁体行数',trad.length)
console.log('--- 繁体样本 ---')
console.log(trad.slice(0,25).join('\n'))
console.log('--- 纯英文行 ---')
console.log(lines.filter(l=>/^[A-Za-z0-9 ·\-_/&.'"]+$/.test(l)).slice(0,25).join('\n'))
await b.close()
