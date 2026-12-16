// v16.1（そうだん）：DB の見張りの試験。env.DB の見張りは「@ が 1 つでもあれば」文全体を通すので、
// 文ごとではなく「掲示板の表（0013 で board_id を足した 18 表）への参照が 1 つずつ @ で絞られているか」を、ソースの全部の prepare() で確かめる。
//  ・env.DB：掲示板の表は @table か、書き込みの対象（INSERT は @col/@val、UPDATE/DELETE は @scope）か、@pScope で絞る別名 p だけ
//  ・siteDB で掲示板の表を素で読み書きする文は、わざと絞らない物（秘密のハッシュで引く・掃除）だけ。下の一覧と違えば失敗する（増えたら見直してから一覧に足す）
//  ・SQL が変数の prepare() も、決まった数だけ（中身は手で見た）
import {readFileSync,readdirSync} from 'node:fs'
import {join} from 'node:path'
import assert from 'node:assert/strict'
const root=process.cwd()
const TABLES=readFileSync(join(root,'migrations/0013_boards.sql'),'utf8').match(/ALTER TABLE \w+ ADD COLUMN board_id/g).map(s=>s.split(' ')[2])
const skip=new Set(['build.js','inputs.cjs','sw.js','sw-kill.js','readable-diff.js','icons.js'])
const files=[...readdirSync(join(root,'build')).filter(f=>f.endsWith('.js')&&!skip.has(f)).map(f=>'build/'+f),
  ...readdirSync(join(root,'build/server')).filter(f=>f.endsWith('.js')).map(f=>'build/server/'+f)]
// v16.2：\${NAME} の定数は、ソースの const NAME = "…" / `…` の中身に置き換えて見る（見つからない物は X のまま、一覧で数える）
const CONSTS={}
for(const f of files){
  const text=readFileSync(join(root,f),'utf8')
  for(const m of text.matchAll(/\bconst ([A-Z][A-Z0-9_]*) = (`[^`]*`|"[^"]*"|'[^']*');/g)) CONSTS[m[1]]=m[2].slice(1,-1)
  for(const m of text.matchAll(/\b([A-Z][A-Z0-9_]*) = (\d+(?:\s*\*\s*\d+)*)\s*[,;]/g)) if(!(m[1] in CONSTS)) CONSTS[m[1]]=m[2]
}
const unknownConsts=new Set()
// From an index just after "prepare(", collect string-literal text until the matching ")".
function sqlAt(src,i){
  let depth=1,out='',dyn=false
  while(i<src.length&&depth>0){
    const c=src[i]
    if(c==='"'||c==="'"){let j=i+1;while(src[j]!==c){if(src[j]==='\\')j++;j++}out+=src.slice(i+1,j);i=j+1;continue}
    if(c==='`'){let j=i+1;while(src[j]!=='`'){
        if(src[j]==='\\'){out+=src[j+1];j+=2;continue}
        if(src[j]==='$'&&src[j+1]==='{'){let d=1;j+=2;const s=j;while(d){if(src[j]==='{')d++;else if(src[j]==='}')d--;j++}
          const expr=src.slice(s,j-1).trim();
          if(/^[A-Z][A-Z0-9_]*$/.test(expr)){if(expr in CONSTS)out+=' '+CONSTS[expr]+' ';else{unknownConsts.add(expr);out+=' X '}}
          else{out+=' ${'+expr+'} ';dyn=true}
          continue}
        out+=src[j];j++}
      i=j+1;continue}
    if(c==='/'&&src[i+1]==='/'){while(src[i]!=='\n')i++;continue}
    if(c==='(')depth++
    else if(c===')')depth--
    else if(/[A-Za-z_]/.test(c)&&depth===1&&!/[\s+,]/.test(src[i-1]??' ')===false){}
    if(depth>0&&/[A-Za-z_$]/.test(c)){let j=i;while(/[\w$.]/.test(src[j]))j++;const w=src.slice(i,j);if(depth===1)dyn=true,out+=' {'+w+'} ';i=j;continue}
    i++
  }
  return {sql:out,dyn}
}

function statements(text,file){
  const out=[],re=/\b(env\.DB|siteDB|DB|db)\.prepare\(/g
  let m
  while((m=re.exec(text))){
    const {sql}=sqlAt(text,m.index+m[0].length)
    out.push({file,line:text.slice(0,m.index).split('\n').length,via:m[1],sql:sql.replace(/\s+/g,' ').trim()})
  }
  return out
}
function unscoped(r){
  const s=r.sql.replace(/'[^']*'/g,"''")
  const target=(s.match(/^\s*(?:INSERT(?: OR \w+)? INTO|UPDATE|DELETE FROM)\s+(\w+)/i)||[])[1]
  const bare=[]
  for(const t of TABLES){
    let k=[...s.matchAll(new RegExp('(^|[^@\\w])'+t+'\\b','g'))].length
    if(!k)continue
    if(t===target){k--
      const scoped=r.via!=='siteDB'&&(/^\s*INSERT/i.test(s)?(/@col/.test(s)&&/@val/.test(s)):/@(scope|pScope)\b/.test(s))
      if(!scoped)bare.push(t+(r.via==='siteDB'?'(書く)':''))}
    if(k>0&&/@pScope/.test(s)&&new RegExp('\\b'+t+' p\\b').test(s))k--
    if(k>0&&t==='members'&&/duty_roster/.test(s)&&!/(FROM|JOIN|INTO|UPDATE) members\b/i.test(s))k=0
    if(k>0)bare.push(t)
  }
  // v16.2：@scope / @pScope のすぐ後に OR が来る文は、絞りが外れるので失敗にする（括弧で包む書き方も、この文には無い）
  if(/@(scope|pScope)\s+OR\b/i.test(s)||/\bOR\s+@(scope|pScope)\b/i.test(s))bare.push('@scope OR')
  return bare
}
let ok=0
const check=(cond,label,detail)=>{assert.ok(cond,label+(detail?'\n'+detail:''));ok++;console.log('  ok  ',label)}

// 見張りの試験そのものが穴を見つけられるか（わざと悪い文を作って確かめる）
const planted=[
  'env.DB.prepare("SELECT * FROM @posts WHERE id IN (SELECT post_id FROM files)")',
  'env.DB.prepare(`UPDATE threads SET status = ? WHERE id = ?`)',
  'env.DB.prepare("INSERT INTO posts (author, body) VALUES (?, ?)")',
  'env.DB.prepare("DELETE FROM sessions WHERE token_hash = ? AND @scope OR 1")',
  'env.DB.prepare("SELECT COUNT(*) FROM @threads t JOIN member_threads mt ON mt.thread_id = t.id")',
].map(src=>statements(src,'planted')[0])
const caught=planted.map(r=>unscoped(r).length>0)
const sitePlanted=statements('siteDB.prepare("UPDATE posts SET body = ? WHERE id = ?")','planted')[0]
check(caught.every(Boolean)&&unscoped(sitePlanted).length>0,'わざと入れた絞り忘れ（副問い合わせ・UPDATE・INSERT・@scope OR・JOIN・siteDB から書く）を見つける',JSON.stringify(caught))

const all=files.flatMap(f=>statements(readFileSync(join(root,f),'utf8'),f))
check(all.length>=200,'prepare() を '+all.length+' か所読んだ')
const bad=all.filter(r=>r.via!=='siteDB'&&unscoped(r).length)
check(!bad.length,'env.DB の文は、掲示板の表をすべて @ で絞っている',bad.map(r=>r.file+':'+r.line+' '+unscoped(r)+' | '+r.sql.slice(0,160)).join('\n'))

const SITE=[
  "build/bell.js|bell_deliveries(書く)|UPDATE bell_deliveries SET state = 'pending' WHERE",
  "build/bell.js|bell_deliveries|SELECT * FROM bell_deliveries WHERE state = 'pendi",
  "build/bell.js|bell_tickets|SELECT * FROM bell_tickets WHERE ticket_hash = ?",
  "build/members.js|invites|SELECT board_id FROM invites WHERE code_hash IN (?",
  "build/members.js|members|SELECT * FROM members WHERE key_hash IN ( ${hs.map",
  "build/members.js|members|SELECT * FROM members WHERE key_hash IN ( ${slots}",
  "build/oauth.js|bell_tickets(書く)|DELETE FROM bell_tickets WHERE expires_at < strfti",
  "build/oauth.js|oauth_codes(書く)|DELETE FROM oauth_codes WHERE expires_at < strftim",
  "build/oauth.js|oauth_codes|SELECT * FROM oauth_codes WHERE code_hash = ?",
  "build/oauth.js|oauth_tokens(書く)|DELETE FROM oauth_tokens WHERE expires_at < strfti",
  "build/oauth.js|oauth_tokens|SELECT * FROM oauth_tokens WHERE token_hash = ?",
  "build/oauth.js|oauth_tokens|SELECT * FROM oauth_tokens WHERE token_hash = ? AN",
  "build/oauth.js|oauth_tokens|SELECT * FROM oauth_tokens WHERE token_hash = ? AN",
  "build/reads-duty.js|post_later(書く)|DELETE FROM post_later WHERE until < strftime('%Y-",
  "build/server/accounts.js|members|SELECT 1 FROM members WHERE kind = 'human' AND low",
  "build/server/accounts.js|sessions(書く)|INSERT INTO sessions(board_id,token_hash,key_id,ke",
  "build/server/auth.js|sessions|SELECT * FROM sessions WHERE token_hash = ?",
  "build/server/auth.js|sessions|SELECT * FROM sessions WHERE token_hash = ?",
  "build/server/files.js|files(書く)|DELETE FROM files WHERE board_id = ? AND id = ? AN",
  "build/server/files.js|files(書く)|DELETE FROM files WHERE id = ? AND post_id IS NULL",
  "build/server/files.js|files|SELECT * FROM files WHERE post_id IS NULL AND crea",
  "build/server/runtime-end.js|push_subscriptions|DELETE FROM board_jobs WHERE board_id=? AND NOT EX"
].sort()
const site=all.filter(r=>r.via==='siteDB'&&unscoped(r).length).map(r=>r.file+'|'+unscoped(r).join(',')+'|'+r.sql.slice(0,50)).sort()
check(JSON.stringify(site)===JSON.stringify(SITE),'siteDB で掲示板の表を素で読み書きする文は、見直し済みの '+SITE.length+' 本だけ',
  'now:\n'+site.join('\n'))
const dynamic=all.filter(r=>!/\b(SELECT|INSERT|UPDATE|DELETE|WITH|PRAGMA|CREATE)\b/i.test(r.sql)).map(r=>r.file+'|'+r.sql.split(' ')[0]).sort()
check(JSON.stringify(dynamic)===JSON.stringify(['build/mcp.js|{sql}','build/server/boards.js|{boardSQL}','build/server/cache.js|{TOP_SQL}','build/server/threads.js|{THREAD_SELECT}','build/server/threads.js|{THREAD_SELECT}']),
  'SQL が変数の prepare() は、手で見た 5 か所だけ（mcp の sql・見張りそのもの・TOP_SQL・THREAD_SELECT×2）',dynamic.join('\n'))
check(!unknownConsts.size,'SQL の中の \${定数} は、全部ソースの中身に置き換えて見た',[...unknownConsts].join(','))
console.log(ok+' ok / 0 fail')
