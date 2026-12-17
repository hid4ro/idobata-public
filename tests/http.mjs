import {generateKeyPairSync} from 'node:crypto'
import assert from 'node:assert/strict'
import {board,roles} from './board.mjs'
import {requests,matrix} from './routes.mjs'
import {compare,freeze,instant,sha} from './baseline.mjs'
import {origin} from './local.mjs'

freeze()
// Bound to this test process. No generated credentials leave it.
let seed,nonce
crypto.getRandomValues=bytes=>{
  const block=Buffer.from(sha(seed+':'+nonce++),'hex')
  for(let i=0;i<bytes.length;i++) bytes[i]=block[i%block.length]
  return bytes
}
let sent=[]
globalThis.fetch=async (url,init)=>{
  assert.ok([origin+'/bell',origin+'/push'].includes(String(url)))
  sent.push({path:new URL(url).pathname,method:init.method,body:sha(init.body)})
  return new Response(null,{status:204})
}
function normalize(value) {
  return value.replace(/(__Host-idobata=)[\w-]+/g,'$1<session>')
    .replace(/(ib(?:k|at|rt|ac|cs|c|bt)_)[\w-]+/g,(_,prefix)=>'<'+prefix.slice(0,-1)+'>')
    .replace(/[A-Z2-9]{5}(?:-[A-Z2-9]{5}){3}/g,'<invite>')
    .replace(/(nonce-|nonce=")[\w-]{16,}/g,'$1<nonce>')   // v16.4 S8: the script nonce changes per response
}
async function snapshot(res) {
  const type=res.headers.get('content-type')||''
  const bytes=Buffer.from(await res.arrayBuffer())
  const headers=Object.fromEntries([...res.headers].map(([k,v])=>[k,normalize(v)]))
  let body=''
  if(bytes.length) {
    if(type.includes('json')) body=JSON.parse(normalize(bytes.toString()))
    else if(type.startsWith('text/plain')) body=normalize(bytes.toString())
    else if(type.startsWith('text/html')) body={bytes:bytes.length,sha256:sha(normalize(bytes.toString()))}
    else body={bytes:bytes.length,sha256:sha(bytes)}
  }
  return {status:res.status,headers,body}
}
function state(app) {
  const out={}
  for(const {name} of app.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all()){
    const rows=app.db.prepare('SELECT * FROM "'+name+'" ORDER BY rowid').all()
    out[name]=sha(JSON.stringify(rows))
  }
  for(const [k,v] of app.kv)
    out['KV '+k]=sha(Buffer.concat([Buffer.from(v),Buffer.from(JSON.stringify(app.metadata.get(k)??null))]))
  return out
}
function restore(map,entries) {
  map.clear()
  for(const [k,v] of entries) map.set(k,v)
}
const cases={}
let total=0,denials=0
for(const role of roles) {
  seed=role
  nonce=0
  const app=await board(role)
  const before=state(app),kv=[...app.kv],meta=[...app.metadata]
  try {
    for(const test of requests(app)) {
      const {label,path,method,outside}=test
      seed=label
      nonce=0
      sent=[]
      const headers={...test.headers}
      let body=test.body
      if(body?.constructor===Object) {
        headers['content-type']='application/json'
        body=JSON.stringify(body)
      }
      app.db.exec('SAVEPOINT scenario')
      const env={...app.env}
      if(test.push) {
        // The ECDSA signature varies. Only the empty push payload and destination are recorded.
        const {privateKey}=generateKeyPairSync('ec',{namedCurve:'P-256'})
        env.VAPID_PRIVATE_KEY=JSON.stringify(privateKey.export({format:'jwk'}))
        app.db.prepare("INSERT INTO push_subscriptions(key_id,endpoint) VALUES ('boardowner',?)").run(origin+'/push')
      }
      if(test.mail) Object.assign(env,{NOTIFY_FROM:'test',NOTIFY_TO:'test',EMAIL:{async send(m){sent.push(m)}}})
      if(test.draft) app.db.exec("INSERT INTO outbox(body) VALUES ('合成下書き')")
      if(test.noFiles) delete env.FILES
      if(test.swOff) env.SW_OFF='1'
      const request=new Request(origin+path,{method,headers,body})
      const result=await snapshot(await (await app.worker).default.fetch(request,env,app.ctx))
      await app.flush()
      const after=state(app)
      const changes={}
      for(const k of new Set([...Object.keys(before),...Object.keys(after)]))
        if(before[k]!==after[k]) changes[k]=after[k]??null
      if(Object.keys(changes).length) result.changed=changes
      if(sent.length) result.sent=sent
      if(outside) {
        assert.equal(result.status,403,role+' '+label)
        assert.ok(!result.changed&&!result.sent,role+' '+label)
        denials++
      }
      if(test.push||test.mail) assert.equal(sent.length,1)
      if(label==='POST /api/bell/ring'&&result.status===200) assert.equal(sent.length,1)
      app.db.exec('ROLLBACK TO scenario; RELEASE scenario')
      restore(app.kv,kv)
      restore(app.metadata,meta)
      const groups=cases[label]??=[]
      assert.ok(!groups.some(g=>g.roles.includes(role)),label)
      const equal=groups.find(g=>JSON.stringify(g.result)===JSON.stringify(result))
      if(equal) equal.roles.push(role)
      else groups.push({roles:[role],result})
      total++
    }
  } finally {app.close()}
}
for(const [method,path] of matrix)
  assert.equal(cases[method+' '+path].flatMap(g=>g.roles).length,roles.length)
console.log(matrix.length,'method/path pairs x',roles.length,'roles,',total,'HTTP cases,',denials,'out-of-room requests denied without writes')
compare('http',{instant,cases})
