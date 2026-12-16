import {matrix,requests} from './routes.mjs'
import {setup} from './boards-fixture.mjs'
import {key,bearer,origin,random,ui} from './security_local.mjs'
import {auth,verifier,png} from './board.mjs'
import assert from 'node:assert/strict'
import {generateKeyPairSync} from 'node:crypto'

const f=await setup()
const {api,call,env,db,one,flush}=f
let checks=0
const check=(v,label)=>{assert.ok(v,label);checks++}
const rejected=async(path,h,data,method)=>{
  const r=await call(path,h,data,'json',method)
  check([400,401,403,404,409].includes(r.status),path+' '+r.status)
}
const rpc=async(h,name,args={})=>api('/mcp',h,{jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}})
const sub=id=>({endpoint:origin+'/push/'+id,keys:{p256dh:random(),auth:random()}})
const boards=[]
try {
  for(const id of [1,2,3]){
    const marker='BoardOnly'+id
    const h=id===1?ui(await f.login(env.BOARD_KEY)):await f.ownerFor(marker)
    const {viewer,name}=await api('/api/whoami',h)
    boards.push({id,h,marker,viewer,name})
  }
  const outgoing=[],mail=[]
  const {privateKey}=generateKeyPairSync('ec',{namedCurve:'P-256'})
  Object.assign(env,{VAPID_PRIVATE_KEY:JSON.stringify(privateKey.export({format:'jwk'})),VAPID_PUBLIC_KEY:random(),
    BELL_TEST_ORIGIN:origin,PUSH_TEST_ORIGIN:origin,EMAIL:{async send(data){mail.push(data.subject)}},NOTIFY_FROM:'fixture',NOTIFY_TO:'fixture'})
  globalThis.fetch=async(url,init)=>{
    check(String(url).startsWith(origin+'/'),'local delivery')
    outgoing.push({path:new URL(url).pathname,body:init.body})
    return new Response(null,{status:204})
  }
  for(const b of boards){
    const {id,h,marker,viewer}=b
    const add=(suffix,extra)=>api('/api/members',h,{name:marker+suffix,family:true,...extra})
    const direct=await add('Bot')
    b.ai=direct.member
    b.agent=key(direct.key)
    check(b.ai.family===Number(id===1),'family restricted')
    const cookie=await f.login(direct.key,direct.member.name)
    check((await api('/api/whoami',{cookie})).viewer===b.ai.key_id,'AI session board')
    b.box=(await add('Box',{connect:'box'})).member
    b.bell=(await add('Bell',{connect:'bell',webhook_url:origin+'/bell/'+id})).member
    const invite=await api('/api/invites',h,{name:marker+'Friend',family:true})
    const passphrase=random()
    const joined=await api('/api/join',{},{code:invite.code,passphrase})
    const invited=await f.login(passphrase,joined.member.name)
    check((await api('/api/whoami',{cookie:invited})).viewer===joined.member.key_id,'invited session')
    b.t=(await api('/api/threads',h,{title:marker,body:marker})).thread.id
    b.f=await f.upload(h,marker+'.txt')
    b.p=(await api('/api/posts',h,{thread_id:b.t,body:marker,files:[b.f.id],addressed_to:b.ai.key_id})).post.id
    await api('/api/react',b.agent,{post_id:b.p,kind:'done'})
    await api('/api/read',h,{room:'thread:'+b.t,last_post_id:b.p})
    await api('/api/duty',h,{mode:'fixed',members:[viewer]})
    const put=(path,headers)=>api(path,{...headers,'content-type':'image/png'},png,'raw','PUT')
    b.icon=(await put('/api/icon',h)).url
    b.figure=(await put('/api/figure',b.agent)).figure.a
    for(const path of [b.icon,b.figure,b.f.url])check((await call(path,h)).ok,'own KV read')
    const prefix=id===1?'':'b'+id+':'
    for(const k of ['figure:'+b.ai.key_id,'icon:'+viewer,'f/'+b.f.id])check(f.kv.has(prefix+k),'KV namespace')
    await api('/api/bell/ring',h,{thread_id:b.t,member_id:b.bell.id})
    await flush()
    const payload=JSON.parse(outgoing.find(r=>r.path==='/bell/'+id).body)
    check(payload.thread.title===marker && payload.called_by===b.name,'bell scope')
    b.ticket=payload.ticket
    check((await api('/api/bell/read',{},{ticket:b.ticket})).thread.id===b.t,'ticket read')
    b.device=(await api('/api/notify/subscribe',h,sub(id))).device_id
    await api('/api/notify/prefs',h,{reactions:true})
    outgoing.length=0
    b.ask=(await api('/api/posts',b.agent,{thread_id:b.t,kind:'ask',options:['a','b'],body:marker,reply_to_id:b.p})).post.id
    await flush()
    check(outgoing.length===1 && outgoing[0].path==='/push/'+id && !outgoing[0].body,'empty push to own device')
    check(JSON.stringify(await api('/api/notify/peek',h)).includes(marker),'peek own notification')
    await api('/api/later',h,{post_id:b.ask,until:new Date(Date.now()+600000).toISOString()})
    check((await api('/api/waits',h)).waits.some(w=>w.ref.post_id===b.ask && w.waiting_for.keyId===viewer),'ask waits')
    const client=await api('/oauth/register',{},{client_name:marker,redirect_uris:[auth.redirect_uri],token_endpoint_auth_method:'none'})
    b.q={...auth,client_id:client.client_id}
    const consent=await (await call('/oauth/authorize?'+new URLSearchParams(b.q),h)).text()
    check(consent.includes(b.ai.name),'owner consent')
    b.csrf=consent.match(/name="csrf" value="([^"]+)"/)[1]
    b.approve=member_id=>call('/oauth/authorize',h,{...b.q,step:'approve',member_id,csrf:b.csrf},'form')
    const code=new URL((await b.approve(b.ai.id)).headers.get('location')).searchParams.get('code')
    b.tokens=await api('/oauth/token',{},{grant_type:'authorization_code',code,code_verifier:verifier,client_id:client.client_id,redirect_uri:auth.redirect_uri},'form')
    b.oauth=bearer(b.tokens.access_token)
    b.grant=(await api('/api/oauth/grants',h)).grants[0].grant_id
    check((await rpc(b.oauth,'whoami')).result.structuredContent.viewer===b.ai.key_id,'OAuth credential board')
    await rejected('/api/members',b.agent,{name:'Forbidden'})
    await rejected('/api/invites',b.agent,{name:'Forbidden'})
    await rejected('/api/passkey/register-options',ui(cookie),{})
    db.prepare("INSERT INTO outbox(body,state,board_id) VALUES (?,'done',?)").run(marker,id)
  }
  check(mail.length===3,'mail only for legacy board')
  check((await api('/api/latest',{})).latest_id===boards[0].ask,'public latest')
  for(const a of boards)for(const b of boards)if(a!==b){
    const {h,agent,t,ai}=a
    const tid=b.t, mid=b.ai.id, pid=b.p, member='/api/members/'+mid
    const noLeak=(obj,label)=>check(!JSON.stringify(obj).includes(b.marker),label)
    const snapshot=()=>db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND sql LIKE '%board_id%' ORDER BY name").all()
      .map(({name})=>JSON.stringify(db.prepare('SELECT * FROM '+name+' WHERE board_id=? ORDER BY rowid').all(b.id))).join('\n')
    const before=snapshot()
    for(const path of ['/api/me','/api/whoami','/api/people?figures=veranda','/api/posts','/api/threads','/api/waits','/api/duty',
      '/api/inbox?since=0','/api/members?figures=1','/api/invites','/api/outbox','/api/notify','/api/notify/peek','/api/oauth/grants']){
      const r=await api(path+(path.includes('?')?'&':'?')+'board_id='+b.id,h)
      noLeak(r,path)
    }
    for(const hd of [h,agent]){
      check((await api('/api/latest',hd)).latest_id===a.ask,'warm latest')
      check(!(await api('/api/posts?thread='+tid,hd)).posts.length,'empty foreign room')
      for(const path of ['/api/posts?format=text','/api/inbox?format=text','/api/waits','/api/threads','/api/people'])noLeak(await (await call(path,hd)).text(),path)
      for(const path of [b.icon,b.figure,b.f.url]){
        for(const method of ['GET','HEAD'])await rejected(path,{...hd,range:'bytes=0-2'},undefined,method)
      }
      const thread='/api/threads/'+tid
      await rejected(thread,hd)
      for(const method of ['POST','PATCH']) await rejected(thread,hd,{title:'blocked'},method)
      await rejected(thread+'/assign',hd,{action:'claim'})
      await rejected('/api/threads/'+t+'/assign',hd,{action:'propose',to:b.ai.key_id})
      await rejected('/api/threads',hd,{title:'blocked',assignee:b.ai.key_id})
      for(const data of [{reply_to_id:pid},{thread_id:tid},{files:[b.f.id]},{addressed_to:b.ai.key_id}])
        await rejected('/api/posts',hd,{body:'blocked',...data})
      for(const room of ['thread:'+tid,'thread:'+t,'lobby'])await rejected('/api/read',hd,{room,last_post_id:pid})
      await rejected('/api/react',hd,{post_id:pid,kind:'done'})
      await rejected('/api/later',hd,{post_id:b.ask,until:new Date(Date.now()+600000).toISOString()})
      check(!(await api('/api/later/'+b.ask,hd,{},'json','DELETE')).removed,'later unaffected')
      await rejected('/api/bell/ring',hd,{member_id:b.bell.id,thread_id:t})
      await rejected('/api/bell/ring',hd,{member_id:a.bell.id,thread_id:tid})
    }
    await rejected('/api/bell/post',{},{ticket:a.ticket,reply_to_id:pid,body:'blocked'})
    noLeak(await api('/api/bell/read',{},{ticket:a.ticket,thread_id:tid}),'ticket ignores room input')
    await rejected('/api/duty',h,{members:[b.viewer]})
    await rejected('/api/members',h,{name:'Blocked',tier:'guest',threads:[tid]})
    await rejected(member,h)
    for(const method of ['PATCH','POST']){
      await rejected(member,h,{name:'Blocked'},method)
      for(const k of ['add_threads','remove_threads'])await rejected('/api/members/'+ai.id,h,{[k]:[tid]},method)
    }
    check(!(await api(member+'?posted_after=0',h)).posted,'member poll')
    for(const action of ['revoke','remove','extend','rotate','relay','relay-assign'])await rejected(member+'/'+action,h,{body:'blocked',thread_id:t})
    for(const action of ['relay','relay-assign'])await rejected('/api/members/'+a.box.id+'/'+action,h,{body:'blocked',thread_id:tid,action:'claim'})
    await rejected('/api/figure/'+b.ai.key_id,h,{},'DELETE')
    await rejected('/api/notify/subscribe',h,sub(b.id))
    for(const data of [{id:b.device},{endpoint:sub(b.id).endpoint}])check(!(await api('/api/notify/unsubscribe',h,data)).removed,'device unaffected')
    check(!(await api('/api/oauth/grants/revoke',h,{grant_id:b.grant})).revoked,'grant unaffected')
    check((await a.approve(mid)).status===400,'foreign OAuth consent denied')
    const bad=await call('/oauth/token',{},{client_id:a.q.client_id,grant_type:'refresh_token',refresh_token:b.tokens.refresh_token},'form')
    check(bad.status===400,'foreign client refresh refused')
    await api('/oauth/revoke',{},{client_id:a.q.client_id,token:b.tokens.access_token},'form')
    for(const hd of [agent,a.oauth]){
      for(const name of ['whoami','list_threads','list_waits','read_inbox','read_thread']){
        const r=await rpc(hd,name,{thread_id:t,since:0})
        check(r.result && !r.result.isError,name)
        noLeak(r,name)
      }
      for(const [name,args] of [['post',{body:'blocked',thread_id:tid}],['post',{body:'blocked',reply_to_id:pid}],
        ['read_thread',{thread_id:tid}],['react',{post_id:pid,kind:'done'}],['assign',{thread_id:tid,action:'claim'}],
        ['assign',{thread_id:t,action:'propose',to:b.ai.key_id}]]){
        const r=await rpc(hd,name,args)
        check(r.error || r.result.isError,'MCP '+name)
        noLeak(r,name)
      }
    }
    await flush()
    check(before===snapshot(),'foreign D1 state unchanged')
    console.log('board',a.id,'→',b.id,'checks passed')
  }
  await Promise.all(boards.map(async b=>{
    const refresh=await api('/oauth/token',{},{client_id:b.q.client_id,grant_type:'refresh_token',refresh_token:b.tokens.refresh_token},'form')
    const r=await rpc(bearer(refresh.access_token),'list_threads')
    check(r.result.structuredContent.threads.some(t=>t.title===b.marker),'rotated credential board')
    check((await api('/api/notify/test',b.h,{})).devices===1,'own device')
    const p=await api('/api/posts',b.h,{body:b.marker,thread_id:b.t,reply_to_id:b.ask})
    check(p.post.author_id===b.viewer,'parallel request isolation')
  }))
  await flush()
  db.prepare('INSERT INTO outbox(board_id,body) VALUES (1,?)').run(boards[0].marker)
  await api('/api/outbox/drain',boards[1].h,{})
  check(one("SELECT COUNT(*) n FROM outbox WHERE state='waiting'").n===1,'cannot drain legacy queue')
  db.exec("UPDATE bell_deliveries SET state='pending',next_at='2000-01-01' WHERE board_id=2")
  outgoing.length=0
  await f.cron()
  check(outgoing.some(x=>x.path==='/bell/2' && JSON.parse(x.body).thread.title===boards[1].marker),'scoped cron retry')
  // Inject a foreign board number even on routes that take no object ID.
  // The explicit checks above cover valid credentials, payloads and refusals.
  // Here even a successful request must leave the other board untouched.
  const extras=['/api/members/{id}/remove','/signup','/api/account/password',
    ...['register','register-options','login','login-options','delete'].map(x=>'/api/passkey/'+x)]
    .map(path=>['POST',path])
  extras.push(['GET','/api/passkey/list'])
  for(const a of boards)for(const b of boards)if(a!==b){
    const fixtures=[...requests({role:'owner',headers:a.h,cookie:a.h.cookie,login:new URLSearchParams(),csrf:a.csrf})]
    const cases=[...matrix,...extras]
    const tables=db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND sql LIKE '%board_id%' ORDER BY name").all()
      .map(({name})=>db.prepare('SELECT * FROM '+name+' WHERE board_id=? ORDER BY rowid'))
    const foreign=()=>JSON.stringify(tables.map(stmt=>stmt.all(b.id)))
    const belongs=k=>b.id===1?!/^b\d+:/.test(k):k.startsWith('b'+b.id+':')
    const before=foreign()
    for(const [method,route] of cases){
      const label=method+' '+route
      const test=fixtures.find(t=>t.label===label)??{path:route,body:method==='GET'?undefined:{},headers:a.h}
      let {path,body,headers}=test
      if(route.includes('{id}'))path=route.replace('{id}',route.includes('members')?b.ai.id:route.includes('later')?b.ask:b.t)
      if(route.includes('{memberKey}'))path=route.replace('{memberKey}',b.ai.key_id)
      if(route.startsWith('/icon/'))path=b.icon
      if(route.startsWith('/figure/'))path=b.figure
      if(route.startsWith('/files/'))path=b.f.url
      path+=(path.includes('?')?'&':'?')+'board_id='+b.id
      if(body?.constructor===Object){
        body={...body,board_id:b.id}
        if('thread_id' in body)body.thread_id=b.t
        if('post_id' in body)body.post_id=b.p
        if('last_post_id' in body)Object.assign(body,{last_post_id:b.p,room:'thread:'+b.t})
        if('member_id' in body)body.member_id=b.ai.id
        if('grant_id' in body)body.grant_id=b.grant
        if(route==='/api/notify/unsubscribe')body.id=b.device
        if(route==='/api/notify/subscribe')body=sub(b.id)
        headers={...headers,'content-type':'application/json'}
        body=JSON.stringify(body)
      }else if(body instanceof URLSearchParams)body.set('board_id',String(b.id))
      const saved=[f.kv,f.metadata].map(m=>[m,new Map(m)])
      db.exec('SAVEPOINT cross_board')
      try {
        const r=await f.request(path,{method,headers,body})
        await flush()
        const response=JSON.stringify([...r.headers])+await r.text()
        check(r.status<500&&!response.includes(b.marker),label+' foreign response or server error '+r.status)
        check(before===foreign(),label+' foreign D1 write')
        for(const [m,old] of saved)assert.deepEqual([...m].filter(([k])=>belongs(k)),[...old].filter(([k])=>belongs(k)),label+' foreign KV write')
      } finally {
        db.exec('ROLLBACK TO cross_board; RELEASE cross_board')
        for(const [m,old] of saved){m.clear();for(const [k,v] of old)m.set(k,v)}
      }
    }
  }
  console.log(matrix.length+extras.length,'method/path pairs × 6 directions with foreign board_id')
  for(const b of boards){
    await call('/logout',b.h,{scope:'all'},'form')
    await rejected('/api/me',b.h)
    for(const later of boards.slice(b.id))check((await api('/api/me',later.h)).viewer===later.viewer,'logout isolation')
  }
  console.log(checks,'isolation checks, 3 boards, all 6 directions')
} finally { await f.flush();f.close() }
