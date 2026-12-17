// Local D1 reports SQLite rows_read on .all(), .run() and each batch result.
import assert from 'node:assert/strict'
import {advance, compare, fixedSQL, freeze, instant, schema} from './baseline.mjs'
import miniflare from './miniflare.cjs'

const {Miniflare,convertV4MiniflareOptions}=miniflare
const mf=new Miniflare(convertV4MiniflareOptions({
  script:'export default {fetch(){return new Response()}}', modules:true, d1Databases:['DB'], cf:false
}))
const results={}
let count
const failures=[]
const saveError=console.error
try {
  const db=await mf.getD1Database('DB')
  freeze()
  for(const stmt of fixedSQL(schema).split(';').filter(s=>s.trim())) await db.prepare(stmt).run()
  const seq=n=>'WITH RECURSIVE seq(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM seq WHERE i<'+n+') '
  await db.prepare(seq(60)+`INSERT INTO threads(title,created_by,status)
    SELECT '室'||i,'tetsudai',json_extract('["new","planning","doing","checking","asking","done"]','$['||(i%6)||']') FROM seq`).run()
  await db.prepare(seq(1000)+`INSERT INTO posts(author,author_key,thread_id,body,addressed_to,notified_at)
    SELECT '合成','tetsudai',nullif(i%61,0),'文'||i,CASE WHEN i%13=0 THEN 'オーナー' END,? FROM seq`).bind(instant).run()
  await db.prepare("INSERT INTO post_reactions(post_id,key_id,kind) SELECT id,'boardowner','done' FROM posts WHERE id%20=0").run()
  function track(r) {
    const rows=r.meta.rows_read
    assert.ok(Number.isInteger(rows))
    count.rows_read+=rows
    count.sql++
    return r
  }
  const DB={
    prepare(sql) {
      return {
        stmt:db.prepare(fixedSQL(sql)),
        bind(...args){this.stmt=this.stmt.bind(...args);return this},
        async all(){return track(await this.stmt.all())},
        async first(){return (await this.all()).results[0]??null},
        async run(){return track(await this.stmt.run())}
      }
    },
    async batch(stmts){return (await db.batch(stmts.map(s=>s.stmt))).map(track)}
  }
  const kv=new Map()
  const FILES={
    async get(k){count.kv_get++; return kv.get(k)??null},
    async put(k,v){count.kv_put++; kv.set(k,v)},
    async delete(k){count.kv_delete++; kv.delete(k)}
  }
  const env={DB,FILES,BOARD_KEY:'test-only',BELL_SECRET:'test-only',VAPID_PUBLIC_KEY:'test-only',
    VAPID_PRIVATE_KEY:'test-only',NOTIFY_FROM:'fixture',NOTIFY_TO:'fixture',EMAIL:{send(){failures.push('mail')}}}
  console.error=(...args)=>{
    if(String(args[0]).startsWith('idobata-board')) failures.push(args.join(' '))
    else saveError(...args)
  }
  // Check the anonymous document separately so the existing cost series stays comparable.
  const entry=(await import('../worker.js?cost=login')).default
  count={rows_read:0,sql:0,kv_get:0,kv_put:0,kv_delete:0}
  const jobs=[]
  const login=await entry.fetch(new Request('https://fixture.test/'),env,{waitUntil(p){jobs.push(p)}})
  assert.equal(login.status,200)
  while(jobs.length) await Promise.all(jobs.splice(0))
  assert.deepEqual(count,{rows_read:0,sql:0,kv_get:0,kv_put:0,kv_delete:0})
  console.log('Anonymous GET /',count)
  for(const path of ['latest','waits','threads','cron']) {
    const worker=(await import('../worker.js?cost='+path)).default
    const jobs=[],ctx={waitUntil(p){jobs.push(p)}}
    const steps=path==='cron'?[0,60]:path==='latest'?[0,1,10,1,18]:[0,1,3]
    let seconds=0
    for(const step of steps) {
      seconds+=step
      advance(step)
      count={rows_read:0,sql:0,kv_get:0,kv_put:0,kv_delete:0}
      if(path==='cron') {
        await worker.scheduled({scheduledTime:Date.now()},env,ctx)
      } else {
        const headers=path==='latest'?{}:{'x-board-key':env.BOARD_KEY}
        const res=await worker.fetch(new Request('https://fixture.test/api/'+path,{headers}),env,ctx)
        assert.equal(res.status,200)
        const body=await res.json()
        if(path==='latest') assert.equal(body.latest_id,1000)
        else assert.ok(body.waits_total>0)
        if(path==='threads') assert.equal(body.threads.length,60)
      }
      while(jobs.length) await Promise.all(jobs.splice(0))
      assert.deepEqual(failures,[])
      results[path+' +'+seconds+'s']=count
    }
  }
  assert.equal(results['cron +60s'].kv_put,0)
  assert.equal(results['latest +1s'].rows_read,0)
  console.table(results)
  compare('cost',{instant,posts:1000,threads:60,reactions:50,results})
} finally {
  console.error=saveError
  await mf.dispose()
}
