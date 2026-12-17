// Default checks approved fixes and keeps other behavior at the v15 baseline.
// --proposals retains the original wider wish list, including unapproved ACL and policy changes.
// --baseline loads the unmodified sibling v15 with a pre-0011 DB.
import assert from 'node:assert/strict'
import {isDeepStrictEqual} from 'node:util'
import {createHmac} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {fixture,origin,key,bearer,ui,sha,random,rpc} from './security_local.mjs'
const baseline=process.argv.includes('--baseline')
const proposals=process.argv.includes('--proposals')
const offline=async()=>{throw Error('no outbound traffic')}
globalThis.fetch=offline
let failures=0, count=0
function fixed(label,actual,before,after=before){
  check(label,actual,before,after,after)
}
function check(label,actual,before,after=before,approved=before){
  const ok=isDeepStrictEqual(actual,baseline?before:proposals?after:approved)
  console.log(ok?'PASS':'FAIL',label,JSON.stringify(actual))
  count++
  if(!ok) failures++
}
async function scenario(label,fn){
  const f=await fixture({before:baseline})
  try{await fn(f)}catch(e){
    failures++
    console.error('ERROR',label,e.message.slice(0,200),e.stack.split('\n').find(l=>l.includes('file:///'))?.slice(0,160))
  }finally{globalThis.fetch=offline;f.close()}
}
const cfgOf=s=>JSON.parse(s.match(/var CFG = (.*);\n/)[1])
const legacy=/boardowner|tsunagi|mimawari|\btetsudai\b|\bcodex\b|soudan|オーナー|つなぎ役|てつだい役|みまわり役|そうだん(?:先生)?|Codex先生/gi
const names=s=>[...new Set(s.match(legacy))].sort()
const noNames=s=>names(s).length===0
const cats=cfg=>Object.entries(cfg.art).filter(([k])=>/^(fig|face)-/.test(k)).map(([,url])=>url)
const isPrivate=async(f,h)=>cfgOf(await (await f.call('/',h)).text()).board
const status=async r=>(await r).status
const cache=r=>r.headers.get('cache-control')
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64')
await scenario('rooms',async f=>{
  const {call,one,db,add}=f
  const guest=await add('Guest',{tier:'guest',threads:[1]})
  const viewer=await add('Viewer',{tier:'viewer',scope:'threads',threads:[1]})
  const g=key(guest.key),v=bearer(viewer.key)
  const gc=ui(await f.login(guest.key,'Guest'))
  for(const fmt of ['json','form','multipart']){
    for(const [role,h,id] of [['guest',g,'m5'],['viewer',v,'m6'],['guest-cookie',gc,'m5']]){
      db.exec("DELETE FROM post_reactions WHERE key_id IN ('m5','m6'); DELETE FROM room_reads")
      const react=await call('/api/react',h,{post_id:8,kind:'いいね'},fmt)
      const result=await react.json()
      const read=await call('/api/read',h,{room:'thread:2',last_post_id:8},fmt)
      const info=await read.json()
      const actual=[react.status,one('SELECT COUNT(*) n FROM post_reactions WHERE post_id=8 AND key_id=?',id).n,
        result.reactions?.['わかる']??null,read.status,info.advanced??null,
        one("SELECT last_post_id FROM room_reads WHERE key_id=? AND room='thread:2'",id)?.last_post_id??null]
      const denied=[403,0,null,403,null,null]
      fixed('T2 '+role+' '+fmt,actual,fmt==='json'?denied:
        role==='viewer'?[403,0,null,200,true,8]:[200,1,['m4'],200,true,8],denied)
      check('T1 '+role+' '+fmt,[await status(call('/api/react',h,{post_id:6,kind:'いいね'},fmt)),
        await status(call('/api/read',h,{room:'thread:1',last_post_id:6},fmt))],[role==='viewer'?403:200,200])
    }
  }
  check('guest T2 GET, viewer lobby GET, assign outside, invalid room',[
    await status(call('/api/threads/2',g)),await status(call('/api/posts?thread=lobby',v)),
    await status(call('/api/threads/2/assign',g,{action:'accept'},'form')),
    await status(call('/api/read',g,{room:'xxx',last_post_id:8},'form'))],[403,403,403,400])
})
await scenario('distribution',async f=>{
  const {call,api,env,owner,db}=f
  const member=ui(await f.login(f.pass))
  const priv=cfgOf(await (await call('/',owner)).text())
  const art=cats(priv)
  assert.equal(art.length,10)
  const personal=/秘書(?!AI)[ABC]/
  for(const [role,h] of [['anon',{}],['member',member]]){
    const response=await call('/',h)
    const html=await response.text()
    let publicArt=[]
    if(role==='anon'&&!baseline){
      check('anonymous login only',[response.status,cache(response),noNames(html),personal.test(html),
        html.includes('id="key-form"'),html.includes('id="join-form"'),/var CFG|id="app"|\/art\/(fig|face)-/.test(html)],
        [200,'no-store',true,false,true,true,false])
      publicArt=html.match(/\/art\/[\w.-]+\.webp/g)||[]
      assert.ok(publicArt.length)
    }else{
      const cfg=cfgOf(html)
      publicArt=Object.values(cfg.art)
      const [head,tail]=html.split('var CFG = ')
      const layers=[head.replace(/<style>[^]*?<\/style>/,''),head.match(/<style>([^]*?)<\/style>/)[1],JSON.stringify(cfg),tail.slice(tail.indexOf(';\n'))]
      console.log(role,'HTML/CSS/CFG/JS',layers.map(names),'aliases',cfg.ids.map(i=>i.author),'art',Object.keys(cfg.art))
      check(role+' HTML/CSS/CFG/JS free of private labels',layers.map(noNames),[false,false,false,false],[true,true,true,true])
      check(role+' palette',["tsunagi","tetsudai","mimawari","soudan","codex"].filter(k=>html.includes("art: '"+k+"'")).length,5,0)
      check(role+' public shell',[response.status,cache(response),cfg.board,cats(cfg).length,Object.keys(cfg.art).length,
        cfg.rules.length,cfg.staging.order.length,personal.test(html),html.includes(priv.art['fig-tsunagi'])],[200,'no-store',false,0,18,0,0,false,false])
    }
    for(const url of [...publicArt,...new Set(html.match(/\/font\/[a-zA-Z0-9_.-]+\.woff2/g))])assert.equal(await status(call(url,h)),200)
    for(const url of [...art,priv.art.hero])for(const m of ['GET','HEAD']){
      const denied=await call(url,h,undefined,'json',m)
      assert.equal(denied.status,role==='anon'?401:404)
      assert.equal(cache(denied),'no-store')
    }
    const publicPaths=['/favicon.ico','/favicon-16.png','/favicon-32.png','/apple-touch-icon.png','/icon-192.png','/icon-512.png','/icon-maskable-512.png',
      '/manifest.webmanifest','/sw.js','/.well-known/oauth-protected-resource','/.well-known/oauth-protected-resource/mcp','/.well-known/oauth-authorization-server']
    for(const path of publicPaths){
      const r=await call(path,h);assert.equal(r.status,200,path)
      if(!/\.(png|ico)$/.test(path)){
        const text=await r.text()
        assert.ok(noNames(text)&&!personal.test(text)&&!text.includes('/art/fig-'),path)
      }
    }
    check(role+' public discovery and source URLs',await Promise.all(['/page.js','/worker.js','/send/worker.js.txt','/CFG','/mcp','/oauth/authorize'].map(p=>status(call(p,h)))),[404,404,404,404,405,400])
    const paths=['me','whoami','people','duty','posts','inbox?since=1','threads','threads/3','waits','members','invites','outbox','notify']
    const responses=[]
    for(const path of paths){
      const r=await call('/api/'+path,h),s=await r.text()
      responses.push(r.status)
      if(!noNames(s))console.log(role,path,names(s))
    }
    check(role+' GET API matrix',responses,role==='anon'?paths.map(()=>401):[200,200,200,200,200,200,200,200,200,403,403,403,403])
  }
  const sw=await (await call('/sw.js')).text()
  console.log('font URLs',new Set(sw.match(/\/font\/[a-zA-Z0-9_.-]+\.woff2/g)).size)
  check('Muse two polls 30 s apart and join discovery',await (async()=>{
    const now=Date.now
    try{
      const first=await api('/api/latest')
      Date.now=()=>now()+30000
      const next=await api('/api/latest')
      return [Object.keys(first).sort(),isDeepStrictEqual(first,next),await api('/api/join')]
    }finally{Date.now=now}
  })(),[['latest_id','ok','threads_updated_at'],true,{ok:true,ready:true}])
  await api('/api/posts',owner,{thread_id:1,body:'fixture'})
  db.exec("UPDATE duty_roster SET members='tsunagi,tetsudai,mimawari'")
  for(const p of ['posts?thread=1','posts?format=text','inbox?since=1','duty','threads','threads/3','waits','members']){
    const s=await (await call('/api/'+p,member)).text()
    check('public member GET /api/'+p+' free of private labels',noNames(s),false,true)
  }
  for(const k of [env.BOARD_KEY,env.KEY_TSUNAGI,env.KEY_TETSUDAI,env.KEY_MIMAWARI]){
    for(const h of [key(k),bearer(k),{cookie:await f.login(k)}]){
      assert.equal(await isPrivate(f,h),true)
      for(const url of art){
        const r=await call(url,h)
        assert.equal(r.status,200);assert.equal(cache(r),'private, no-store')
      }
    }
  }
  check('legacy private art (4 x 3 x 10)',art.length*12,120)
})
await scenario('family',async f=>{
  const {owner,add,call,api,db,env,one}=f
  const fam=await add('Family'),pub=await add('Public',{family:false,ai_kind:'claude:app'})
  const guest=await add('Guest',{tier:'guest',threads:[1],family:true})
  const path='/api/members/'+pub.member.id
  const art=cats(cfgOf(await (await call('/',owner)).text()))[0]
  const view=h=>status(call(art,h))
  const h=key(pub.key),family=bearer(fam.key),cookie=await f.login(env.BOARD_KEY)
  check('family defaults and explicit credentials',[fam.member.family,pub.member.family,guest.member.family,
    await view(family),await view(h),await view(key(guest.key)),await view({...h,cookie}),await view({...family,...owner}),
    await view({...key('invalid'),cookie}),await view({cookie})],[1,0,0,200,404,404,404,404,404,200])
  const tamper={family:1,created_by:'boardowner',name:'Fake'}
  for(const auth of [family,h,bearer(env.KEY_TETSUDAI),ui(await f.login(f.pass)),key(guest.key)]){
    for(const [p,m] of [[path,'PATCH'],[path,'POST'],['/api/members','POST'],['/api/invites','POST']]){
      assert.equal(await status(call(p,auth,tamper,'json',m)),403)
    }
  }
  check('20 denials and provider label',[one('SELECT family FROM members WHERE id=?',pub.member.id).family,
    (await api('/api/people',h)).people.find(p=>p.key_id===pub.member.key_id).family,await view(h)],[0,'claude',404])
  for(const value of [1,0]){
    await api(path,owner,{family:value},'json','PATCH')
    check('owner toggles '+value,[await view(h),await isPrivate(f,h)],value?[200,true]:[404,false])
  }
  for(const [name,opts,n] of [['Default',{},1],['Plain',{family:false},0],['Old',{},0],['Other',{},0],['Viewer',{tier:'viewer',family:true},0]]){
    const {invite,code}=await api('/api/invites',owner,{name,...opts})
    if(name==='Old')db.prepare("UPDATE invites SET code_hash=replace(code_hash,'family:','') WHERE id=?").run(invite.id)
    if(name==='Other')db.prepare("UPDATE invites SET created_by='m1' WHERE id=?").run(invite.id)
    const passphrase=random()
    await api('/api/join',{},{code,passphrase,family:1-n,created_by:'boardowner'})
    const auth={cookie:await f.login(passphrase)}
    check('invite '+name,[one('SELECT family FROM members WHERE name=?',name).family,await view(auth),await isPrivate(f,auth)],[n,n?200:404,!!n])
  }
  db.prepare("UPDATE members SET expires_at='2000-01-01' WHERE id=?").run(fam.member.id)
  await api(path,owner,{family:1})
  await api(path+'/revoke',owner,{})
  check('expired and revoked',[await view(family),await view(h)],[404,404])
})
for(const pepper of [false,true])await scenario('KDF',async f=>{
  const {env,db,one,owner,api,call}=f
  if(pepper)env.KEY_PEPPER=random()
  env.PASS_LOOKUP_KEY=random()
  env.SESSION_FP_KEY=random()
  const passphrase=random(),name='Fixture'
  const {code}=await api('/api/invites',owner,{name,family:false})
  await api('/api/join',{},{code,passphrase})
  const fast=pepper?'h1:'+createHmac('sha256',env.KEY_PEPPER).update('idobata-member-key:'+passphrase).digest('hex'):'h0:'+sha('idobata-member-key:'+passphrase)
  const row=one('SELECT * FROM members WHERE name=?',name)
  const id='m'+row.id,session=await f.login(passphrase)
  const fp=one('SELECT key_fp FROM sessions WHERE key_id=?',id).key_fp
  fixed('human '+fast.slice(0,2)+' fast digest, old fp, salt, cost, verifier',
    [row.key_hash===fast,fp===sha('idobata-member-fp:'+row.id+':'+fast),!!row.pass_salt,!!row.pass_iters,!!row.pass_verifier],
    [true,true,false,false,false],[false,false,true,true,true])
  const dup=await api('/api/invites',owner,{name:'Duplicate'})
  check('duplicate denied, consumed',[await status(call('/api/join',{},{code:dup.code,passphrase})),
    !!one('SELECT used_at FROM invites WHERE id=?',dup.invite.id).used_at,await status(call('/api/me',{cookie:session}))],[400,true,200])
  // Known old row, including h1 when a pepper exists. Do not search passwords.
  const raw=f.pass
  const old=pepper?'h1:'+createHmac('sha256',env.KEY_PEPPER).update('idobata-member-key:'+raw).digest('hex'):'h0:'+sha('idobata-member-key:'+raw)
  db.prepare('UPDATE members SET key_hash=? WHERE id=1').run(old)
  await f.login(raw)
  const upgraded=one('SELECT * FROM members WHERE id=1')
  fixed('transparent rehash '+old.slice(0,2),[upgraded.key_hash===null,!!upgraded.pass_salt&&upgraded.pass_salt!==row.pass_salt],[false,false],[true,true])
  await f.login(env.BOARD_KEY)
  fixed('legacy fast session fp',one("SELECT key_fp FROM sessions WHERE key_id='boardowner'").key_fp===sha('idobata-key-fp:boardowner:'+env.BOARD_KEY),true,false)
  if(pepper){
    delete env.KEY_PEPPER
    check('old h1 pepper removed (approved policy fails closed)',(await call('/login',{origin},{password:raw},'form')).headers.get('location'),'/?login=failed','/')
  }
})
await scenario('bell',async f=>{
  const {db,one,api,owner,add,call}=f
  const sent=[]
  globalThis.fetch=async(url,opts)=>{
    assert.equal(url,'https://fixture.invalid/')
    assert.equal(opts.redirect,'manual')
    sent.push(JSON.parse(opts.body))
    return new Response(null,{status:sent.length===1?503:204})
  }
  const {member}=await add('Bell',{connect:'bell',tier:'guest',threads:[1,2],webhook_url:'https://fixture.invalid/'})
  const ring={thread_id:2,member_id:member.id}
  await api('/api/bell/ring',owner,ring)
  await f.cron()
  assert.equal(sent.length,1)
  assert.equal(one('SELECT state FROM bell_deliveries').state,'pending')
  await api('/api/members/'+member.id,owner,{remove_threads:[2]},'json','PATCH')
  db.exec("UPDATE threads SET title='changed' WHERE id=2; UPDATE bell_deliveries SET next_at='2000-01-01'")
  await f.cron()
  const retry=sent[1]
  // S4（v16.3）：外された子へは送り直さず、札も止める
  fixed('bell calls, state, updated title, caller, fresh ticket, live tickets',[
    sent.length,one('SELECT state FROM bell_deliveries').state,retry?.thread.title==='changed',!!retry?.called_by,
    !!retry?.ticket&&retry.ticket!==sent[0].ticket,one('SELECT count(*) n FROM bell_tickets WHERE revoked_at IS NULL').n],
    [2,'sent',true,true,true,1],[1,'cancelled',false,false,false,0])
  const ticket=sent.at(-1).ticket
  check('ring and ticket after removal',[await status(call('/api/bell/ring',owner,ring)),
    await status(call('/api/bell/read',{},{ticket})),await status(call('/api/bell/post',{},{ticket,body:'fixture'})),
    one('SELECT COUNT(*) n FROM posts').n],[403,401,401,26])
  fixed('bell cancel reason after removal',one('SELECT last_error FROM bell_deliveries').last_error,null,'呼ばれた子がスレッドを読めなくなった')
})
await scenario('bell-still-allowed',async f=>{
  const {db,one,api,owner,add}=f
  const sent=[]
  globalThis.fetch=async(url,opts)=>{sent.push(JSON.parse(opts.body));return new Response(null,{status:sent.length===1?503:204})}
  const {member}=await add('Bell2',{connect:'bell',tier:'guest',threads:[1,2],webhook_url:'https://fixture.invalid/'})
  await api('/api/bell/ring',owner,{thread_id:2,member_id:member.id})
  await f.cron()
  db.exec("UPDATE bell_deliveries SET next_at='2000-01-01'")
  await f.cron()
  check('bell retry while still in the room: calls, state, fresh ticket, live tickets',[sent.length,one('SELECT state FROM bell_deliveries').state,
    !!sent[1]?.ticket&&sent[1].ticket!==sent[0].ticket,one('SELECT count(*) n FROM bell_tickets WHERE revoked_at IS NULL').n],[2,'sent',true,1])
})
await scenario('files',async f=>{
  const {call,api,add,owner,env,db}=f
  const g=await add('Guest',{tier:'guest',threads:[1,2]}),h=key(g.key)
  const pub=ui(await f.login(f.pass)),v=key((await add('Limited',{tier:'viewer',scope:'lobby'})).key)
  db.exec("UPDATE members SET expires_at='2000-01-01' WHERE id=4")
  const ph={'content-type':'image/png'}
  const fig=(await api('/api/figure',{...ph,...pub},png,'raw','PUT')).figure.a
  const icon=(await api('/api/icon',{...ph,...owner},png,'raw','PUT')).url
  const orphan=await f.upload(pub)
  const url=orphan.url
  const get=(p,auth,m='GET')=>call(p,auth,undefined,'json',m)
  const codes=(path,auth)=>Promise.all(auth.map(a=>status(get(path,a))))
  check('orphan owner of file, anon, guest, viewer, legacy owner, other legacy, resident',
    await codes(url,[pub,{},h,v,owner,key(env.KEY_TETSUDAI),key((await add('Other',{family:0})).key)]),
    [200,401,403,403,200,200,200],[200,401,403,403,403,403,403])
  await api('/api/posts',pub,{thread_id:2,body:'file',files:[orphan.id]})
  const range={...h,range:'bytes=0-1'}
  check('attached GET HEAD range before removal',[await status(get(url,h)),await status(get(url,h,'HEAD')),await status(get(url,range))],[200,200,206])
  await api('/api/members/'+g.member.id,owner,{remove_threads:[2]},'json','PATCH')
  check('attached GET HEAD range after removal',[await status(get(url,h)),await status(get(url,h,'HEAD')),await status(get(url,range)),await status(get(url,v))],[403,403,403,403])
  const people=await api('/api/people?figures=veranda',v)
  check('lobby viewer roster incl expired, unrelated figure, veranda, me icon',[
    people.people.some(p=>p.key_id==='m4'),people.people.some(p=>p.key_id===g.member.key_id),
    people.figures?.m1?.a===fig,'veranda' in people,(await api('/api/me',v)).icons?.boardowner===icon],
    [true,true,true,false,true],[false,false,false,false,false],[true,true,true,false,false])   // 2026-12-14 オーナー：全身の絵は客員・見学にも全員分
  fixed('icon anon, legacy, public, guest, viewer',await codes(icon,[{},owner,pub,h,v]),[401,200,200,200,200],[401,200,404,404,404])
  fixed('figure anon, own, owner, guest, viewer',await codes(fig,[{},pub,owner,h,v]),[401,200,200,200,200])   // 2026-12-14 オーナー：狭めない
  fixed('file range / icon / figure cache', [cache(await get(url,{...pub,range:'bytes=0-1'})),cache(await get(icon,owner)),cache(await get(fig,pub))],
    ['private, max-age=86400','private, max-age=31536000, immutable','private, no-store'],Array(3).fill('private, no-store'))
})
await scenario('limits',async f=>{
  const {db,one,call,env,owner,api}=f
  const bad='invalid-fixture'
  for(const [i,header] of [key(bad),bearer(bad),bearer('ibat_'+'z'.repeat(44))].entries()){
    const path=i===2?'/mcp':'/api/whoami',ip='192.0.2.'+(1+i)
    const h={'cf-connecting-ip':ip,...header}
    const results=[]
    for(let j=0;j<11;j++){
      const r=await call(path,h,i===2?rpc:undefined)
      results.push(r.status)
      if(j===0&&i===2)assert.match(r.headers.get('www-authenticate'),/invalid_token/)
      if(r.status===429)assert.ok(r.headers.has('retry-after'))
    }
    check('fixed invalid fixture '+i+' first/11th',[results[0],results.at(-1)],[401,401],[401,429])
  }
  // S7（v16.4）：鍵のまちがいは別の印で数える。ログインの印（idobata-ip:）の行は増えない
  check('no shared login bucket pollution',one('SELECT COUNT(*) n FROM login_failures WHERE ip_hash=?',sha('idobata-ip:unknown')).n,0)
  const ip='192.0.2.9',h={origin,'cf-connecting-ip':ip}
  for(let i=0;i<10;i++)db.prepare('INSERT INTO login_failures(ip_hash) VALUES(?)').run(sha('idobata-ip:'+ip))
  check('login lock, join lock',[(await call('/login',h,{password:bad},'form')).headers.get('location'),
    await status(call('/api/join',h,{}))],['/?login=locked',429])
  const token='ibat_'+random()
  db.prepare("INSERT INTO oauth_tokens(token_hash,kind,client_id,member_id,resource,grant_id,expires_at) VALUES (?,'access','local',2,?,'demo','2099-01-01T00:00:00Z')").run(sha('idobata-oauth-token:'+token),origin+'/mcp')
  const m=await api('/mcp',bearer(token),rpc)
  const box=await f.add('Box',{connect:'box',family:0})
  const relay=await api('/api/members/'+box.member.id+'/relay',owner,{thread_id:1,body:'test'})
  check('valid agent, MCP OAuth, wrong audience, cookie-only MCP, relay',[
    await status(call('/api/whoami',key(env.KEY_TSUNAGI))),m.result.structuredContent.viewer,
    await status(call('/api/me',bearer(token))),await status(call('/mcp',{cookie:await f.login(f.pass)},rpc)),relay.post.via],[200,'m2',401,401,'relay'])
})
const foreign={origin:'https://other.invalid','sec-fetch-site':'cross-site'}
await scenario('origins',async f=>{
  const {call,one,env}=f
  for(const [label,h,before,after] of [
    ['same',{origin},303,303],['foreign',foreign,403,403],['missing',{},303,403],
    ['null',{origin:'null'},403,403],['null same-origin',{origin:'null','sec-fetch-site':'same-origin'},303,303],
    ['conflict',{...foreign,'sec-fetch-site':'same-origin'},303,403]
  ]){
    const login=await call('/login',h,{password:f.pass},'form')
    const cookie=await f.login(f.pass)
    const logout=await call('/logout',{...h,cookie},{scope:'this'},'form')
    check('login/logout '+label,[login.status,logout.status,await status(call('/api/me',{cookie}))],
      [before,before,before===403?200:401],[after,after,after===403?200:401])
  }
  for(const [label,password] of [['owner',env.BOARD_KEY],['human',f.pass]]){
    const cookie=await f.login(password)
    const send=h=>status(call('/api/posts',{cookie,...h},{body:'fixture'}))
    const n=()=>one('SELECT COUNT(*) n FROM posts').n
    const start=n()
    const states=[await send({}),await send(foreign),await send({origin}),await send({...foreign,'x-board-ui':'1'}),await send(ui(cookie)),n()-start]
    check('cookie POST '+label+' missing,foreign,same,foreign+UI,same+UI,rows',states,[403,403,403,201,201,2],[403,403,403,403,201,1])
    const preflight=await call('/api/posts',{...foreign,'access-control-request-method':'POST','access-control-request-headers':'x-board-ui'},undefined,'json','OPTIONS')
    assert.ok(!preflight.headers.has('access-control-allow-origin'))
  }
})
for(const kind of ['valid','expired','rotated','no origin','foreign'])await scenario('logout '+kind,async f=>{
  const {call,db,env}=f
  const first=await f.login(env.BOARD_KEY),second=await f.login(env.BOARD_KEY)
  if(kind==='expired'||kind==='rotated'){
    const assignment=kind==='expired'?"expires_at='2000-01-01'":"key_fp='stale'"
    db.prepare('UPDATE sessions SET '+assignment+' WHERE token_hash=?').run(sha(first.split('=')[1]))
  }
  const h=kind==='foreign'?foreign:kind==='no origin'?{}:{origin}
  const r=await call('/logout',{cookie:first,...h},{scope:'all'},'form')
  check('logout all '+kind+' then second /api/me',[r.status,await status(call('/api/me',{cookie:second}))],
    kind==='foreign'?[403,200]:[303,401],kind==='valid'?[303,401]:kind==='foreign'||kind==='no origin'?[403,200]:[303,200])
})
await scenario('cookie GET',async f=>{
  const {call,one,db,env}=f
  env.VAPID_PRIVATE_KEY=env.VAPID_PUBLIC_KEY='fixture'
  const cookie=await f.login(env.BOARD_KEY)
  db.exec("UPDATE sessions SET last_seen_at='2000-01-01', expires_at='2099-01-01'")
  const h={cookie,'sec-fetch-site':'same-site'}
  await call('/api/inbox',h)
  await call('/api/notify/peek',h)
  check('sibling-site cookie GET inbox cursor, peek cursor, session refreshed',[
    !!one("SELECT * FROM room_reads WHERE room='inbox'"),!!one('SELECT * FROM notify_prefs WHERE last_peek_id=26'),
    one('SELECT last_seen_at FROM sessions').last_seen_at!=='2000-01-01'],[true,true,true],[false,false,false])
})
await scenario('CSP',async f=>{
  for(const [label,h] of [['public',{}],['private',f.owner],['OAuth',{}]]){
    const r=await f.call(label==='OAuth'?'/oauth/authorize':'/',h)
    const csp=r.headers.get('content-security-policy')
    const want=[false,true]
    // S8（v16.4）：通常ページも nonce とフレーム禁止になった
    fixed('script unsafe-inline, frame denial '+label,[/script-src[^;]*'unsafe-inline'/.test(csp),csp.includes("frame-ancestors 'none'")],label==='OAuth'?want:[true,false],want)
  }
})
console.log(baseline?'baseline':proposals?'proposals':'approved',count,'checks',failures,'failures/errors')
if(failures)process.exitCode=1
