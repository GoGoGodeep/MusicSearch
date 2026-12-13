import puppeteer from 'puppeteer-core'
const URL='https://echo-taste.app.workbuddy.host/?sharecode=RGRTB7J2KY'
const browser=await puppeteer.launch({executablePath:'/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',headless:'new',args:['--no-sandbox','--mute-audio'],defaultViewport:{width:1440,height:900}})
const page=await browser.newPage()
const errs=[]
page.on('pageerror',e=>errs.push(e.message))
page.on('console',m=>{if(m.type()==='error')errs.push('console:'+m.text())})
await page.goto(URL,{waitUntil:'domcontentloaded'})
await page.waitForSelector('.onb__panel',{timeout:60000})
await page.evaluate(()=>{
  const now=Date.now()
  localStorage.setItem('echo.user.v1',JSON.stringify({playlists:[],savedAlbums:[],followed:[],downloads:[],history:[],blockedArtists:[],settings:{theme:'light',accent:'magenta',uiVersion:2,displayName:'Kefan',avatar:'',autoplay:true,dynamicBg:true,privateSession:false,normalize:true,quality:'auto'}}))
  localStorage.setItem('echo.profile.v2',JSON.stringify({version:2,taste:{e:0.46,v:0.56,a:0.48,d:0.58,spread:0.29,genres:{华语流行:1,爵士:0.7},tags:{},regions:{},eras:{},mainstream:0.6,novelty:0.54},liked:[],disliked:[],playCount:{},recent:[],likedTracks:[],events:[],onboarded:true,createdAt:now,updatedAt:now,seeds:{genres:['华语流行'],moods:['calm']}}))
})
await page.reload({waitUntil:'domcontentloaded'})
await page.waitForSelector('.welcome__title',{timeout:60000})
await new Promise(r=>setTimeout(r,1500))
const state=await page.evaluate(()=>({
  title:document.querySelector('.welcome__title')?.textContent,
  picks:document.querySelectorAll('.recocard').length,
  cards:document.querySelectorAll('.songcard').length,
  theme:document.documentElement.dataset.theme,
  accent:getComputedStyle(document.documentElement).getPropertyValue('--accent').trim(),
}))
await page.screenshot({path:'/Users/zhoukefan/Desktop/music-search/design-screenshots/v6/29-online-home.png'})
console.log(JSON.stringify({state,errs},null,2))
await browser.close()
