// Exercise the generated handler with local D1. Count SQLite rows_read, not result rows.
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import worker from '../worker.js'
const { Miniflare, convertV4MiniflareOptions } = createRequire(import.meta.url)('./miniflare.cjs')
const mf = new Miniflare(convertV4MiniflareOptions({script:'export default {fetch(){return new Response()}}',modules:true,d1Databases:['DB'],cf:false}))
const now = Date.now
try {
  const db = await mf.getD1Database('DB')
  const schema = readFileSync(new URL('schema.sql', import.meta.url),'utf8').replace(/--.*$/gm,'').replace(/\s+/g,' ')
  for (const stmt of schema.split(';').filter(s=>s.trim())) await db.prepare(stmt).run()
  const states = ['new','planning','doing','checking','asking','done']
  const at = '2026-12-14T00:00:00Z'
  let time = Date.parse(at), reads, queries
  Date.now = () => time
  const env = {DB:{prepare(sql){
    return {async first(){
      const {results,meta} = await db.prepare(sql).all()
      reads += meta.rows_read
      queries++
      return results[0]
    }}
  }}}
  async function poll(id,seconds,hit) {
    reads = queries = 0
    time += seconds*1000
    const r = await worker.fetch(new Request('https://board.test/api/latest'),env,{})
    assert.equal(r.status,200)
    assert.deepEqual(await r.json(),{ok:true,latest_id:id,threads_updated_at:at})
    console.log(id, 'posts and threads, +'+seconds+'s', queries,'queries,',reads,'D1 rows read')
    assert.equal(queries,hit?0:1)
    if(hit) assert.equal(reads,0)
    else assert.ok(reads>0 && reads<=10)
    return reads
  }
  const small = 6, large = 6000
  let first
  for(const n of [small,large]){
    const rows = 'WITH RECURSIVE seq(i) AS (VALUES ('+(n===small?1:small+1)+') UNION ALL SELECT i+1 FROM seq WHERE i<'+n+') '
    await db.prepare(rows+"INSERT INTO posts(author,body) SELECT 'private','secret' FROM seq").run()
    await db.prepare(rows+"INSERT INTO threads(title,created_by,status,updated_at) SELECT 'private title','private',json_extract(?, '$['||(i%6)||']'),? FROM seq").bind(JSON.stringify(states),at).run()
    const cold = await poll(n,n===small?0:30,false)
    if(first) assert.equal(cold,first)
    first=cold
    await poll(n,0,true)
    await poll(n,11,true)
    assert.equal(await poll(n,19,false),cold)
  }
} finally {
  Date.now = now
  await mf.dispose()
}
