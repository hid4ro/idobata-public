// Node 22, local SQLite, no network. Use a fresh database for each case.
import { DatabaseSync } from 'node:sqlite'
import { randomBytes } from 'node:crypto'
import { readFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
export const origin = 'http://127.0.0.1:8959'
export const root = fileURLToPath(new URL('../',import.meta.url))
export const scratch = join(root,'.local','tests')
mkdirSync(scratch,{recursive:true})
export async function demo({publicOwner=false,before=false,preSQL=before}={}) {
  const dir = mkdtempSync(join(scratch,'demo-'))
  const local = join(dir,'demo.sqlite')
  const pass = randomBytes(20).toString('hex')
  execFileSync('python3',[join(root,'tests/seed_demo.py'),local,...(preSQL?['--pre-0011']:[])],{env:{...process.env,DEMO_PASS:pass}})
  const db = new DatabaseSync(local)
  return fixture(db, {publicOwner,pass,dir,before})
}

export function fixture(db, {publicOwner=false,pass,dir,before=false,sqlText=s=>s}={}) {
  const queries=[], kv=new Map(), metadata=new Map()
  const env = {
    DB: {
      prepare(sql) {
        let params=[]
        function query() {
          queries.push({sql,params})
          const stmt=db.prepare(sqlText(sql))
          const results=stmt.all(...params)
          return {results,success:true,meta:{changes:db.prepare('SELECT changes() n').get().n}}
        }
        return {bind(...a){params=a;return this},async first(){return query().results[0]??null},async all(){return query()},async run(){return query()}}
      },
      async batch(stmts){return Promise.all(stmts.map(s=>s.all()))}
    },
    FILES:{
      async put(k,v,opts){kv.set(k,v);metadata.set(k,opts?.metadata??null)},
      async get(k){return kv.get(k)??null},
      async getWithMetadata(k){return {value:kv.get(k)??null,metadata:metadata.get(k)??null}},
      async delete(k){kv.delete(k);metadata.delete(k)}
    },
    BELL_SECRET: randomBytes(24).toString('hex')
  }
  for (const k of ['BOARD_KEY','KEY_TSUNAGI','KEY_MIMAWARI','KEY_TETSUDAI']) env[k]=randomBytes(24).toString('hex')
  let code=readFileSync(join(root,before?'../v15/worker.js':'worker.js'),'utf8')
  // Recording fixture only. Never add a flag or a route to the distributed Worker.
  if(publicOwner) code=code.replace('return page(env, canSeeBoardArt(who));','return page(env, false);')
  const worker=import('data:text/javascript;base64,'+Buffer.from(code).toString('base64')+'#'+(pass ?? randomBytes(12).toString('hex')))
  const jobs=[]
  const ctx={waitUntil(p){jobs.push(p)}}
  async function request(path,init={}) {
    const url = new URL(path,origin)
    if(url.origin!==origin) throw Error('Local only')
    return (await worker).default.fetch(new Request(url,init),env,ctx)
  }
  async function login(password){
    const r=await request('/login',{method:'POST',body:new URLSearchParams({password})})
    if (!r.headers.has('set-cookie')) throw Error('Login failed')
    return r.headers.get('set-cookie').split(';')[0]
  }
  async function cron(){
    await (await worker).default.scheduled({scheduledTime:Date.UTC(2026,11,14,1,2)},env,ctx)
    await flush()
  }
  async function flush(){while(jobs.length) await Promise.all(jobs.splice(0))}
  function close(){db.close();if(dir)rmSync(dir,{recursive:true})}
  return {worker,ctx,flush,db,env,kv,metadata,pass,queries,request,login,cron,close}
}
