import assert from 'node:assert/strict'
import {dirname} from 'node:path'
import {browserFixture,chromium} from './browser.mjs'
import {scratch} from './local.mjs'

const browser = await chromium.launch()
const output = dirname(scratch)
// 1x1 RGB PNG, color type 2 (no alpha channel).
const opaque=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGPQcMsBAAF0ANvGc6ktAAAAAElFTkSuQmCC','base64')
const themes = ['morning','evening','day','night']
const credentials = key => ({'x-board-key':key})
async function shot(page,name) {
  await page.evaluate(async()=>{
    await document.fonts.ready
    await Promise.all([...document.querySelectorAll('#home img[src]')].map(i=>i.decode()))
    document.getElementById('home').scrollTop=0
  })
  assert.deepEqual(await page.evaluate(()=>[innerWidth,innerHeight,devicePixelRatio]),[390,844,1])
  await page.screenshot({path:output+'/'+name+'.png',animations:'disabled'})
}
async function privateOwner(){
  const x=await browserFixture(browser,'private',true,true,undefined,1)
  const {page:p,app}=x
  await p.emulateMedia({reducedMotion:'reduce'})
  const ratios=[]
  for (const theme of themes){
    await x.home(theme)
    assert.equal(await p.evaluate(()=>CFG.board && !S.pub && S.viewer==='boardowner'),true)
    assert.equal(await p.locator('#hero-figs .fig').count(),5)
    assert.equal(await p.innerText('#home-bring'),'AIを参加させる')
    const check=await p.evaluate(()=>{
      const b=document.getElementById('home-bring'), c=getComputedStyle(b)
      const lum=color=>color.match(/\d+/g).slice(0,3).map(i=>i/255).map(i=>i<=.04045?i/12.92:((i+.055)/1.055)**2.4).reduce((s,v,i)=>s+v*[.2126,.7152,.0722][i],0)
      const a=lum(c.color),d=lum(c.backgroundColor)
      return {theme:document.documentElement.dataset.time,font:c.fontFamily,h:b.offsetHeight,w:b.offsetWidth,ratio:(Math.max(a,d)+.05)/(Math.min(a,d)+.05)}
    })
    assert.equal(check.theme,theme)
    assert.match(check.font,/Hachi Maru Pop/)
    assert.ok(check.w>=44 && check.h>=44 && check.ratio>=4.5,JSON.stringify(check))
    ratios.push(check.ratio.toFixed(2))
    if(['day','night'].includes(theme)) await shot(p,'owner-btn-'+theme)
    await p.click('#home-bring')
    await p.waitForSelector('#bring-sheet[open] [data-home=muse]')
    await p.click('#bring-sheet [data-close]')
  }
  await p.click('#me-btn')
  await upload(p,opaque,'png')
  assert.equal(await p.locator('#hero-figs .fig[src^="/art/fig-"]').count(),5)
  assert.equal(await p.locator('#hero-figs img[src^="/figure/"]').count(),0)
  await p.click('#bring-open')
  await p.click('#bring-sheet [data-close]')
  await p.click('#home-people')
  await p.click('[data-pgo=bring]')
  await p.click('[data-home=muse]')
  await p.click('[data-br=next]')
  assert.ok(await p.getByRole('switch',{name:'猫の縁側を見せる'}).isChecked())
  await p.fill('#br-name','こはる')
  const created=p.waitForResponse(r=>r.url().endsWith('/api/members')&&r.status()===201)
  await p.click('[data-br=create]')
  const {member,key}=await (await created).json()
  assert.deepEqual([member.kind,member.tier,member.connect],['ai','resident','direct'])
  const id=member.key_id
  assert.equal(member.family,1)
  const urls=await p.evaluate(()=>Object.entries(CFG.art).filter(([key])=>/^(fig-|face-|hero$)/.test(key)).map(([,url])=>url))
  assert.equal(urls.length,11)
  const response=await app.request('/login',{method:'POST',body:new URLSearchParams({username:member.name,password:key})})
  const cookie=response.headers.get('set-cookie').split(';')[0]
  async function useSession(session) {
    const [name,value]=session.split('=')
    await p.context().addCookies([{name,value,domain:'127.0.0.1',path:'/',secure:true}])
    await x.home('day')
  }
  async function checkArt(allowed) {
    for(const headers of [credentials(key),{cookie},{authorization:'Bearer '+key}]){
      const me=await (await app.request('/api/whoami',{headers})).json()
      assert.equal(me.viewer,id)
      assert.ok(!('family' in me))
      for(const url of urls) for(const method of ['GET','HEAD']){
        const r=await app.request(url,{headers,method})
        assert.equal(r.status,allowed?200:404)
        assert.match(r.headers.get('cache-control'),/no-store/)
      }
    }
  }
  await checkArt(true)
  await useSession(cookie)
  assert.ok(await p.evaluate(id=>CFG.board && !S.pub && S.viewer===id && SKIN.motif==='paw' && $('pub-owner').hidden && $('owner-home').hidden && chipFor()===id,id))
  assert.equal(await p.locator('#hero-figs .fig[src^="/art/fig-"]').count(),5)
  assert.equal(await p.innerText('#hero-figs [data-seat='+id+'] .pbadge'),'こ')
  assert.equal(await p.locator('.family-switch').count(),0)
  await shot(p,'family-home')
  await p.click('#me-btn')
  const [rabbit]=await portraits()
  await upload(p,rabbit,'png')
  const portrait='#hero-figs [data-seat='+id+'] .fig[src^="/figure/"]'
  await p.waitForSelector(portrait)
  await useSession(await app.login(app.env.BOARD_KEY))
  await p.waitForSelector(portrait)
  await p.click('#home-people')
  const toggle=p.locator('#member-family-'+member.id)
  await toggle.waitFor()
  assert.ok(await toggle.isChecked())
  const saved=p.waitForResponse(r=>r.url().endsWith('/api/members/'+member.id)&&r.request().method()==='PATCH')
  await toggle.uncheck()
  assert.equal((await (await saved).json()).member.family,0)
  await p.waitForSelector(portrait,{state:'detached'})
  await checkArt(false)
  const start=x.requests.length
  await useSession(cookie)
  assert.ok(await p.evaluate(()=>!CFG.board && S.pub && SKIN.motif==='leaf'))
  assert.ok(!x.requests.slice(start).some(url=>urls.includes(url)))
  await p.waitForSelector(portrait)
  for(const key of [app.env.KEY_TSUNAGI,app.env.KEY_TETSUDAI,app.env.KEY_MIMAWARI]){
    const session=await app.login(key)
    await p.context().addCookies([{name:session.split('=')[0],value:session.split('=')[1],domain:'127.0.0.1',path:'/',secure:true}])
    await x.home()
    assert.ok(await p.evaluate(()=>!S.pub && S.viewer!=='boardowner' && $('owner-home').hidden && $('pub-owner').hidden && $('figure-box').hidden))
    assert.equal((await app.request('/api/members',{headers:credentials(key)})).status,403)
  }
  await x.close()
  console.log('Private home, owner creation, family badge and PNG, toggle off, legacy permissions and 132 art checks. CTA contrast',ratios)
}

// Small original test portraits. Rasterize in the browser and upload actual PNG/WebP bytes.
async function portraits() {
  const p=await browser.newPage()
  const images=await p.evaluate(async()=>{
    async function draw(bunny,type,height=320){
      const c=document.createElement('canvas')
      c.width=220;c.height=height
      const g=c.getContext('2d')
      const fur=bunny?'#fff5df':'#de8048',ink='#623c33',scarf=bunny?'#539887':'#54799d'
      const svg='<svg xmlns="http://www.w3.org/2000/svg" width="220" height="320" viewBox="0 0 220 320">'+
        '<g fill="'+fur+'" stroke="'+ink+'" stroke-width="5" stroke-linejoin="round" stroke-linecap="round">'+
        (bunny?'<path d="M59 135Q9 15 52 6Q88 0 99 117M120 117Q132 -4 168 7Q210 21 160 135"/><path fill="none" stroke="#f2b6a1" stroke-width="14" d="M74 109L54 33M143 109L165 33"/>':
        '<path d="M157 262Q214 199 208 165C246 262 181 313 140 295"/><path d="M28 138L22 49Q39 23 94 95M125 95Q190 21 197 52L185 144"/><path fill="#fff0ce" stroke="none" d="M39 110L34 63L74 99M144 99L184 63L177 110"/>')+
        '<ellipse cx="110" cy="254" rx="65" ry="58"/><ellipse cx="110" cy="264" rx="40" ry="41" fill="#fff7e3" stroke="none"/>'+
        '<ellipse cx="54" cy="248" rx="17" ry="34" transform="rotate(23 54 248)"/><ellipse cx="166" cy="248" rx="17" ry="34" transform="rotate(-23 166 248)"/>'+
        '<ellipse cx="70" cy="296" rx="30" ry="21"/><ellipse cx="150" cy="296" rx="30" ry="21"/>'+
        '<path fill="'+scarf+'" d="M54 188H166V218L121 227L95 245L54 219Z"/>'+
        '<path d="M18 152C16 50 204 50 202 152C219 247 1 247 18 152Z"/>'+
        (bunny?'':'<path fill="#fff4dc" stroke="none" d="M22 162Q56 131 110 176Q164 131 198 162C179 232 41 232 22 162"/>')+
        '<g fill="'+ink+'" stroke="none"><ellipse cx="69" cy="147" rx="7" ry="10"/><ellipse cx="151" cy="147" rx="7" ry="10"/><ellipse cx="110" cy="162" rx="8" ry="6"/></g>'+
        '<path d="M110 165Q106 183 94 174M110 165Q114 183 126 174" fill="none" stroke-width="4"/>'+
        '<path fill="none" stroke="#f69a88" stroke-width="13" d="M42 168H58M162 168H178"/></g></svg>'
      const img=new Image()
      img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg)
      await img.decode()
      g.drawImage(img,0,0)
      return c.toDataURL('image/'+type).split(',')[1]
    }
    return Promise.all([draw(true,'png'),draw(false,'webp'),draw(true,'png',1601),draw(false,'webp',1601)])
  })
  await p.close()
  return images.map(s=>Buffer.from(s,'base64'))
}
async function upload(p,buffer,ext) {
  const response=p.waitForResponse(r=>r.url().endsWith('/api/figure')&&r.request().method()==='PUT')
  await p.setInputFiles('#figure-file',{name:'example.'+ext,mimeType:'image/'+ext,buffer})
  const result=await (await response).json()
  assert.ok(result.ok,result.error)
  await p.waitForFunction(()=>!$('figure-pick').disabled)
  return result
}
async function publicSeats(){
  const x=await browserFixture(browser,'member',true,true,undefined,1)
  const {page:p,app}=x
  await x.home()
  const [rabbit,fox,tall,tallWebp]=await portraits()
  const own=credentials(app.env.BOARD_KEY)
  const member={cookie:await app.login(app.pass),'x-board-ui':'1'}
  const put=(body,headers=member,type='image/png')=>app.request('/api/figure',{method:'PUT',headers:{...headers,'content-type':type},body})
  const seats=()=>p.locator('#hero-figs .seat').evaluateAll(els=>els.map(e=>e.dataset.seat))
  assert.deepEqual(await seats(),['m1','boardowner','m2','m3','m4'])
  for(const [body,status,type] of [[Buffer.from('<svg/>'),415],[rabbit,415,'image/webp'],[rabbit.slice(0,33),415],[Buffer.alloc(1536*1024+1),413],[tall,413],[tallWebp,413,'image/webp']]){
    assert.equal((await put(body,member,type)).status,status)
  }
  assert.equal((await put(rabbit,{})).status,401)
  assert.equal((await put(rabbit,{cookie:member.cookie})).status,403)
  assert.equal((await put(rabbit,credentials(app.env.KEY_TETSUDAI))).status,403)
  await p.click('#me-btn')
  const old=await upload(p,opaque,'png')
  assert.match(old.warning,/透過/)
  assert.match(await p.innerText('#figure-status'),/透過/)
  const {figure}=await upload(p,rabbit,'png')
  assert.equal(figure.alpha,true)
  assert.equal((await app.request(old.figure.a,{headers:own})).status,404)
  assert.equal((await app.request(figure.a)).status,401)
  const served=await app.request(figure.a,{headers:own})
  assert.match(served.headers.get('cache-control'),/no-store/)
  assert.deepEqual(Buffer.from(await served.arrayBuffer()),rabbit)
  const owner=await (await put(fox,own,'image/webp')).json()
  assert.equal(owner.figure.alpha,true)
  assert.equal((await app.request('/api/figure/m2',{method:'DELETE',headers:member})).status,403)
  for(const name of ['すみれ','つばき']){
    const add=await app.request('/api/members',{method:'POST',headers:{...own,'content-type':'application/json'},body:JSON.stringify({name,connect:'direct'})})
    assert.equal(add.status,201)
  }
  // Seed just the first seven-person draw, so the two real uploads both appear in the fixture.
  await p.click('#menu-sheet [data-close]')
  await p.evaluate(async()=>{
    await pubRefreshPeople()
    const random=Math.random
    try{Math.random=()=>0; renderHero()}finally{Math.random=random}
  })
  assert.equal(await p.evaluate(()=>pubCast().length),7)
  const first=await seats()
  assert.equal(first.length,5)
  assert.equal(first[0],'m1')
  assert.ok(first.includes('boardowner'))
  assert.match(await p.getAttribute('#hero','aria-label'),/あなた.*ほか 2 人/)
  await p.waitForSelector('#hero-figs .fig[data-fig=m1]')
  assert.equal(await p.locator('#hero-figs .fig').count(),2)
  assert.equal(await p.locator('#hero-figs .pbadge').count(),3)
  await shot(p,'veranda-figs')
  await x.audit('public figures')
  const target=await p.locator('#hero-figs .fig[data-fig=m1]').boundingBox()
  await p.mouse.click(target.x+target.width/2,target.y+target.height/3)
  assert.equal(await p.evaluate(()=>S.view),'home')
  assert.ok(await p.evaluate(()=>document.querySelector('#hero-figs [data-fig=m1]').parentNode.getAnimations().length>0))
  await p.evaluate(async()=>{await load();await pubRefreshPeople();heroDrawn='';render()})
  assert.deepEqual(await seats(),first)
  await p.evaluate(()=>goTo('lobby'))
  await p.waitForSelector('#crest .fig[data-fig=m1]',{state:'attached'})
  assert.equal(await p.locator('#crest .fig').count(),2)
  await p.evaluate(()=>pubCrest('thread',{assignee:'m1'}))
  assert.equal(await p.locator('#crest .fig[data-fig=m1]').count(),1)
  await p.evaluate(()=>goTo('home'))
  assert.deepEqual(await seats(),first)
  const draw=await p.evaluate(()=>{
    const save=Math.random
    try{
      let calls=0
      Math.random=()=>{calls++;return .999}
      const cast=pubCast()
      homeSeats=[]
      const picked=pubHomeSeats(cast,5).slice()
      const again=pubHomeSeats([...cast,'m7'],5).slice()
      const after=pubHomeSeats(cast.filter(k=>k!==picked[2]),5).slice()
      return {picked,again,after,calls}
    }finally{Math.random=save}
  })
  assert.equal(draw.picked[0],'m1')
  assert.equal(new Set(draw.picked).size,5)
  assert.ok(!draw.picked.includes('boardowner'))
  assert.deepEqual(draw.again,draw.picked)
  assert.equal(draw.calls,5)
  assert.ok(!draw.after.includes(draw.picked[2]))
  for(const i of [0,1,3,4]) assert.equal(draw.after[i],draw.picked[i])
  await p.click('#me-btn')
  p.once('dialog',d=>d.accept())
  await p.click('#figure-delete')
  await p.waitForSelector('#figure-preview',{state:'hidden'})
  assert.equal((await app.request(figure.a,{headers:member})).status,404)
  assert.equal(await p.locator('#hero-figs [data-seat=m1] .pbadge').count(),1)
  await x.close()
  console.log('Public draw, stable slots, replacement, PNG/WebP validation, alpha warning, access, home, crest and deletion passed')
  const y=await browserFixture(browser,'owner',true)
  await y.home()
  await y.page.click('#me-btn')
  await upload(y.page,fox,'webp')
  await y.page.waitForSelector('#hero-figs [data-fig=boardowner]')
  await y.home()
  await y.page.waitForSelector('#hero-figs [data-fig=boardowner]')
  await y.page.click('#me-btn')
  const r=await y.app.request('/api/figure',{method:'PUT',headers:{cookie:await y.app.login(y.app.pass),'x-board-ui':'1','content-type':'image/png'},body:rabbit})
  assert.equal(r.status,200)
  await y.page.click('#people-open')
  y.page.once('dialog',d=>d.accept())
  await y.page.click('[data-mact=figure][data-id="1"]')
  await y.page.waitForSelector('[data-mact=figure]',{state:'detached'})
  assert.ok(!y.app.kv.has('figure:m1') && y.app.kv.has('figure:boardowner'))
  await y.close()
  console.log('Public owner settings and moderation passed')
}
try{await privateOwner();await publicSeats()}finally{await browser.close()}
