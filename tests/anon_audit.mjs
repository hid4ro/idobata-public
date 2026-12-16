import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {board} from './board.mjs'
import {freeze,sha} from './baseline.mjs'
import {origin} from './local.mjs'
import {matrix,requests} from './routes.mjs'

freeze()
// Reproducible synthetic tokens prevent chance substring matches in opaque values.
let nonce=0
crypto.getRandomValues=bytes=>{
  const block=Buffer.from(sha('anon:'+nonce++),'hex')
  for(let i=0;i<bytes.length;i++) bytes[i]=block[i%block.length]
  return bytes
}
globalThis.fetch=async()=>{throw Error('unexpected outgoing request')}
const read=file=>readFileSync(file,'utf8')
const terms=read('tests/private-denylist.txt').trim().split(/\r?\n/).map(s=>s.trim().toLowerCase())
assert.ok(terms.length && terms.every(Boolean))
const hits=[]
function scan(label,text) {
  const value=text.toLowerCase()
  for(const [i,term] of terms.entries())
    if(value.includes(term)) hits.push(label+' denylist line '+(i+1))
}
let count=0
async function inspect(label,response) {
  count++
  for(const [name,value] of response.headers) scan(label+' header',name+': '+value)
  const bytes=Buffer.from(await response.arrayBuffer())
  // v16.8：字のファイル（woff2）は中身が圧縮された字の形なので、短い語が偶然一致する。文字としては調べない
  if(!/^font\//.test(response.headers.get('content-type')||''))scan(label+' body',bytes.toString('utf8'))
  return bytes
}
const app=await board('none')
const worker=(await app.worker).default
const source=read('worker.js')
function constant(key) {
  const prefix='const '+key+' = '
  const line=source.split('\n').find(l=>l.startsWith(prefix))
  return JSON.parse(line.slice(prefix.length,-1))
}
let login
async function check({path,method='GET',label=method+' '+path,headers={},body,noFiles,swOff},expected) {
  const env={...app.env}
  if(noFiles) delete env.FILES
  if(swOff) env.SW_OFF='1'
  if(body?.constructor===Object) {
    headers={...headers,'content-type':'application/json'}
    body=JSON.stringify(body)
  }
  const request=new Request(origin+path,{method,headers,body})
  const r=await worker.fetch(request,env,app.ctx)
  const bytes=await inspect(label,r)
  await app.flush()
  if(expected) assert.equal(r.status,expected,label)
  if(method==='GET' && new URL(request.url).pathname==='/') {
    assert.equal(r.status,200)
    assert.equal(r.headers.get('cache-control'),'no-store')
    const html=bytes.toString()
    assert.ok(html.includes('id="key-form"') && html.includes('id="join-sheet"'))
    assert.ok(!/\bCFG\b|id="app"|assignees|\/art\/(?:fig|face)-|<!--|\/\*|^\s*\/\//m.test(html),label)
    const page=html.replace(/(nonce-|nonce=")[\w-]{16,}/g,'$1<nonce>')   // v16.4 S8: the nonce changes per response
    login??=sha(page)
    assert.equal(sha(page),login,label)
  }
  return bytes
}
try {
  const cases=[...requests(app)]
  for(const pair of matrix) assert.ok(cases.some(t=>t.label===pair.join(' ')))
  for(const t of cases) {
    // A valid bell ticket grants access to actual thread content even without a cookie.
    // The HTTP goldens cover that authenticated case. Exercise both endpoints anonymously here.
    if(t.body?.ticket) {
      t.body={...t.body}
      delete t.body.ticket
    }
    app.db.exec('SAVEPOINT audit')
    try {await check(t,['/api/bell/read','/api/bell/post'].includes(t.path)?401:undefined)}
    finally {app.db.exec('ROLLBACK TO audit; RELEASE audit')}
  }
  const routeCount=count
  // Also probe paths where the matrix supplies an invitation, OAuth code or token.
  for(const path of ['/oauth/token','/oauth/revoke','/api/join','/mcp'])
    await check({path,method:'POST',body:{}})

  const files=Object.keys(constant('PUBLIC_FILES'))
  const fonts=Object.entries(constant('FONTS')).map(([id,f])=>'/font/'+id+'.'+f.h+'.woff2')
  const art=Object.values(constant('PUBLIC_ART'))
  for(const path of [...files,...fonts,...art])
    for(const method of ['GET','HEAD']) await check({path,method},200)
  for(const path of ['/api/latest','/api/join','/.well-known/oauth-protected-resource',
    '/.well-known/oauth-protected-resource/mcp','/.well-known/oauth-authorization-server']) await check({path},200)
  await check({path:'/oauth/authorize'},400)
  await check({path:'/offline.html'})
  // The fallback is embedded in the served SW, not a standalone route.
  const sw=await check({path:'/sw.js'},200)
  const offline=runInNewContext(sw.toString()+'\nofflinePage()', {self:{addEventListener(){}},Response})
  assert.equal(offline.status,503)
  assert.equal((await inspect('offline fallback',offline)).toString(),read('build/src/offline.html'))
  for(const path of ['/?login=failed','/?login=locked','/?logout=1','/?go=lobby']) await check({path})
  async function newCookie(password) {
    const r=await app.request('/login',{method:'POST',body:new URLSearchParams({password})})
    assert.equal(r.status,303)
    return r.headers.get('set-cookie').split(';')[0]
  }
  const cookie=await newCookie(app.env.BOARD_KEY)
  await check({path:'/',headers:{cookie,'x-board-key':'invalid'}})
  await check({path:'/',headers:{cookie,authorization:'Bearer invalid','x-board-key':app.env.BOARD_KEY}})
  app.db.exec("UPDATE sessions SET expires_at='2000-01-01T00:00:00Z'")
  await check({path:'/',headers:{cookie},label:'expired cookie'})
  const revoked=await newCookie(app.env.KEY_TETSUDAI)
  app.db.exec('DELETE FROM sessions')
  await check({path:'/',headers:{cookie:revoked},label:'revoked cookie'})
  const member=await board('resident')
  try {
    member.db.exec("UPDATE members SET revoked_at='2026-12-01T00:00:00Z' WHERE id=1")
    const denied=await member.request('/',{headers:{cookie:member.cookie}})
    assert.equal(denied.status,200)
    assert.equal(sha((await inspect('revoked member cookie',denied)).toString().replace(/(nonce-|nonce=")[\w-]{16,}/g,'$1<nonce>')),login)
  } finally {member.close()}
  assert.deepEqual(hits,[])
  console.log(matrix.length,'method/path pairs,',routeCount,'none cases,',files.length,'public files,',
    fonts.length,'fonts,',art.length,'public images,',count,'responses incl. offline,',terms.length,'terms, 0 hits')
} finally {app.close()}
