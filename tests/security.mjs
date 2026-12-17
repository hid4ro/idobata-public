import { demo,origin } from './local.mjs'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
const {db,env,kv,pass,queries,request,login,cron,close}=await demo()
const headers={'x-board-key':env.BOARD_KEY}
const page=async h=>(await request('/',{headers:h})).text()
const privateURLs=/\/art\/(?:fig|face)-[a-z]+\.[a-f0-9]+\.webp/g
const bearer=t=>({authorization:'Bearer '+t})
const api=async (path,h=headers,body)=>{
 const r=await request(path,{headers:{...h,'content-type':'application/json'},...(body?{method:'POST',body:JSON.stringify(body)}:{})})
 const json=await r.json()
 assert.ok(r.ok,JSON.stringify(json))
 return json
}
const paths=[...new Set((await page(headers)).match(privateURLs))]
assert.equal(paths.length,10)
for(const key of [env.BOARD_KEY,env.KEY_TSUNAGI,env.KEY_MIMAWARI,env.KEY_TETSUDAI]){
 const cookie=await login(key)
 for(const h of [{cookie},{'x-board-key':key},bearer(key)]) for(const path of paths){
   const r=await request(path,{headers:h})
   assert.equal(r.status,200)
   assert.match(r.headers.get('cache-control'),/no-store/)
 }
}
assert.doesNotMatch(await page({}),privateURLs)
const memberCookie=await login(pass)
const ownerCookie=await login(env.BOARD_KEY)
const blocked=[]
for (const tier of ['resident','guest','viewer']){
 db.prepare('UPDATE members SET tier=? WHERE id=1').run(tier)
 if(tier==='guest')db.exec('INSERT INTO member_threads(member_id,thread_id) VALUES (1,1)')
 const h={cookie:memberCookie}
 assert.equal((await api('/api/whoami',h)).tier,tier)
 const {key}=await api('/api/members',headers,{name:'テスト'+tier,tier,family:0,threads:tier==='guest'?[1]:[]})
 assert.equal((await api('/api/whoami',bearer(key))).tier,tier)
 const form=new URLSearchParams({username:'テスト'+tier,password:key})
 const loginResponse=await request('/login',{method:'POST',body:form})
 assert.equal(loginResponse.headers.get('location'),'/')
 const session={cookie:loginResponse.headers.get('set-cookie').split(';')[0]}
 const ai=await api('/api/whoami',session)
 assert.deepEqual([ai.kind,ai.via,ai.tier],['ai','session',tier])
 assert.equal((await request('/api/members',{headers:session})).status,403)
 if(tier==='guest') {
   assert.equal((await request('/api/threads/2',{headers:session})).status,403)
   assert.equal((await request('/api/threads/1',{headers:session})).status,200)
 }
 if(tier!=='resident') {
   const write=await request('/api/posts',{method:'POST',headers:{...session,'x-board-ui':'1','content-type':'application/json'},body:JSON.stringify({body:'書けないはず'})})
   assert.equal(write.status,403)
 }
 for(const cred of [h,session,bearer(key),{'x-board-key':key},{cookie:ownerCookie,...bearer(key)}]) await deny(cred)
 db.prepare("UPDATE members SET expires_at='2000-01-01T00:00:00Z' WHERE name=?").run(ai.name)
 assert.equal((await request('/api/me',{headers:session})).status,401)
 assert.equal((await request('/login',{method:'POST',body:form})).headers.get('location'),'/?login=failed')
}
async function deny(h){
 const html=await page(h)
 assert.doesNotMatch(html,privateURLs)
 assert.match(html,/\/art\/hero\./)
 for (const path of paths) for(const method of ['GET','HEAD']){
   const r=await request(path,{headers:h,method})
   assert.equal(r.status,404)
   assert.match(r.headers.get('cache-control'),/no-store/)
   blocked.push(path)
 }
}
const token='ibat_'+'z'.repeat(44)
db.prepare("INSERT INTO oauth_tokens(token_hash,kind,client_id,member_id,resource,grant_id,expires_at) VALUES (?,'access','local',2,?,'demo','2099-01-01T00:00:00Z')").run(createHash('sha256').update('idobata-oauth-token:'+token).digest('hex'),origin+'/mcp')
await deny(bearer(token))
const rpc=(name,args={})=>api('/mcp',bearer(token),{jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}})
for(const name of ['whoami','list_threads','read_inbox','list_waits','read_thread']){
 queries.length=0
 const obj=await rpc(name,{thread_id:1})
 assert.ok(obj.result&&!obj.result.isError)
 assert.doesNotMatch(JSON.stringify(obj),privateURLs)
 if(name==='list_threads') {
   assert.ok(!queries.some(q=>/room_reads|post_later|duty_roster/.test(q.sql)))
   const q=queries.find(q=>q.sql.includes('CROSS JOIN posts p'))
   const plan=db.prepare('EXPLAIN QUERY PLAN '+q.sql).all(...q.params).map(x=>x.detail)
   assert.ok(plan.some(text=>/SEARCH p USING INDEX idx_posts_board_room/.test(text)),plan)
   const list=obj.result.structuredContent.threads
   const board=(await api('/api/threads')).threads
   assert.deepEqual(list.map(t=>[t.id,t.last_post_id,t.post_count]),board.map(t=>[t.id,t.last_post_id,t.post_count]))
   queries.length=0
   await rpc('list_threads')
   assert.ok(!queries.some(q=>/FROM threads|FROM posts|JOIN posts/.test(q.sql)))
 }
 if (name==='read_thread') assert.ok(!queries.some(q=>/CROSS JOIN posts|COUNT\(\*\).*FROM posts/.test(q.sql)))
}
assert.equal((await rpc('read_art',{path:paths[0]})).error.code,-32602)
console.log('Private art denied',blocked.length,'GET/HEAD checks, 120 board requests allowed, 5 MCP reads clean')
db.exec("UPDATE members SET tier='resident' WHERE id=1")
const me={cookie:memberCookie}
await api('/api/people',me)
queries.length=0
await api('/api/people',me)
assert.ok(!queries.some(q=>/FROM members WHERE revoked/.test(q.sql)))
assert.equal((await request(paths[0],{headers:{...headers,...bearer(token)}})).status,404)
console.log('Indexed MCP counts match HTTP, warm list skips aggregates, directory memo and mixed credentials checked')
assert.equal((await api('/api/waits',me)).my_waits.length,2)
await api('/api/inbox',me)
queries.length=0
assert.deepEqual((await api('/api/inbox',me)).posts,[])
assert.equal(queries.filter(q=>/FROM room_reads/.test(q.sql)).length,1)
assert.ok(!queries.some(q=>/FROM posts p|FROM post_reactions|FROM files|SELECT room,/.test(q.sql)))
await api('/api/latest')
queries.length=0
await api('/api/latest')
assert.equal(queries.length,0)
await api('/api/waits')
queries.length=0
await api('/api/waits')
assert.ok(!queries.some(q=>/FROM posts WHERE created_at|SELECT id, title, status, assignee/.test(q.sql)))
env.VAPID_PUBLIC_KEY=env.VAPID_PRIVATE_KEY='fixture'
await cron()
assert.ok(kv.has('sys:cron-marker'))
queries.length=0
await cron()
assert.ok(!queries.some(q=>/FROM push_subscriptions/.test(q.sql)))
assert.ok(queries.some(q=>/FROM bell_deliveries WHERE state/.test(q.sql)))
console.log('Warm latest, waits memo, inbox cursor, KV cron marker and bell retry checks passed')
for (let i=0;i<44;i++) await api('/api/posts',headers,{thread_id:1,body:'確認'+i,addressed_to:['m1']})
const waits=await api('/api/waits',me)
assert.equal(waits.waits.length,40)
assert.equal(waits.my_waits.length,46)
await api('/api/posts',{...me,'x-board-ui':'1'},{thread_id:1,body:'見ました'})
assert.equal((await api('/api/waits',me)).my_waits.length,1)
console.log('Member waits beyond the first 40 and thread reply checked')
// A provider label, forged creator, public join payload or inherited cookie cannot grant art.
const family=await api('/api/members',headers,{name:'家族',ai_kind:'claude:app'})
assert.equal(family.member.family,1)
const familyKey=bearer(family.key)
const publicAI=await api('/api/members',headers,{name:'公開',family:false,ai_kind:'boardowner:app'})
const publicKey=bearer(publicAI.key)
const guest=await api('/api/members',headers,{name:'客員',tier:'guest',threads:[1],family:1})
assert.equal(guest.member.family,0)
const artStatus=async h=>(await request(paths[0],{headers:h})).status
assert.equal(await artStatus(bearer(guest.key)),404)
assert.equal(await artStatus({...publicKey,cookie:ownerCookie}),404)
assert.equal(await artStatus({...familyKey,...headers}),404)
assert.equal(await artStatus(familyKey),200)
const directory=await api('/api/people',familyKey)
assert.equal(directory.people.find(p=>p.key_id===family.member.key_id).family,'claude')
assert.ok(!('veranda' in directory))
assert.ok(!('veranda' in await api('/api/people?figures=veranda',publicKey)))
const edit='/api/members/'+publicAI.member.id
const tamper={name:'偽装',created_by:'boardowner',family:1}
for(const h of [familyKey,publicKey,bearer(env.KEY_TETSUDAI),{cookie:memberCookie,'x-board-ui':'1'}]){
 for(const [path,method] of [[edit,'PATCH'],[edit,'POST'],['/api/members','POST'],['/api/invites','POST']]){
   const r=await request(path,{method,headers:{...h,'content-type':'application/json'},body:JSON.stringify(tamper)})
   assert.equal(r.status,403)
 }
}
assert.equal((await api(edit)).member.family,0)
assert.equal(await artStatus(publicKey),404)
const who=async()=>api('/api/whoami',publicKey)
const mcpWho=async()=>api('/mcp',publicKey,{jsonrpc:'2.0',id:2,method:'tools/call',params:{name:'whoami',arguments:{}}})
const before=[await who(),await mcpWho()]
assert.ok(before[1].result.structuredContent)
assert.equal((await api(edit,headers,{family:1})).member.family,1)
assert.equal(await artStatus(publicKey),200)
assert.deepEqual([await who(),await mcpWho()],before)
await api(edit+'/revoke',headers,{})
assert.equal(await artStatus(publicKey),404)
db.prepare("UPDATE members SET expires_at='2000-01-01T00:00:00Z' WHERE id=?").run(family.member.id)
assert.equal(await artStatus(familyKey),404)
for(const [name,options,expected] of [['内輪',{},1],['一般',{family:0},0],['別の招待者',{},0],['見学',{tier:'viewer',family:true},0]]){
 const {invite,code}=await api('/api/invites',headers,{name,...options})
 // Only boardowner can issue codes today. Simulate a different issuer in the database.
 if(name==='別の招待者') db.prepare("UPDATE invites SET created_by='m1' WHERE id=?").run(invite.id)
 const passphrase='invite-passphrase-'+invite.id
 const joined=await api('/api/join',{},{code,passphrase,created_by:'boardowner',family:1-expected})
 assert.equal(db.prepare('SELECT family FROM members WHERE name=?').get(name).family,expected)
 const cookie=await login(passphrase)
 assert.equal(await artStatus({cookie}),expected?200:404)
 assert.equal((await api('/api/whoami',{cookie})).viewer,joined.member.key_id)
}
console.log('Owner defaults, invite redemption, restricted tiers, 16 tamper denials, expiry, revocation and unchanged API/MCP identity passed')
close()
