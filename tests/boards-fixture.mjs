import {fixture,random,origin,ui} from './security_local.mjs'
import assert from 'node:assert/strict'
export function configure(env) {
  Object.assign(env,{KEY_PEPPER:random(), TURNSTILE_SECRET:random(), TURNSTILE_SITEKEY:'local'})
  globalThis.fetch=async(url,init)=>{
    // v16.6：本番の Workers と同じく、follow と manual 以外の redirect は送る前に TypeError にする
    if(init&&init.redirect!==undefined&&!['follow','manual'].includes(init.redirect))throw new TypeError('Invalid redirect value, must be one of "follow" or "manual"')
    assert.equal(String(url),'https://challenges.cloudflare.com/turnstile/v0/siteverify')
    assert.ok(init.body.get('secret')===env.TURNSTILE_SECRET)
    return Response.json({success:init.body.get('response')==='checked',hostname:new URL(origin).hostname,action:'signup'})
  }
}
export async function setup(){
  const f=await fixture()
  configure(f.env)
  const signup=(name,password=random(),more={})=>f.call('/signup',{origin},{username:name,password,confirm:password,'cf-turnstile-response':'checked',...more})
  async function owner(name,password){
    const r=await signup(name,password)
    assert.equal(r.status,201)
    const cookie=r.headers.get('set-cookie').split(';')[0]
    return ui(cookie)
  }
  return {...f,signup,ownerFor:owner}
}
