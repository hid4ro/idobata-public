// A loopback-only HTTP bridge preserves Chromium's normal HTTP cache. Playwright
// routing disables that cache. Only the fixture's login and logout forms may POST.
import {createServer} from 'node:http'
import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {scratch as testDir} from './local.mjs'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {fixture,ui} from './security_local.mjs'
const scratch=mkdtempSync(join(testDir,'security-browser-'))
process.env.TMPDIR=scratch
const {chromium}=createRequire(import.meta.url)('playwright')
globalThis.fetch=async()=>{throw Error('outbound request')}
const baseline=process.argv.includes('--baseline')
const f=await fixture({before:baseline})
const withSW=false   // the old service worker lives only beside the private copy
const prior=null
let oldSW=withSW, staleIcon
let browser,base
const seen=[],errors=[]
const server=createServer(async(req,res)=>{
  try{
    const u=new URL(req.url,base)
    const form=req.method==='POST' && ['/login','/logout'].includes(u.pathname) && req.headers['sec-fetch-site']==='same-origin'
    if((req.method!=='GET'&&!form)||u.origin!==base||req.headers.host!==u.host){
      res.writeHead(403);res.end();return
    }
    seen.push(u.pathname)
    if(oldSW && u.pathname==='/upgrade-test'){
      res.writeHead(200,{'content-type':'text/html'});res.end('<title>local</title>');return
    }
    const app=oldSW && u.pathname==='/sw.js'?prior:f
    const chunks=[]
    if(form) for await(const chunk of req) chunks.push(chunk)
    let r=await app.request(u.pathname+u.search,{method:req.method,headers:req.headers,
      body:form?Buffer.concat(chunks):undefined})
    // v16.8：字のファイルを作り直したので、v15 の SW が先に取っておく字のファイル（v15 の名前）は今の版には無い。
    // v15 の頃のサーバーなら返せた物なので、古い SW の間だけ v15 の側から返す（本番でも古い SW は自分の箱に持っている）
    if(oldSW && r.status===404 && u.pathname.startsWith('/font/'))r=await prior.request(u.pathname+u.search,{method:req.method,headers:req.headers})
    if(oldSW && u.pathname===staleIcon)r.headers.set('cache-control','private, max-age=31536000, immutable')
    res.writeHead(r.status,Object.fromEntries(r.headers))
    res.end(Buffer.from(await r.arrayBuffer()))
  }catch(e){errors.push(e.message);res.end()}
})
try{
  const name="Test&'\"",mark="字<&'\"<sample-tag>\u2028\u2029end"
  const writer=ui(await f.login(f.pass))
  const file=await f.upload(writer,"a<&'\".txt")
  await f.api('/api/posts',writer,{body:mark,thread_id:2,files:[file.id]})
  const icon=(await f.api('/api/icon',{...f.owner,'content-type':'image/png'},
    Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64'),'raw','PUT')).url
  const guest=await f.add(name,{tier:'guest',threads:[1,2]})
  const g=await f.login(guest.key,name)
  const owner=await f.login(f.env.BOARD_KEY)
  const p=(await f.api('/api/posts?thread=2',writer)).posts[0]
  assert.equal(p.body,mark)
  assert.equal(p.files[0].filename,"a_&'_.txt")
  await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve))
  base='http://127.0.0.1:'+server.address().port
  browser=await chromium.launch({args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
    env:{...process.env,HOME:scratch,XDG_CACHE_HOME:scratch,XDG_CONFIG_HOME:scratch}})
  const ctx=await browser.newContext({serviceWorkers:withSW?'allow':'block'})
  const page=await ctx.newPage()
  page.on('pageerror',e=>errors.push(e.message))
  const set=async cookie=>{
    await ctx.clearCookies()
    if(cookie)await ctx.addCookies([{name:'__Host-idobata',value:cookie.split('=')[1],domain:'127.0.0.1',path:'/',secure:true,httpOnly:true,sameSite:'Strict'}])
  }
  await set(owner)
  staleIcon=withSW?icon.split('?')[0]:icon
  if(withSW){
    await page.goto(base+'/upgrade-test')
    await page.evaluate(async url=>{
      await navigator.serviceWorker.register('/sw.js')
      await navigator.serviceWorker.ready
      const r=await fetch(url)
      if(!r.ok)throw Error('legacy fixture')
      await (await caches.open('idobata-stale')).put(url,r)
    },staleIcon)
    await page.waitForFunction(()=>navigator.serviceWorker.controller)
    oldSW=false
    await page.evaluate(async()=>{
      const reg=await navigator.serviceWorker.ready
      const changed=new Promise(resolve=>navigator.serviceWorker.addEventListener('controllerchange',()=>resolve(),{once:true}))
      await reg.update()
      await changed
    })
    await page.waitForFunction(async()=>!await caches.has('idobata-stale'),null,{timeout:5000})
  }
  await page.goto(base+'/')
  await page.waitForFunction(()=>window.S?.viewer==='boardowner',null,{timeout:5000})
  assert.equal(await page.evaluate(()=>avSrc('boardowner')?.src),icon)
  const render=await page.evaluate(({p,name,mark})=>{
    const box=document.createElement('div')
    const old=window.BR
    try{
      window.BR={home:{plan:'free'},name}
      box.innerHTML=msgHtml({...p,author:name,author_id:'m5',kind:'ask',options:[mark]})+
        brCardHtml({d:'「{{name}}」'},{name:mark})
      return [box.querySelector('.txt').textContent===mark,box.querySelector('.nm').textContent===name,
        box.querySelector('.file').getAttribute('download')===p.files[0].filename,
        box.querySelector('.opt').dataset.opt===mark,box.querySelector('.scard p:last-child').textContent==='「'+mark+'」',
        box.querySelectorAll('sample-tag').length]
    }finally{window.BR=old}
  },{p,name,mark})
  assert.deepEqual(render,[true,true,true,true,true,0])
  console.log('Chromium',browser.version(),'post/name/download/option/guide text, unexpected nodes',render)
  const get=(url,cache='default')=>page.evaluate(async({url,cache})=>{
    const r=await fetch(url,{cache});await r.arrayBuffer();return r.status
  },{url,cache})
  const hits=path=>seen.filter(p=>p===path.split('?')[0]).length
  assert.equal(await get(icon),200)
  const art=await page.evaluate(()=>CFG.art['fig-tsunagi'])
  const fig=(await f.api('/api/figure',{...writer,'content-type':'image/png'},
    Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64'),'raw','PUT')).figure.a
  const poison=()=>page.evaluate(async urls=>{
    const c=await caches.open('old-mixed')
    for(const u of urls)await c.put(u,new Response('obsolete'))
  },[fig,icon,art,file.url])
  const clean=()=>page.evaluate(async()=>{
    for(const name of await caches.keys()){
      for(const r of await (await caches.open(name)).keys()){
        if(/^\/(icon|files|art|figure)\//.test(new URL(r.url).pathname))return false
      }
    }
    return true
  })
  const publicURLs=await page.evaluate(()=>[Object.values(CFG.art).find(p=>p.startsWith('/art/zabu-')),
    document.documentElement.innerHTML.match(/\/font\/[a-zA-Z0-9.-]+\.woff2/)[0],'/manifest.webmanifest','/icon-192.png'])
  const cached=async()=>{
    for(const u of publicURLs){
      assert.equal(await get(u),200)
      const n=hits(u)
      assert.equal(await get(u),200)
      assert.equal(hits(u),n,u)
    }
  }
  if(!baseline){
    await cached()
    for(const u of [icon,fig,art,file.url]){
      const n=hits(u)
      assert.equal(await get(u),200)
      assert.equal(await get(u),200)
      assert.ok(hits(u)>=n+2)
    }
    assert.ok(await clean())
    await poison()
  }
  const imageLoads=url=>page.evaluate(async url=>{
    const image=new Image()
    image.src=url
    document.body.appendChild(image)
    return image.decode().then(()=>true,()=>false)
  },url)
  assert.ok(await imageLoads(icon))
  const n=hits(icon)
  await f.call('/logout',{cookie:owner,origin:'http://127.0.0.1:8959'},{scope:'this'},'form')
  await set(null)
  const logout=[await get(icon),hits(icon)-n,await get(icon,'no-store')]
  if(!baseline){
    assert.equal(await imageLoads(icon),false)
    for(const url of [staleIcon,fig,art,file.url])assert.equal(await get(url),401,url)
    await page.goto(base+'/?logout=1')
    await page.waitForFunction(async()=>!(await (await caches.open('old-mixed')).keys()).length)
    assert.ok(await clean())
    await cached()
  }
  await set(g)
  assert.equal(await get(file.url),200)
  await f.api('/api/members/'+guest.member.id,f.owner,{remove_threads:[2]},'json','PATCH')
  const m=hits(file.url)
  const removed=[await get(file.url),hits(file.url)-m,await get(file.url,'no-store')]
  const viewer=await f.add('Lobby',{tier:'viewer',scope:'lobby'})
  await set(await f.login(viewer.key,'Lobby'))
  const switched=[await get(file.url),await get(file.url,'no-store')]
  console.log('logout, room removal (default, HTTP hits, forced), user switch (default, forced)',logout,removed,switched)
  if(!baseline){
    await set(writer.cookie)
    const change=opts=>f.api('/api/members/1',f.owner,opts,'json','PATCH')
    for(const family of [1,0,1]){
      await change({family})
      for(const u of [art,icon])assert.equal(await get(u),family?200:404)
    }
    assert.equal(await get(file.url),200)
    const other=(await f.api('/api/figure',{...f.owner,'content-type':'image/png'},
      Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64'),'raw','PUT')).figure.a
    assert.equal(await get(other),200)
    f.db.exec("UPDATE members SET tier='viewer',scope='lobby' WHERE id=1")
    for(const u of [art,icon])assert.equal(await get(u),404,u)
    assert.equal(await get(other),200)   // 2026-12-14 オーナー：全身の絵は見学にも全員分
    assert.equal(await get(file.url),403)
    assert.equal(await get(fig),200)
    await set(await f.login(f.env.BOARD_KEY))
    await page.goto(base+'/')
    await page.waitForFunction(()=>window.S?.viewer==='boardowner')
    await poison()
    await set(await f.login(viewer.key,'Lobby'))
    await page.goto(base+'/')
    await page.waitForFunction(id=>window.S?.viewer===id,viewer.member.key_id)
    for(const u of [art,icon,staleIcon])assert.equal(await get(u),404,u)
    assert.equal(await get(fig),200)   // 2026-12-14 オーナー：全身の絵は見学にも全員分
    assert.equal(await get(file.url),403)
    assert.ok(await clean())
    await cached()
    // Exercise actual redirects, cookie updates and the browser's navigation cache.
    const signedOut=async message=>{
      await page.waitForSelector('#login-name:focus',{timeout:5000})
      assert.equal(await page.locator('#key-err').textContent(),message)
      assert.equal(await page.locator('#app').count(),0)
      assert.equal(await page.evaluate(()=>typeof window.CFG),'undefined')
    }
    const submit=async (path,action)=>{
      const [r]=await Promise.all([page.waitForResponse(r=>r.url()===base+path && r.request().method()==='POST'),
        page.waitForNavigation(),action()])
      assert.equal(r.status(),303)
    }
    await set(null)
    await page.goto(base+'/')
    await signedOut('')
    // v16.21：ログイン画面は JS からフォームを送り（x-board-login: json）、成功した時だけ location.replace で移る（ログイン画面を履歴に残さない）
    const signin=async (password,ok)=>{
      await page.fill('#login-name','owner')
      await page.fill('#key',password)
      const [r]=await Promise.all([page.waitForResponse(r=>r.url()===base+'/login' && r.request().method()==='POST'),
        ...(ok?[page.waitForNavigation()]:[]),page.press('#key','Enter')])
      assert.equal(r.status(),ok?201:401)
    }
    await signin('incorrect',false)
    await page.waitForSelector('#key:focus',{timeout:5000})
    assert.equal(await page.locator('#key-err').textContent(),'名前か合言葉、または鍵が違うみたい')
    assert.equal(await page.locator('#app').count(),0)
    assert.equal(await page.evaluate(()=>typeof window.CFG),'undefined')
    assert.equal(await page.inputValue('#key'),'')
    await page.evaluate(async()=>{await (await caches.open('stale-login')).put('/',await fetch('/'))})
    await signin(f.env.BOARD_KEY,true)
    await page.waitForFunction(()=>window.CFG?.board && window.S?.viewer==='boardowner',null,{timeout:5000})
    await page.click('#me-btn')
    await submit('/logout',()=>page.click('form[action="/logout"] button[value="this"]'))
    await signedOut('ログアウトしたよ')
    assert.ok(await page.evaluate(async()=>!(await caches.match('/'))))
    if(withSW){
      await ctx.setOffline(true)
      const offline=await page.goto(base+'/')
      assert.equal(offline.status(),503)
      assert.equal(await offline.text(),readFileSync('build/src/offline.html','utf8'))
      await ctx.setOffline(false)
    }
    await page.goto(base+'/')
    await signedOut('')
    console.log('PASS wrong passphrase, stale login cache, login and logout redirects',withSW?'and offline fallback':'without SW')
    console.log('PASS',withSW?'old v15 SW + immutable cache':'without SW','protected repeat, logout, family, tier, switch and public caches')
  }
  assert.deepEqual(errors,[])
  assert.deepEqual([logout,removed,switched],process.argv.includes('--baseline')?
    [[200,0,401],[200,0,403],[200,403]]:[[401,1,401],[403,1,403],[403,403]])
}finally{
  await browser?.close()
  server.close()
  server.closeAllConnections()
  prior?.close()
  f.close()
  rmSync(scratch,{recursive:true,force:true})
}
