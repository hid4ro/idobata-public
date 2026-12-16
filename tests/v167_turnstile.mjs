// v16.7：siteverify の答え方ごとに、登録の返事が分かれることを確かめる（本番で 4xx が JSON 付きで返った時の扱い）
import {setup} from './boards-fixture.mjs'
import assert from 'node:assert/strict'
const f=await setup()
let checks=0
const ok=(v,label)=>{assert.ok(v,label);checks++;console.log('  ok  ',label)}
try {
  const {signup,one}=f
  const base=globalThis.fetch
  const quiet=console.error;console.error=()=>{}
  const answer=(status,obj)=>{globalThis.fetch=async(url,init)=>{
    if(init&&init.redirect!==undefined&&!['follow','manual'].includes(init.redirect))throw new TypeError('Invalid redirect value')
    return typeof obj==='string'?new Response(obj,{status}):Response.json(obj,{status})
  }}
  const call=async()=>{const r=await signup('T'+Math.random().toString(36).slice(2,8));return {status:r.status,error:(await r.json()).error}}
  answer(400,{success:false,'error-codes':['invalid-input-secret']})
  let r=await call()
  ok(r.status===503&&r.error.includes('鍵の設定'),'400 + invalid-input-secret says the key setting is being checked')
  answer(200,{success:false,'error-codes':['invalid-input-secret']})
  r=await call()
  ok(r.status===503&&r.error.includes('鍵の設定'),'200 + invalid-input-secret says the same')
  answer(400,{success:false,'error-codes':['invalid-input-response']})
  r=await call()
  ok(r.status===403&&r.error==='本人確認をやり直してね','400 + invalid-input-response asks to redo the check')
  answer(200,{success:false,'error-codes':['timeout-or-duplicate']})
  r=await call()
  ok(r.status===403,'timeout-or-duplicate asks to redo the check')
  answer(502,'<html>bad gateway</html>')
  r=await call()
  ok(r.status===503&&r.error.endsWith('（502）'),'a non-JSON 502 says it could not connect, with the status')
  answer(302,{success:true})
  r=await call()
  ok(r.status===503,'a redirect is not followed and is not a success')
  globalThis.fetch=async()=>{throw new TypeError('network')}
  r=await call()
  ok(r.status===503&&r.error==='本人確認につながらなかったよ。もう一度試してね','a thrown fetch says it could not connect, without a status')
  answer(200,{success:true,hostname:'evil.example',action:'signup'})
  r=await call()
  ok(r.status===403,'a token for another hostname is refused')
  answer(200,{success:true,action:'login'})
  r=await call()
  ok(r.status===403,'a token for another action is refused')
  ok(one('SELECT COUNT(*) n FROM accounts').n===0,'none of the above created an account')
  console.error=quiet
  globalThis.fetch=base
  r=await signup('Passes')
  ok(r.status===201,'the normal answer still signs up')
  console.log(checks+' ok, 0 failed')
} finally { await f.close?.() }
