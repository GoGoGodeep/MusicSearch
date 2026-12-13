import puppeteer from 'puppeteer-core'
const EDGE='/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'
const B=process.argv[2]||'http://localhost:3001'
const b=await puppeteer.launch({executablePath:EDGE,headless:'new',args:['--no-sandbox','--mute-audio'],defaultViewport:{width:1440,height:940}})
const p=await b.newPage()
const errs=[]
p.on('pageerror',e=>errs.push('ERR '+e.message))
p.on('console',m=>{if(m.type()==='error')errs.push('CON '+m.text().slice(0,120))})

const idbDump = async () => p.evaluate(async () => {
  return new Promise((res) => {
    const req = indexedDB.open('echo-local', 1)
    req.onerror = () => res(null)
    req.onsuccess = () => {
      const db = req.result
      if (!db.objectStoreNames.contains('kv')) return res({ keys: [] })
      const tx = db.transaction('kv','readonly')
      const all = tx.objectStore('kv').getAllKeys()
      all.onsuccess = () => res({ keys: all.result })
      all.onerror = () => res(null)
    }
  })
})

// 1. 完成引导
await p.goto(B,{waitUntil:'domcontentloaded'})
await p.waitForSelector('.onb__chip',{timeout:50000})
for(const n of ['华语流行','爵士']){
  await p.evaluate(l=>{[...document.querySelectorAll('.onb__chip')].find(e=>e.textContent.trim()===l)?.click()},n)
}
await new Promise(r=>setTimeout(r,300))
await p.evaluate(()=>document.querySelector('.onb__foot .btn--primary')?.click())
await p.waitForSelector('.onb__moodcard',{timeout:10000})
await p.evaluate(()=>document.querySelector('.onb__moodcard')?.click())
await new Promise(r=>setTimeout(r,300))
await p.evaluate(()=>{const bt=[...document.querySelectorAll('.onb__foot .btn--primary')];bt[bt.length-1]?.click()})
await new Promise(r=>setTimeout(r,4000))

// 2. 收藏一首歌
await p.evaluate(()=>{const b=document.querySelector('[class*=tile__play]');b?.click()})
await new Promise(r=>setTimeout(r,3500))
const likedBefore = await p.evaluate(()=>{
  const raw=JSON.parse(localStorage.getItem('echo.user.v1')||'{}')
  return {playlists:(raw.playlists||[]).length, settings: !!raw.settings}
})
console.log('初始 localStorage:',JSON.stringify(likedBefore))

// 3. IndexedDB 镜像
await new Promise(r=>setTimeout(r,1200))
console.log('IndexedDB keys:',JSON.stringify(await idbDump()))

// 4. 设置页存储行
await p.evaluate(()=>{location.hash='#/settings'})
await new Promise(r=>setTimeout(r,1800))
const settingRow = await p.evaluate(()=>{
  const el=[...document.querySelectorAll('.set-row')].find(r=>r.textContent.includes('本地自动保存'))
  return el?el.innerText.replace(/\n/g,' | '):null
})
console.log('设置页存储行:',settingRow)
await p.screenshot({path:'/tmp/p-settings.png'})

// 5. 关键：清空 localStorage，刷新，验证自动恢复
await p.evaluate(()=>localStorage.clear())
await p.reload({waitUntil:'domcontentloaded'})
await new Promise(r=>setTimeout(r,2200))
const restored = await p.evaluate(()=>{
  const raw=localStorage.getItem('echo.user.v1')
  return {
    hasLocal:!!raw,
    onboarded: !!localStorage.getItem('echo.profile.v2'),
    toast:document.body.innerText.includes('已从本地镜像恢复数据'),
    pageText:document.body.innerText.slice(0,60).replace(/\n+/g,' | ')
  }
})
console.log('清空后恢复:',JSON.stringify(restored))
await p.screenshot({path:'/tmp/p-restored.png'})
console.log('错误:',errs.length?errs.slice(0,5):'无')
await b.close()
