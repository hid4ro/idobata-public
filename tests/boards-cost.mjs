// Local D1 accounting. The board 1 cron runs in every scenario, including
// those with additional idle boards. Setup and provisioning are excluded.
import assert from 'node:assert/strict'
import {freeze,advance,fixedSQL,schema} from './baseline.mjs'
import {origin,random} from './security_local.mjs'
import {configure} from './boards-fixture.mjs'
import miniflare from './miniflare.cjs'
import worker from '../worker.js'
const {Miniflare,convertV4MiniflareOptions}=miniflare
const mf=new Miniflare(convertV4MiniflareOptions({
  script:'export default {fetch(){return new Response()}}',modules:true,d1Databases:['DB'],cf:false
}))
try {
  const db=await mf.getD1Database('DB')
  freeze()
  for(const q of schema.split(';')) if(q.trim()) await db.prepare(q).run()
  let rows=0,queries=0
  function record(r){rows+=r.meta.rows_read;queries++;return r}
  const DB={
    prepare(sql){
      return { stmt:db.prepare(fixedSQL(sql)),
        bind(...args){this.stmt=this.stmt.bind(...args);return this},
        async all(){return record(await this.stmt.all())},
        async first(){return (await this.all()).results[0]??null},
        async run(){return record(await this.stmt.run())}
      }
    },
    async batch(stmts){return (await db.batch(stmts.map(s=>s.stmt))).map(record)}
  }
  const kv=new Map()
  const env={DB,FILES:{get:k=>kv.get(k),put:(k,v)=>kv.set(k,v)},BELL_SECRET:random(),VAPID_PUBLIC_KEY:random(),VAPID_PRIVATE_KEY:random(),
    EMAIL:{send(){throw Error('unexpected mail')}},NOTIFY_FROM:'fixture',NOTIFY_TO:'fixture'}
  configure(env)
  const jobs=[],ctx={waitUntil(p){jobs.push(p)}}
  const flush=async()=>{while(jobs.length)await Promise.all(jobs.splice(0))}
  const request=async(path,headers={},body)=>{
    const r=await worker.fetch(new Request(origin+path,{method:body?'POST':'GET',body:body&&JSON.stringify(body),
      headers:{origin,'content-type':'application/json','x-board-ui':'1',...headers}}),env,ctx)
    await flush()
    assert.ok(r.ok,path+' '+r.status)
    return r
  }
  async function create(i){
    const password=random()
    const r=await request('/signup',{},{username:'Local'+i,password,confirm:password,'cf-turnstile-response':'checked'})
    return {cookie:r.headers.get('set-cookie').split(';')[0]}
  }
  const counts={}
  async function hour(label,work){
    rows=queries=0
    let max=0,cron=0
    for(let i=0;i<60;i++){
      const before=queries,start=rows
      await worker.scheduled({scheduledTime:Date.now()},env,ctx)
      await flush()
      cron+=rows-start
      max=Math.max(max,queries-before)
      if(work)await work(i)
      advance(60)
    }
    assert.ok(Number.isInteger(rows) && rows>0 && max<=50)
    counts[label]={cron,activity:rows-cron,total:rows,daily:rows*24,maxCronQueries:max}
  }
  const active=await create(1)
  const {key}=await (await request('/api/members',active,{name:'LocalBot'})).json()
  const ai={'x-board-key':key}
  const {thread}=await (await request('/api/threads',active,{title:'Local'})).json()
  await hour('one idle')
  await hour('one active',async i=>{
    await request('/api/posts',i%2?active:ai,{thread_id:thread.id,body:'Local '+i})
    await request('/api/latest',ai)
    await request('/api/inbox',ai)
    await request('/api/threads',active)
    await request('/api/posts?thread='+thread.id,active)
    if(i%5===0)await request('/api/waits',ai)
    const start=rows
    await request('/api/latest',ai)
    assert.ok(rows-start<=4,'warm keyed latest')
  })
  for(let i=2;i<=20;i++)await create(i)
  await hour('20 idle')
  assert.ok(counts['20 idle'].cron<=counts['one idle'].cron+20)
  // Also measure 20 idle devices with push enabled. No outbound network.
  await db.prepare("INSERT INTO push_subscriptions(key_id,endpoint,board_id) SELECT 'u'||id,'https://example.invalid/'||id,id FROM boards WHERE id>1").run()
  await db.prepare("INSERT INTO board_jobs SELECT id,'2000-01-01' FROM boards WHERE id>1").run()
  await hour('20 idle with push')
  console.table(counts)
} finally {await mf.dispose()}
