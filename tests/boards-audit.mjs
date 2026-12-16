// Scan the entire delivered response, including hidden source and non-HTML
// endpoints. Keep the original denylist and inspect the actual SVG geometry too.
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {setup} from './boards-fixture.mjs'
import {origin,random,key,sha} from './security_local.mjs'
import {matrix,requests} from './routes.mjs'
import {png} from './board.mjs'
// As in anon_audit, prevent random base64url strings from matching short terms.
let nonce=0
crypto.getRandomValues=bytes=>{
  const block=Buffer.from(sha('boards-audit:'+nonce++),'hex')
  for(let i=0;i<bytes.length;i++)bytes[i]=block[i%block.length]
  return bytes
}
const read=p=>readFileSync(p,'utf8')
const terms=read('tests/private-denylist.txt').trim().split(/\r?\n/).concat([
  '🐾','猫の縁側','hero-private','/art/fig-','/art/face-','cx="4.6" cy="8.8"','cx="42" cy="49"','M2 20c7 0 11-2.6'
])
const source=read('worker.js')
function constant(key){
  const prefix='const '+key+' = '
  return JSON.parse(source.split('\n').find(l=>l.startsWith(prefix)).slice(prefix.length,-1))
}
const f=await setup()
let count=0
const hits=[]
async function scan(path,r){
  count++
  // v16.8：字のファイル（woff2）は圧縮された字の形なので、短い語が偶然一致する。中身は文字として調べない（ヘッダーは調べる）
  const font=/^font\//.test(r.headers.get('content-type')||'')
  const text=(JSON.stringify([...r.headers])+'\n'+(font?'':await r.text())).toLowerCase()
  terms.forEach((t,i)=>{if(text.includes(t.toLowerCase()))hits.push([path,i+1])})
  return text
}
try {
  const {env,api,call}=f
  const landing=await scan('landing',await call('/'))
  assert.ok(landing.includes('自分の井戸端をつくる') && landing.includes('signup-form'))
  await scan('signup invalid',await f.signup('Audit',random(),{'cf-turnstile-response':'invalid'}))
  const password=random()
  const signup=await f.signup('Audit',password)
  const cookie=signup.headers.get('set-cookie').split(';')[0]
  await scan('signup',signup)
  const h={cookie,origin,'x-board-ui':'1'}
  const own=await api('/api/whoami',h)
  const agent=await api('/api/members',h,{name:'First AI',family:true})
  assert.equal(agent.member.family,0)
  const {thread}=await api('/api/threads',h,{title:'Room'})
  await api('/api/posts',key(agent.key),{body:'Question',thread_id:thread.id,kind:'ask',options:['A','B']})
  const admin=f.owner
  const icon=await api('/api/icon',{...admin,'content-type':'image/png'},png,'raw','PUT')
  const figure=await api('/api/figure',{...admin,'content-type':'image/png'},png,'raw','PUT')
  const privateFiles=[icon.url,figure.figure.a,...Object.entries(constant('ART')).filter(([,v])=>!v.pub).map(([k,v])=>'/art/'+k+'.'+v.h+'.webp'),constant('PAGE_ART').hero]
  for(const headers of [h,key(agent.key)]){
    const html=await scan('board',await call('/',headers))
    assert.ok(html.includes('var cfg = ') && html.includes('専用の鍵で get /api/latest'))
    for(const path of privateFiles)for(const method of ['GET','HEAD']){
      const r=await call(path,headers,undefined,'raw',method)
      assert.equal(r.status,404)
      await scan('private asset denial',r)
    }
    for(const path of [...Object.keys(constant('PUBLIC_FILES')),...Object.values(constant('PUBLIC_ART')),
      ...Object.entries(constant('FONTS')).map(([k,v])=>'/font/'+k+'.'+v.h+'.woff2')]){
      const r=await call(path,headers)
      assert.equal(r.status,200)
      await scan(path,r)
    }
    for(const path of ['/api/posts?thread='+thread.id,'/api/people?figures=veranda','/api/inbox?since=0','/api/threads/'+thread.id,'/api/notify/peek'])
      await scan(path,await call(path,headers))
  }
  for(const method of ['initialize','tools/list','tools/call'])await scan(method,await call('/mcp',key(agent.key),{
    jsonrpc:'2.0',id:1,method,params:{name:'list_waits',arguments:{}}}))
  for(const op of ['register-options','register','login-options','login','list','delete']){
    const path='/api/passkey/'+op
    const body=op==='list'?undefined:op==='register-options'||op==='delete'?{password}:{}
    await scan(path,await call(path,h,body))
  }
  await scan('/api/account/password',await call('/api/account/password',h,{current:password}))
  const cases=[...requests({role:'owner',headers:h,cookie,login:new URLSearchParams(),csrf:''})]
  for(const pair of matrix)assert.ok(cases.some(t=>t.label===pair.join(' ')))
  for(const t of cases){
    f.db.exec('SAVEPOINT audit')
    try {
      let {path,headers,method,body}=t
      if(body?.constructor===Object){
        headers={...headers,'content-type':'application/json'}
        body=JSON.stringify(body)
      }
      const r=await f.request(path,{method,headers,body})
      await scan(t.label,r)
      await f.flush()
    }finally{f.db.exec('ROLLBACK TO audit; RELEASE audit')}
  }
  assert.deepEqual(hits,[])
  console.log(matrix.length,'existing method/path pairs plus signup, passkeys, MCP and assets.',count,'responses,',terms.length,'terms, 0 hits.',own.tier)
} finally {f.close()}
