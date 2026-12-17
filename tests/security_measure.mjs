// Loopback only. Use a fresh, seeded SQLite database per Worker, local D1 for meta.rows_read.
import {fixture,ui} from './security_local.mjs'
import {createRequire} from 'node:module'
import {createServer} from 'node:http'
import assert from 'node:assert/strict'
const require=createRequire(import.meta.url)
const {chromium}=require('playwright')
const {Miniflare,convertV4MiniflareOptions}=require('./miniflare.cjs')
const median=a=>a.slice().sort((x,y)=>x-y)[Math.floor(a.length/2)]
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64')
function trackKV(f){
  let count=0
  for(const k of ['get','getWithMetadata']){
    const get=f.env.FILES[k]
    f.env.FILES[k]=(...args)=>{count++;return get(...args)}
  }
  return ()=>count
}
async function costs(before){
  const f=await fixture({before})
  const mf=new Miniflare(convertV4MiniflareOptions({script:'export default {fetch(){return new Response()}}',modules:true,d1Databases:['DB'],cf:false}))
  try{
    const db=await mf.getD1Database('DB')
    const schema=f.db.prepare("SELECT * FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%'").all()
    for(const {sql,type,name} of schema){
      await db.prepare(sql).run()
      if(type==='table')for(const row of f.db.prepare('SELECT * FROM '+name).all()){
        const values=Object.values(row)
        await db.prepare('INSERT INTO '+name+' VALUES ('+values.map(()=>'?')+')').bind(...values).run()
      }
    }
    let sql,reads
    const kv=trackKV(f)
    function record(r){sql++;reads+=r.meta.rows_read;return r}
    f.env.DB={prepare(query){
      return {stmt:db.prepare(query),bind(...args){this.stmt=this.stmt.bind(...args);return this},
        async all(){return record(await this.stmt.all())},async first(){return (await this.all()).results[0]??null},
        async run(){return record(await this.stmt.run())}}
    },async batch(xs){return (await db.batch(xs.map(x=>x.stmt))).map(record)}}
    async function measure(name,fn){
      reads=sql=0
      const start=kv(),r=await fn()
      console.log(before?'before':'after',name,'rows, sql, kv',reads,sql,kv()-start)
      return r
    }
    await measure('login-first',()=>f.login(f.pass))
    const cookie=await measure('login-repeat',()=>f.login(f.pass))
    for(const path of ['latest','latest','waits','threads','posts?thread=1']){
      await measure(path,()=>f.api('/api/'+path,path==='latest'?{}:{cookie}))
    }
    await measure('idle-cron',()=>f.cron())
    f.env.VAPID_PUBLIC_KEY=f.env.VAPID_PRIVATE_KEY='fixture'
    await f.cron()
    assert.ok(f.kv.has('sys:cron-marker'))
    await measure('idle-cron-warm-notify',()=>f.cron())
  }finally{f.close();await mf.dispose()}
}
async function pages(browser,before){
  const f=await fixture({before}), kv=trackKV(f)
  let hits=0,icons=0,files=0
  const server=createServer(async(req,res)=>{
    hits++
    if(req.url.startsWith('/icon/'))icons++
    if(req.url.startsWith('/files/'))files++
    const body=[]
    for await(const part of req)body.push(part)
    const r=await f.request(req.url,{method:req.method,headers:req.headers,body:body.length?Buffer.concat(body):undefined})
    res.writeHead(r.status,Object.fromEntries(r.headers))
    res.end(Buffer.from(await r.arrayBuffer()))
  })
  try{
    const cookie=await f.login(f.env.BOARD_KEY)
    const h=ui(cookie)
    const img={'content-type':'image/png',...h}
    await f.api('/api/icon',img,png,'raw','PUT')
    const file=(await f.api('/api/files',{...img,'x-file-name':'image.png'},png,'raw')).file
    await f.api('/api/posts',h,{thread_id:1,body:'fixture',files:[file.id]})
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
    const base='http://127.0.0.1:'+server.address().port
    for(const width of [390,1280])for(const room of [false,true]){
      const data=[[],[]]
      for(let i=0;i<5;i++){
        const ctx=await browser.newContext({viewport:{width,height:width===390?844:800},timezoneId:'Asia/Tokyo'})
        await ctx.addCookies([{name:'__Host-idobata',value:cookie.split('=')[1],domain:'127.0.0.1',path:'/',secure:true}])
        const page=await ctx.newPage()
        await page.addInitScript(room=>{
          const ready=()=>{
            const button=document.getElementById(room?'body':'home-bring')
            if(window.S?.viewer && S.postsKey===(room?'T1':'lobby') && button?.offsetWidth && !button.disabled && (!room||document.querySelector('#feed .txt'))){
              window.interactive=performance.now()
            }else requestAnimationFrame(ready)
          }
          requestAnimationFrame(ready)
        },room)
        for(const sample of data){
          const start=hits, k=kv(), a=icons, b=files
          await page.goto(base+(room?'/?go=T1':'/'))
          await page.waitForFunction(()=>window.interactive,null,{timeout:5000})
          await page.evaluate(async()=>{await navigator.serviceWorker.ready;await document.fonts.ready})
          await page.waitForLoadState('networkidle')
          assert.ok(await page.evaluate(()=>avSrc('boardowner')?.icon))
          sample.push([Math.round(await page.evaluate(()=>window.interactive)),hits-start,kv()-k,icons-a,files-b])
        }
        await ctx.close()
      }
      for(const sample of data)console.log(before?'before':'after',width,room?'T1':'home',sample===data[0]?'cold':'warm',
        [0,1,2,3,4].map(i=>median(sample.map(s=>s[i]))),JSON.stringify(sample))
    }
  }finally{server.close();server.closeAllConnections();f.close()}
}
const versions=process.argv.includes('--before')?[true]:process.argv.includes('--after')?[false]:[false]
for(const before of versions)await costs(before)
if(!process.argv.includes('--costs')){
  const browser=await chromium.launch({args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']})
  try{console.log(browser.version(),'ms, HTTP, KV reads, /icon/, /files/');for(const before of versions)await pages(browser,before)}finally{await browser.close()}
}
