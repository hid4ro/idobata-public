// v16.4: S7 (key-header failures are counted per client and locked after 60 in 15 minutes)
// and S8 (per-response script nonce instead of 'unsafe-inline', no framing).
import assert from 'node:assert/strict'
import {fixture,key,origin} from './security_local.mjs'

let ok=0, bad=0
const check=(label,cond)=>{console.log(cond?'  ok  ':'  FAIL',label);cond?ok++:bad++}
const f=await fixture({})
try{
  const {call,env,one,login,db}=f
  const ip=a=>({'cf-connecting-ip':a})
  const rows=()=>one('SELECT COUNT(*) n FROM login_failures').n

  // ── S7 ──
  const before=rows()
  for(let i=0;i<5;i++) assert.equal((await call('/api/me',{...key(env.BOARD_KEY),...ip('198.51.100.1')})).status,200)
  check('correct keys write no failure rows',rows()===before)
  const codes=[]
  for(let i=0;i<60;i++) codes.push((await call('/api/me',{...key('wrong-'+i),...ip('198.51.100.2')})).status)
  check('59 wrong keys are 401, the 60th is 429',codes.slice(0,59).every(c=>c===401)&&codes[59]===429)
  check('locked client is refused even with the right key',(await call('/api/me',{...key(env.BOARD_KEY),...ip('198.51.100.2')})).status===429)
  check('locked client is refused with a member-shaped key too',(await call('/api/me',{...key('ibk_'+'a'.repeat(40)),...ip('198.51.100.2')})).status===429)
  check('another client with the right key still works',(await call('/api/me',{...key(env.BOARD_KEY),...ip('198.51.100.1')})).status===200)
  check('Bearer failures are counted the same way',(await call('/api/me',{authorization:'Bearer nope',...ip('198.51.100.3')})).status===401&&rows()===before+61)
  const r=await call('/login',{origin,...ip('198.51.100.2')},{username:'',password:f.pass},'form')
  check('key failures do not lock the passphrase login of that client',(r.headers.get('location')||'')==='/')
  const body=await (await call('/api/me',{...key('wrong-x'),...ip('198.51.100.2')})).json()
  check('429 explains the wait without echoing the key',/15分/.test(body.error||'')&&!JSON.stringify(body).includes('wrong-x'))

  // ── S8 ──
  const cookie=await login(f.pass)
  const pages=[['page',await call('/',{cookie})],['page again',await call('/',{cookie})],['login',await call('/',{})]]
  const nonces=[]
  for(const [name,res] of pages){
    const csp=res.headers.get('content-security-policy')||'', html=await res.text()
    const n=(/script-src[^;]*'nonce-([A-Za-z0-9_-]{16,})'/.exec(csp)||[])[1]
    nonces.push(n)
    const tags=html.match(/<script\b[^>]*>/gi)||[]
    check(name+': script-src has a nonce and no unsafe-inline',!!n&&!/script-src[^;]*unsafe-inline/.test(csp))
    check(name+': frame-ancestors none, object-src none, X-Frame-Options DENY',/frame-ancestors 'none'/.test(csp)&&/object-src 'none'/.test(csp)&&res.headers.get('x-frame-options')==='DENY'&&res.headers.get('x-content-type-options')==='nosniff')
    check(name+': every inline script carries that nonce',tags.length===2&&tags.every(t=>t===`<script nonce="${n}">`)&&!html.includes('data-n>'))
  }
  check('each response gets a fresh nonce',new Set(nonces).size===nonces.length)
  env.TURNSTILE_SITEKEY='0x4AAAAAAAfixture'
  const t=await call('/',{})
  const tcsp=t.headers.get('content-security-policy')||''
  check('Turnstile landing keeps the nonce and adds only its host',/script-src https:\/\/challenges\.cloudflare\.com 'nonce-/.test(tcsp)&&/frame-src https:\/\/challenges\.cloudflare\.com/.test(tcsp)&&!/unsafe-inline'[^;]*;[^;]*frame/.test(tcsp.replace(/style-src[^;]*/,'')))
  db.exec("UPDATE members SET name=name")
}catch(e){bad++;console.error('ERROR',e.stack)}finally{f.close()}
console.log(`${ok} ok / ${bad} fail`)
if(bad) process.exit(1)
