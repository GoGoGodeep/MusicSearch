import puppeteer from 'puppeteer-core'
import fs from 'node:fs'
const OUT='/Users/zhoukefan/Desktop/music-search/design-screenshots/v6'
const browser = await puppeteer.launch({executablePath:'/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',headless:'new',args:['--no-sandbox','--mute-audio'],defaultViewport:{width:1440,height:900,deviceScaleFactor:1.5}})
const page = await browser.newPage()
const sleep=(ms)=>new Promise(r=>setTimeout(r,ms))
await page.goto('http://localhost:3000/',{waitUntil:'domcontentloaded'})
await page.evaluate(async ()=>{
  const lib=await (await fetch('/api/library')).json()
  const tracks=[...lib.tracks].sort((a,b)=>b.pop-a.pop)
  const byGenre=(g,n)=>lib.tracks.filter(t=>t.cg===g).slice(0,n)
  const liked=tracks.slice(0,14)
  const recent=[...byGenre('爵士',4),...byGenre('华语流行',4),...byGenre('电子',4)]
  const now=Date.now()
  const profile={version:2,taste:{e:0.46,v:0.56,a:0.48,d:0.58,spread:0.29,genres:{华语流行:1,爵士:0.74,电子:0.52},tags:{jazz:0.7,mandopop:0.9},regions:{tw:1},eras:{'2010':1},mainstream:0.6,novelty:0.54},liked:liked.map(t=>t.id),disliked:[],playCount:Object.fromEntries(tracks.slice(20,46).map((t,i)=>[t.id,2+(i%4)])),recent:recent.map(t=>t.id),likedTracks:liked,events:tracks.slice(20,60).map((t,i)=>({kind:i%5===0?'skip':'complete',trackId:t.id,ratio:0.9,at:now-(i%10)*86400000})),onboarded:true,createdAt:now-86400000*30,updatedAt:now-600000,seeds:{genres:['华语流行'],moods:['calm']}}
  const user={playlists:[{id:'pl-demo1',name:'深夜电台',desc:'夜晚独处的爵士',tracks:byGenre('爵士',9),createdAt:now,updatedAt:now},{id:'pl-demo2',name:'晨间通勤',desc:'轻快节奏',tracks:byGenre('华语流行',8),createdAt:now,updatedAt:now}],savedAlbums:[],followed:[],downloads:[],history:[],blockedArtists:[],settings:{theme:'light',accent:'magenta',quality:'auto',autoplay:true,normalize:true,privateSession:false,dynamicBg:true,displayName:'Kefan',avatar:'',uiVersion:2}}
  localStorage.setItem('echo.profile.v2',JSON.stringify(profile))
  localStorage.setItem('echo.user.v1',JSON.stringify(user))
},)
await page.reload({waitUntil:'domcontentloaded'})
await page.waitForSelector('.welcome__title')
await sleep(1200)
const targets=[['persona',['#/persona',[0,900]]],['dark',['#/home',[0,700]]]]
for (const [name,[hash,offsets]] of targets){
  await page.evaluate((h)=>{location.hash=h},hash); await sleep(900)
  if (name === 'dark') await page.evaluate(()=>{document.documentElement.dataset.theme='dark'})
  for (const y of offsets){
    await page.evaluate((yy)=>{document.querySelector('.main-scroll').scrollTo({top:yy})},y)
    await sleep(600)
    await page.screenshot({path:`${OUT}/scroll-${name}-${y}.png`})
    console.log('shot',name,y)
  }
}
await browser.close()
