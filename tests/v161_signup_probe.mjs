// v16.1 の直しの確かめ（そうだん）：
//  (2) ログイン前の login-options は passkey_challenges に書かない。登録の challenge は持ち主ひとりにつき 5 つまで
//  (3) 名前が使われているかは、Turnstile が通った後にだけ答える
//  (4) 登録した名前で合言葉が違う時は、参加者の照合（24k）を飛ばす。名前が無い時も同じ手間（36k）。
//      同じ名前の人の参加者がいる時だけ、参加者の照合も続ける
import {setup} from './boards-fixture.mjs'
import {random,origin,ui} from './security_local.mjs'
import assert from 'node:assert/strict'

let ok=0
const check=(cond,label)=>{assert.ok(cond,label);ok++;console.log('  ok  ',label)}
const subtle=globalThis.crypto.subtle, derive=subtle.deriveBits.bind(subtle)
let iters=0
subtle.deriveBits=async(alg,...rest)=>{if(alg&&alg.name==='PBKDF2')iters+=alg.iterations;return derive(alg,...rest)}
async function counted(fn){iters=0;const r=await fn();return {r,iters}}

const f=await setup()
try {
  const {one,signup,ownerFor}=f
  const pass=random()
  const owner=await ownerFor('Taken',pass)
  const pk=(path,headers,body={})=>f.call('/api/passkey/'+path,{origin,'x-board-ui':'1',...headers},body)

  // (3)
  check((await signup('Taken',random(),{'cf-turnstile-response':'wrong'})).status===403,'(3) 使われている名前でも、本人確認が通らなければ 403（409 で名前の有無を教えない）')
  check((await signup('taken',random())).status===409,'(3) 本人確認が通った後は、大小違いの同じ名前に 409')

  // (2)
  const before=one('SELECT COUNT(*) n FROM passkey_challenges').n
  for(let i=0;i<20;i++){
    const r=await pk('login-options')
    if(i===0){
      check(r.status===200,'(2) login-options は 200')
      check(/^__Host-idobata-webauthn=[\w-]+\.\d{10};/.test(r.headers.get('set-cookie')||''),'(2) cookie は nonce と期限')
      check(/^[\w-]{43}$/.test((await r.json()).challenge),'(2) challenge は 32 バイトの base64url')
    }
  }
  check(one('SELECT COUNT(*) n FROM passkey_challenges').n===before,'(2) ログイン前に 20 回呼んでも passkey_challenges に 1 行も書かない')
  const bad=await f.call('/api/passkey/login',{origin,'x-board-ui':'1',cookie:'__Host-idobata-webauthn=abc.9999999999'},{id:'x',clientDataJSON:Buffer.from(JSON.stringify({type:'webauthn.get',challenge:'A'.repeat(43),origin})).toString('base64url'),authenticatorData:'AA',signature:'AA',userHandle:'x'})
  check(bad.status===400,'(2) 合わない合図・遠すぎる期限は 400')
  const reg=[]
  for(let i=0;i<6;i++) reg.push((await pk('register-options',owner,{password:pass})).status)
  check(reg.slice(0,5).every(s=>s===200)&&reg[5]===429,'(2) 登録の challenge は 5 つまで、6 つ目は 429（'+reg.join(',')+'）')
  check(one("SELECT COUNT(*) n FROM passkey_challenges WHERE session_hash IS NOT 'used'").n===5,'(2) 表に残る登録の challenge は 5 行')

  // (4)
  const tryLogin=(username,password)=>f.call('/login',{origin},{username,password},'form')
  const wrongName=await counted(()=>tryLogin('Taken',random()))
  check(wrongName.r.headers.get('location')==='/?login=failed','(4) 登録した名前で違う合言葉は failed')
  check(wrongName.iters===36000,'(4) 登録した名前で違う合言葉：計算は 36k だけ（'+wrongName.iters+'）')
  const noName=await counted(()=>tryLogin('Nobody',random()))
  check(noName.iters===36000,'(4) 無い名前でも同じ 36k（'+noName.iters+'）')
  const good=await counted(()=>tryLogin('Taken',pass))
  check(good.r.headers.get('location')==='/','(4) 正しい合言葉ならログインできる')

  // 同じ名前の人の参加者がいる時は、参加者の照合も続ける
  f.db.prepare("INSERT INTO members (board_id,name,kind,tier,connect,created_by) VALUES (1,'Taken','human','resident','person','boardowner')").run()
  const both=await counted(()=>tryLogin('Taken',random()))
  check(both.iters===60000,'(4) 同じ名前の人の参加者がいれば、参加者の照合も続ける（'+both.iters+'）')
  check(both.r.headers.get('location')==='/?login=failed','(4) その時も違う合言葉は failed')

  // v16.2
  let ipN=0
  const fromIP=(username,password)=>f.call('/login',{origin,'cf-connecting-ip':'198.51.100.'+(++ipN)},{username,password},'form')
  const keyTaken=await counted(()=>fromIP('Taken','ibk_'+random()))
  const keyNobody=await counted(()=>fromIP('Nobody','ibk_'+random()))
  check(keyTaken.iters===keyNobody.iters,'(A) ibk_ で始まる合言葉は、名前があっても無くても同じ手間（'+keyTaken.iters+' / '+keyNobody.iters+'）')
  check((await signup('KeyLike','ibk_'+random())).status===400,'(A) ibk_ で始まる合言葉では登録できない')
  const zw=await counted(()=>fromIP('Ta\u200Bken',random()))
  check(zw.iters===60000,'(B) 見えない字を挟んだ名前でも、同じ名前の人の参加者がいれば参加者の照合を続ける（'+zw.iters+'）')
  const wide=await counted(()=>fromIP('Ｔａｋｅｎ',random()))
  check(wide.iters===60000,'(B) 全角で打った名前でも同じ（'+wide.iters+'）')
  const owner2=await ownerFor('Recheck',random())
  const reg2=(ip,password)=>f.call('/api/passkey/register-options',{...owner2,'cf-connecting-ip':ip},{password})
  for(let i=0;i<10;i++) await reg2('203.0.113.'+(i+1),random())
  const locked=await reg2('203.0.113.99',random())
  check(locked.status===429,'(細) 聞き直しの失敗は、接続元を変えてもアカウントごとに 10 回で止まる（'+locked.status+'）')
} finally {f.close(); subtle.deriveBits=derive}
console.log(ok+' ok / 0 fail')
