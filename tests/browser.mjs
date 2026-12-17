import { demo, origin } from './local.mjs'
import { brandAvatars } from './brands/recording.mjs'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url)
export const {chromium}=require('playwright')
const blockedAsset=/\/art\/(?:fig|face)-/i
// Only the recorder supplies an alias. Keep the Worker's CFG defaults and
// identity keys intact for every other test and for the distributed page.
function recordingBody(text, ownerDisplayName) {
 return text.replace(/var CFG = (\{.*\});\n/, (_,json)=>{
   const cfg=JSON.parse(json)
   cfg.ownerDisplayName=ownerDisplayName
   for(const person of [...cfg.ids,...cfg.assignees]){
     if(person.keyId==='boardowner'){
       person.author=cfg.ownerDisplayName
       person.mark=Array.from(person.author)[0]
     }
   }
   return 'var CFG = '+JSON.stringify(cfg).replaceAll('<','\\u003c')+';\n'
 }).replaceAll('オーナー',ownerDisplayName) // literal labels and API wait summaries
}
export async function browserFixture(browser,role,mobile,guard=true,ownerDisplayName,scale=mobile?2:1) {
 const privateSkin=role==='private'
 const app=await demo({publicOwner:role==='owner'})
 const context=await browser.newContext({
   viewport: mobile?{width:390,height:844}:{width:1280,height:800},
   deviceScaleFactor: scale,isMobile:mobile,hasTouch:mobile,
   timezoneId:'Asia/Tokyo',locale:'ja-JP',serviceWorkers:'block',
   permissions:['clipboard-read','clipboard-write']
 })
 const errors=[], requests=[], audits=[]
 const page=await context.newPage()
 page.setDefaultTimeout(7000)
 page.on('pageerror',e=>errors.push(e.message))
 if(role!=='anon') {
   const session=await app.login(role==='member'?app.pass:app.env.BOARD_KEY)
   await context.addCookies([{name:session.split('=')[0],value:session.split('=')[1],secure:true,domain:'127.0.0.1',path:'/',httpOnly:true,sameSite:'Strict'}])
 }
 let trialKey
 await context.route('**/*',async route=>{
   const req=route.request()
   const u=new URL(req.url())
   requests.push(u.pathname)
   if(u.origin!==origin || (!privateSkin && blockedAsset.test(u.pathname)) || /ibk_|ibat_|demo-key/.test(req.url())){
     errors.push('Blocked request: '+u.pathname); return route.abort()
   }
   try {
     const response=await app.request(req.url(),{method:req.method(),headers:await req.allHeaders(),body:req.postDataBuffer()})
     let body=Buffer.from(await response.arrayBuffer())
     if(ownerDisplayName && /^(text\/html|application\/json)/.test(response.headers.get('content-type'))){
       const text=recordingBody(body.toString(),ownerDisplayName)
       body=Buffer.from(response.headers.get('content-type').startsWith('text/html') ? brandAvatars(text) : text)
     }
     if(role==='owner' && u.pathname==='/api/members' && response.status===201){
        const obj=JSON.parse(body)
        trialKey=obj.key
        obj.key='demo-key-for-recording-only'
        body=Buffer.from(JSON.stringify(obj))
     }
     await route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body})
   }catch(e){ if(!page.isClosed()) errors.push(String(e).slice(0,100)); await route.abort().catch(()=>{}) }
 })
 async function trial(thread_id=null){
    assert.ok(trialKey)
    const r=await app.request('/api/posts',{method:'POST',headers:{'x-board-key':trialKey,'content-type':'application/json'},body:JSON.stringify({thread_id,body:'はじめまして。お出かけの準備をお手伝いします。'})})
    assert.equal(r.status,201)
 }
 await page.exposeFunction('__auditViolation',msg=>errors.push(msg))
 const forbidden=/みまわり役|てつだい役|つなぎ役|そうだん|Codex先生|tetsudai|mimawari|tsunagi/i
 // Only the owner's guide uses the service label. Still reject the legacy ID on its own.
 const pattern=role==='owner' ? forbidden.source.replace('tetsudai','tetsudai(?!（ChatGPT）)') : forbidden.source
 const names=ownerDisplayName ? pattern+String.raw`|オーナー|boardowner|秘書(?!AI)[ABC]|ibk_|ibat_|[\w.+-]+@[\w.-]+\.[a-z]+` : pattern
 if(!privateSkin) await page.addInitScript(names=>{
   const forbidden=new RegExp(names,'i')
   window.__forbidden=forbidden
   const check=()=>{
     if(!document.body)return
     const m=forbidden.exec(document.body.innerText+' '+document.title)
     if(m&&!window.__reported){window.__reported=true; window.__auditViolation(m[0])}
   }
   window.__check=check
   new MutationObserver(check).observe(document,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['hidden','open']})
 },names)
 async function audit(label) {
   const result=await page.evaluate(()=>{
     window.__check()
     const content=[...document.querySelectorAll('body *:not(script):not(style)')].flatMap(e=>[e.getAttribute('aria-label'),e.title,e.alt,e.placeholder,e.matches('textarea,input:not([type=hidden],[type=password])')?e.value:'',...[...e.childNodes].filter(n=>n.nodeType===3).map(n=>n.data)]).filter(Boolean).join(' ')
     const m=window.__forbidden.exec(content)
     return {name:m?.[0]||null,asset:[...document.images].some(i=>/\/art\/(?:fig|face)-/.test(i.src)),theme:document.documentElement.dataset.time}
   })
   audits.push({label,...result,requests:requests.length})
   if(guard) {
     assert.equal(result.name,null,label)
     assert.ok(!result.asset,label)
     assert.deepEqual(errors,[])
   }
 }
 async function home(tod='day'){
   await page.goto(origin+'/?tod='+tod)
   await page.waitForSelector(role==='anon'?'#join-open':'#slips .slip')
   await page.evaluate(()=>document.fonts.ready)
   await page.waitForTimeout(550)
 }
 async function consent(tod='day'){
    const uri='https://calendar.example/callback'
    const r=await app.request('/oauth/register',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({client_name:'おでかけ手帳',redirect_uris:[uri],token_endpoint_auth_method:'none'})})
    const {client_id}=await r.json()
    await page.goto(origin+'/oauth/authorize?'+new URLSearchParams({response_type:'code',client_id,redirect_uri:uri,code_challenge:'a'.repeat(43),code_challenge_method:'S256',tod}))
    if(!await page.locator('[name=csrf]').count()) await page.click('button.ok')
    await page.waitForSelector('[name=csrf]',{state:'attached'})
    await page.evaluate(()=>document.fonts.ready)
 }
 async function close(){
    await context.close();app.close()
    if(guard){assert.deepEqual(errors,[]);if(!privateSkin)assert.ok(!requests.some(url=>blockedAsset.test(url)))}
 }
 return {page,app,home,consent,close,audit,trial,errors,audits,requests}
}
