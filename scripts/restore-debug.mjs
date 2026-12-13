import puppeteer from 'puppeteer-core'
const EDGE = '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'
const BASE = 'http://localhost:3000'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const lib = await (await fetch(BASE + '/api/library')).json()
const seeds = lib.tracks.filter(t=>t.ar.includes('周杰伦')).slice(0,4)
const userState = { playlists:[{id:'pl-dbg',name:'调试歌单',desc:'',tracks:seeds,createdAt:1,updatedAt:1}], savedAlbums:[],followed:[],downloads:[],history:[],settings:{theme:'dark',accent:'green',quality:'auto',autoplay:true,normalize:true,privateSession:false,dynamicBg:true,displayName:'调试',avatar:''} }
const profile = { version:2, taste:{e:.44,v:.52,a:.54,d:.56,spread:.29,genres:{华语流行:1},tags:{},regions:{tw:1},eras:{'2000':1},mainstream:.62,novelty:.58}, liked:seeds.map(t=>t.id),disliked:[],playCount:{},events:[],recent:[],likedTracks:seeds,onboarded:true,createdAt:Date.now()-86400000,updatedAt:Date.now(),seeds:{genres:['华语流行'],moods:[]} }
// API 注册并上传
const uname = 'dbg_' + Date.now().toString(36)
const reg = await (await fetch(BASE+'/api/auth/register',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:uname,password:'test123456'})})).json()
await fetch(BASE+'/api/userdata',{method:'PUT',headers:{'Content-Type':'application/json',Authorization:'Bearer '+reg.token},body:JSON.stringify({user:userState,profile})})
const browser = await puppeteer.launch({executablePath:EDGE,headless:'new',args:['--no-sandbox','--mute-audio'],defaultViewport:{width:1440,height:940}})
const page = await browser.newPage()
const errors = []
page.on('console',(m)=>{if(m.type()==='error')errors.push(m.text())})
page.on('pageerror',(e)=>errors.push('PAGEERR: '+e.message))
await page.goto(BASE+'/',{waitUntil:'domcontentloaded'})
await page.evaluate((u,p,t)=>{localStorage.setItem('echo.user.v1',JSON.stringify(u));localStorage.setItem('echo.profile.v2',JSON.stringify(p));localStorage.setItem('echo.auth.v1',JSON.stringify(t))},userState,profile,{token:reg.token,username:uname})
await page.reload({waitUntil:'domcontentloaded'})
await sleep(6000)
const s1 = await page.evaluate(()=>({hero:!!document.querySelector('.hero__title'),boot:document.querySelector('.boot')?.textContent||'',body:document.body.innerText.slice(0,200)}))
console.log('with local user:',JSON.stringify(s1))
await page.evaluate(()=>localStorage.removeItem('echo.user.v1'))
await page.reload({waitUntil:'domcontentloaded'})
await sleep(8000)
const s2 = await page.evaluate(()=>({hero:!!document.querySelector('.hero__title'),boot:document.querySelector('.boot')?.textContent||'',onboard:!!document.querySelector('.onboarding')||document.body.innerText.includes('开始')&&document.body.innerText.includes('口味'),body:document.body.innerText.slice(0,300),user:localStorage.getItem('echo.user.v1')?.slice(0,120)}))
console.log('after remove+reload:',JSON.stringify(s2))
console.log('errors:',errors.slice(0,6))
await browser.close()
