// Fixed, synthetic board for the HTTP matrix. Each role starts with fresh module caches.
import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import {fixture, origin} from './local.mjs'
import {fixedSQL, schema, sha} from './baseline.mjs'

export const roles=['none','legacy-owner','legacy-ai','resident','family','guest','viewer','suspended','expired']
export const png=readFileSync('tests/fixtures/upload-16.png')
export const file='testattachment01'
export const icon='/icon/boardowner.'+sha(png).slice(0,10)+'.png'
export const figure='/figure/m1.'+sha(png).slice(0,10)+'.png'
export const invite='ABCDE-FGHJK-LMNPQ-RSTUV'
export const ticket='ibbt_'+'t'.repeat(43)
export const access='ibat_'+'a'.repeat(43)
export const verifier='v'.repeat(43)
export const auth={client_id:'ibc_localfixture',response_type:'code',redirect_uri:'https://app.test/cb',
  code_challenge:Buffer.from(sha(verifier),'hex').toString('base64url'),code_challenge_method:'S256'}
const keys=['resident','family','guest','viewer','suspended','expired','proxy','bell']
const key=name=>'ibk_'+sha('test-'+name).slice(0,43)
const future='2026-12-15T00:00:00Z',past='2026-12-01T00:00:00Z'
export async function board(role) {
  const db=new DatabaseSync(':memory:')
  db.exec(fixedSQL(schema))
  const app=fixture(db,{sqlText:fixedSQL})
  const {env,kv,metadata}=app
  Object.assign(env,{BOARD_KEY:'synthetic-owner',KEY_TETSUDAI:'synthetic-agent',KEY_TSUNAGI:'synthetic-other',
    KEY_MIMAWARI:'synthetic-relay',BELL_SECRET:'synthetic-bell',BELL_TEST_ORIGIN:origin,
    PUSH_TEST_ORIGIN:origin,VAPID_PUBLIC_KEY:'synthetic-public',VAPID_PRIVATE_KEY:'synthetic-private'})
  const sql=(q,...args)=>db.prepare(q).run(...args)
  db.exec(`INSERT INTO threads(title,created_by,proposed_to,proposed_by)
    VALUES ('室A','boardowner','m3','boardowner'),('室B','tetsudai',NULL,NULL);
    INSERT INTO posts(author,author_key,body,thread_id,addressed_to)
    VALUES ('合成','tetsudai','A',1,'オーナー'),('合成','tetsudai','B',2,NULL),('合成','tetsudai','C',NULL,NULL);`)
  for(const [i,name] of keys.entries()){
    const tier=['guest','viewer'].includes(name)?name:'resident'
    const connect=name==='proxy'?'box':name==='bell'?'bell':'direct'
    sql(`INSERT INTO members(name,kind,tier,connect,scope,key_hash,created_by,family,revoked_at,expires_at,webhook_url,last_seen_at)
      VALUES (?,'ai',?,?,?,?,'boardowner',?,?,?,?,?)`,name,tier,connect,tier==='viewer'?'threads':'all',
      connect==='direct'?'h0:'+sha('idobata-member-key:'+key(name)):null,Number(name==='family'),
      name==='suspended'?past:null,name==='expired'?past:future,connect==='bell'?origin+'/bell':null,new Date().toISOString())
    if(tier!=='resident') sql('INSERT INTO member_threads(member_id,thread_id) VALUES (?,1)',i+1)
  }
  sql("INSERT INTO invites(code_hash,name,created_by,expires_at) VALUES (?,'新規','boardowner',?)",
    sha('idobata-invite:'+invite.replaceAll('-','')),future)
  sql('INSERT INTO bell_tickets(ticket_hash,member_id,thread_id,expires_at) VALUES (?,8,1,?)',
    sha('idobata-bell-ticket:'+ticket),future)
  sql("INSERT INTO oauth_clients(client_id,client_name,redirect_uris,token_endpoint_auth_method) VALUES (?,'test',?,'none')",
    auth.client_id,JSON.stringify([auth.redirect_uri]))
  sql(`INSERT INTO oauth_codes(code_hash,client_id,member_id,redirect_uri,code_challenge,scope,resource,approved_by,expires_at)
    VALUES (?,?,1,?,?,'board',?,'boardowner',?)`,sha('idobata-oauth-code:test'),auth.client_id,auth.redirect_uri,
    auth.code_challenge,origin+'/mcp',future)
  sql(`INSERT INTO oauth_tokens(token_hash,kind,client_id,member_id,resource,grant_id,expires_at)
    VALUES (?,'access',?,1,?,?,?)`,sha('idobata-oauth-token:'+access),auth.client_id,origin+'/mcp','a'.repeat(64),future)
  sql(`INSERT INTO files(id,kv_key,post_id,author_key,filename,content_type,size)
    VALUES (?,?,1,'tetsudai','test.png','image/png',?)`,file,'f/'+file,png.length)
  const buf=png.buffer.slice(png.byteOffset,png.byteOffset+png.length)
  kv.set('f/'+file,buf)
  for(const [type,id] of [['figure','m1'],['icon','boardowner']]) {
    const meta={type:'image/png',hash:sha(png).slice(0,10),at:past,w:16,h:16,alpha:true}
    kv.set(type+':'+id,buf)
    metadata.set(type+':'+id,meta)
    kv.set(type+'meta:'+id,JSON.stringify(meta))
  }
  const password=role==='legacy-owner'?env.BOARD_KEY:role==='legacy-ai'?env.KEY_TETSUDAI:role==='none'?'':key(role)
  const login=new URLSearchParams({username:role,password})
  const headers=password?{'x-board-key':password}:{}
  let cookie=''
  if(!['none','suspended','expired'].includes(role)) {
    const r=await app.request('/login',{method:'POST',body:login})
    cookie=r.headers.get('set-cookie').split(';')[0]
  }
  const csrf=sha(['idobata-consent',sha(cookie.split('=')[1]||''),auth.client_id,auth.redirect_uri,auth.code_challenge,''].join('\n'))
  return {...app,role,headers,login,cookie,csrf,password}
}
