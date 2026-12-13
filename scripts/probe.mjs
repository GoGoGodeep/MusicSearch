import puppeteer from 'puppeteer-core'
const EDGE='/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'
const B='http://localhost:3001'
const b=await puppeteer.launch({executablePath:EDGE,headless:'new',args:['--no-sandbox','--mute-audio'],defaultViewport:{width:1440,height:940}})
const p=await b.newPage()
const errs=[]
p.on('pageerror',e=>errs.push('ERR '+e.message))
p.on('console',m=>{if(m.type()==='error')errs.push('CON '+m.text().slice(0,120))})
await p.goto(B,{waitUntil:'domcontentloaded'})
await new Promise(r=>setTimeout(r,6000))
const info=await p.evaluate(()=>({
  text: document.body.innerText.slice(0,400).replace(/\n+/g,' | '),
  hasOnb: !!document.querySelector('.onb'),
  navItems: [...document.querySelectorAll('nav a, nav button, [class*=nav] button')].slice(0,14).map(n=>n.textContent.trim()).filter(Boolean),
  topClasses: [...new Set([...document.querySelectorAll('[class]')].map(e=>e.className).filter(c=>typeof c==='string')).values()].slice(0,25),
  hash: location.hash,
}))
console.log(JSON.stringify(info,null,1))
console.log('错误:',errs.slice(0,6))
await p.screenshot({path:'/tmp/n1.png'})
await b.close()
