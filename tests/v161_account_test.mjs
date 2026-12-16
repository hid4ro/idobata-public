import assert from 'node:assert/strict'
import {chromium} from './browser.mjs'
import {setup} from './boards-fixture.mjs'
import {origin, random, ui, sha} from './security_local.mjs'

const register='/api/passkey/register-options', list='/api/passkey/list'
const remove='/api/passkey/delete', change='/api/account/password'
const f=await setup()
try {
  const {api,call,one,db,login}=f
  const password=random(), next=random(), wrong=random()
  const a=await f.ownerFor('First',password), b=await f.ownerFor('Second',wrong)
  const other=ui(await login(password,'First'))
  const legacy=ui(await login(f.env.BOARD_KEY)), member=ui(await login(f.pass))
  const bot=await api('/api/members',a,{name:'Helper'})
  const helper=ui(await login(bot.key,bot.member.name))
  const before=one('SELECT * FROM accounts WHERE name=?','First')
  const board=one('SELECT id FROM boards WHERE owner_id=?',before.id).id
  const update={current:password,next,confirm:next}
  const addKey=(name,id=random())=>{
    db.prepare("INSERT INTO passkeys(credential_id,account_id,public_key,counter,created_at) SELECT ?,id,'{}',0,created_at FROM accounts WHERE name=?").run(id,name)
    return id
  }
  const id=addKey('First'), foreign=addKey('Second')
  const posts=[[register,{password}],[remove,{id,password}],[change,update]]
  async function rejected(path,h,body,status,error) {
    const r=await call(path,h,body)
    assert.equal(r.status,status,path)
    if(error) assert.equal((await r.json()).error,error)
  }
  const legacyState=()=>db.prepare('SELECT * FROM sessions WHERE board_id=1 ORDER BY token_hash').all()
  const original=legacyState()
  for(const h of [legacy,member,helper,{...f.owner,...ui('')},ui('')]){
    for(const [path,body] of [[list],...posts]) await rejected(path,h,body,403)
  }
  for(const h of [legacy,member]) assert.ok(!(await (await call('/',h)).text()).includes('id="passkey-box"'))
  for(const [path,body] of posts){
    await rejected(path,{cookie:a.cookie,origin},body,403)
    await rejected(path,{...a,origin:'https://elsewhere.test'},body,403)
    await rejected(path,{...a,'sec-fetch-site':'cross-site'},body,403)
  }
  assert.equal(one('SELECT COUNT(*) n FROM login_failures').n,0)
  console.log('Legacy sessions, members, non-session requests and POST origin/header checks passed')

  const limited={...a,'cf-connecting-ip':'192.0.2.10'}
  await rejected(register,limited,{},400,'合言葉が違うよ')
  for(let i=0;i<9;i++) await rejected(register,limited,{password:wrong},400,'合言葉が違うよ')
  assert.equal(one('SELECT COUNT(*) n FROM login_failures').n,20)   // v16.2：接続元ごと 10 ＋ アカウントごと 10
  for(const [path,body] of posts) await rejected(path,limited,body,429,'15分ほど待ってね')
  const blocked=await call('/login',limited,{username:'First',password},'form')
  assert.equal(blocked.headers.get('location'),'/?login=locked')
  assert.equal(one('SELECT COUNT(*) n FROM passkey_challenges').n,0)
  // v16.2：アカウントごとにも数えるので、ほかの接続元からでも聞き直しは止まる。ログインそのものは止めない
  await rejected(register,a,{password},429,'15分ほど待ってね')
  db.prepare('DELETE FROM login_failures WHERE ip_hash = ?').run(sha('idobata-account-recheck:'+before.id))
  const options=await api(register,a,{password})
  assert.ok(options.challenge && options.user.id===before.id)
  assert.deepEqual(options.excludeCredentials.map(c=>c.id),[id])
  console.log('Missing and wrong passphrases, shared ten-failure lockout and independent IP passed')

  const keys=async h=>(await api(list,{cookie:h.cookie})).passkeys
  assert.deepEqual(await keys(a),[{id,created_at:before.created_at}])
  assert.deepEqual((await keys(b)).map(k=>k.id),[foreign])
  await rejected(remove,a,{id},400,'合言葉が違うよ')
  await rejected(remove,a,{id,password:wrong},400,'合言葉が違うよ')
  await rejected(remove,a,{id:foreign,password},404)
  await rejected(remove,a,{id:random(),password},404)
  assert.equal((await keys(a)).length,1)
  await api(remove,a,{id,password})
  assert.deepEqual(await keys(a),[])
  const keep=[addKey('First'),addKey('First')].sort()
  await rejected(change,a,{...update,current:wrong},400,'合言葉が違うよ')
  assert.equal(one('SELECT COUNT(*) n FROM login_failures').n,16)   // v16.2：失敗 3 回 × 接続元とアカウントの 2 行
  for(const value of [next.slice(0,11),'🌱'.repeat(11),next.repeat(5)]){
    await rejected(change,a,{current:password,next:value,confirm:value,removePasskeys:true},400)
  }
  await rejected(change,a,{...update,confirm:wrong},400)
  assert.ok((await call('/api/me',other)).ok)
  await api(change,a,update)
  const after=one('SELECT * FROM accounts WHERE id=?',before.id)
  assert.ok(before.pass_salt!==after.pass_salt && before.pass_verifier!==after.pass_verifier)
  assert.equal(after.pass_iters,before.pass_iters)
  assert.equal(one('SELECT COUNT(*) n FROM sessions WHERE board_id=? AND key_id=?',board,'u'+board).n,1)
  assert.equal(one('SELECT COUNT(*) n FROM passkey_challenges WHERE account_id=?',before.id).n,0)
  assert.equal((await api('/api/me',a)).viewer,'u'+board)
  await rejected('/api/me',other,undefined,401)
  assert.ok((await call('/api/me',helper)).ok)   // 参加者のログインは消さない
  const old=await call('/login',{origin},{username:'First',password},'form')
  assert.equal(old.headers.get('location'),'/?login=failed')
  const fresh=ui(await login(next,'First'))
  assert.deepEqual((await keys(fresh)).map(k=>k.id).sort(),keep)
  const last=random().slice(0,12)
  await api(change,fresh,{current:next,next:last,confirm:last,removePasskeys:true})
  assert.deepEqual(await keys(fresh),[])
  await rejected('/api/me',a,undefined,401)
  assert.deepEqual((await keys(b)).map(k=>k.id),[foreign])
  assert.ok((await call('/api/me',b)).ok)
  assert.deepEqual(legacyState(),original)
  for(const h of [legacy,member]) assert.ok((await call('/api/me',h)).ok)
  console.log('Two-account list/delete, password validation and rotation, board session revocation, optional key removal and unchanged board 1 passed')
} finally {await f.flush();f.close()}

const browser=await chromium.launch({args:['--disable-background-networking']})
const app=await setup(), base='https://board.test'
try {
  const password=random(), next=random(), owner=await app.ownerFor('Browser',password)
  const worker=(await app.worker).default
  const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,
    locale:'ja-JP',timezoneId:'Asia/Tokyo',serviceWorkers:'block',reducedMotion:'reduce'})
  const page=await context.newPage(), errors=[]
  let expectedFailure
  page.setDefaultTimeout(7000)
  page.on('pageerror',e=>errors.push(e.message))
  const cdp=await context.newCDPSession(page)
  await cdp.send('WebAuthn.enable')
  await cdp.send('WebAuthn.addVirtualAuthenticator',{options:{protocol:'ctap2',transport:'internal',
    hasResidentKey:true,hasUserVerification:true,isUserVerified:true,automaticPresenceSimulation:true}})
  await context.route('**/*',async route=>{
    const req=route.request(), url=new URL(req.url())
    if(url.origin!==base){errors.push('external request');return route.abort()}
    const r=await worker.fetch(new Request(url,{method:req.method(),headers:await req.allHeaders(),body:req.postDataBuffer()}),app.env,app.ctx)
    if(!r.ok && !(url.pathname===expectedFailure && r.status===400)) errors.push(url.pathname+' '+r.status)
    await route.fulfill({status:r.status,headers:Object.fromEntries(r.headers),body:Buffer.from(await r.arrayBuffer())})
  })
  async function menu(){
    await page.waitForSelector('#home-bring')
    await page.click('#me-btn')
    await page.waitForSelector('#passkey-add')
  }
  async function openOwner(){
    const [name,value]=owner.cookie.split('=')
    await context.addCookies([{name,value,url:base,secure:true,httpOnly:true,sameSite:'Strict'}])
    await page.goto(base)
    await menu()
  }
  const row=page.locator('#passkey-list li')
  async function add(){
    await page.fill('#passkey-password',password)
    await page.click('#passkey-add')
    await row.waitFor()
    assert.match(await row.innerText(),/登録日[\s\S]*消す/)
    assert.ok(!(await row.innerText()).includes(app.one('SELECT credential_id FROM passkeys').credential_id))
    assert.ok(!(await page.inputValue('#passkey-password')))
  }
  async function passkeyLogin(status){
    await context.clearCookies()
    await page.goto(base)
    expectedFailure=status===400?'/api/passkey/login':undefined
    const result=page.waitForResponse(base+'/api/passkey/login')
    await page.click('#passkey-login')
    assert.equal((await result).status(),status)
  }
  await openOwner()
  await add()
  await passkeyLogin(201)
  await menu()
  await page.fill('#passkey-password',password)
  await row.getByRole('button',{name:'消す'}).click()
  await row.waitFor({state:'detached'})
  await passkeyLogin(400)
  await page.waitForSelector('#key-err:not(:empty)')
  assert.ok(!(await context.cookies()).some(c=>c.name==='__Host-idobata'))
  await openOwner()
  await add()
  await page.click('#passkey-box summary')
  const checkbox=page.getByLabel('登録したパスキーもすべて消す')
  assert.equal(await checkbox.isChecked(),false)
  await page.fill('#password-current',password)
  await page.fill('#password-next',next)
  await page.fill('#password-confirm',next)
  await checkbox.check()
  await page.click('#password-change')
  await page.waitForSelector('#password-result:not(:empty)')
  await row.waitFor({state:'detached'})
  assert.equal(await checkbox.isChecked(),false)
  assert.ok(await page.locator('#passkey-box input[type=password]').evaluateAll(inputs=>inputs.every(i=>!i.value)))
  assert.deepEqual((await app.api(list,owner)).passkeys,[])
  await passkeyLogin(400)
  await page.waitForSelector('#key-err:not(:empty)')

  // Rotate the password after challenge consumption, during WebAuthn key validation.
  await openOwner()
  const subtle=crypto.subtle, importKey=subtle.importKey, last=random()
  let rotated=false
  subtle.importKey=async function(format,...args){
    if(format==='jwk'){
      await app.api(change,owner,{current:next,next:last,confirm:last,removePasskeys:true})
      rotated=true
    }
    return importKey.call(this,format,...args)
  }
  try {
    expectedFailure='/api/passkey/register'
    await page.fill('#passkey-password',next)
    const result=page.waitForResponse(base+expectedFailure)
    await page.click('#passkey-add')
    assert.equal((await result).status(),400)
    assert.ok(rotated)
    assert.deepEqual((await app.api(list,owner)).passkeys,[])
  } finally {subtle.importKey=importKey}
  assert.deepEqual(errors,[])
  console.log('Chromium WebAuthn login, deletion, fresh login refusal, remove-all checkbox and in-flight registration cancellation passed')
} finally {await browser.close();await app.flush();app.close()}
