import assert from 'node:assert/strict'
import {chromium} from './browser.mjs'
import {setup} from './boards-fixture.mjs'
import {random} from './security_local.mjs'
import {mkdirSync} from 'node:fs'
const out='.local/tests'
const capture=process.argv.includes('--capture')
const browser=await chromium.launch({args:['--disable-background-networking']})
const base='https://board.test'
try {
  for (const width of [390,1280]) {
    const f=await setup(), alg=width===390?-7:-257
    const worker=(await f.worker).default
    const context=await browser.newContext({viewport:{width,height:width===390?844:800},deviceScaleFactor:1,
      isMobile:width===390,hasTouch:width===390,locale:'ja-JP',timezoneId:'Asia/Tokyo',serviceWorkers:'block',reducedMotion:'reduce'})
    const page=await context.newPage()
    page.setDefaultTimeout(6000)
    const cdp=await context.newCDPSession(page)
    await cdp.send('WebAuthn.enable')
    await cdp.send('WebAuthn.addVirtualAuthenticator',{options:{protocol:'ctap2',transport:'internal',
      hasResidentKey:true,hasUserVerification:true,isUserVerified:true,automaticPresenceSimulation:true}})
    const errors=[]
    page.on('pageerror',e=>errors.push(e.message))
    const input=random()
    globalThis.fetch=async(url,init)=>{
      assert.equal(String(url),'https://challenges.cloudflare.com/turnstile/v0/siteverify')
      assert.ok(init.body.get('secret')===f.env.TURNSTILE_SECRET)
      return Response.json({success:init.body.get('response')==='checked',hostname:'board.test',action:'signup'})
    }
    let assertion,register,loginHeaders
    await context.route('**/*',async route=>{
      const req=route.request(), url=new URL(req.url())
      if(url.origin==='https://challenges.cloudflare.com')return route.fulfill({contentType:'application/javascript',body:`
        window.turnstile={render(box){
          box.innerHTML='<p class="dnote">動作テスト用の本人確認</p><input type="hidden" name="cf-turnstile-response" value="checked">';
          return 'local';
        },reset(){}};`})
      if(url.origin!==base){errors.push('external request');return route.abort()}
      const options={method:req.method(),headers:await req.allHeaders(),body:req.postDataBuffer()}
      const r=await worker.fetch(new Request(url,options),f.env,f.ctx)
      if(url.pathname.endsWith('/passkey/login')) {assertion=options.body;loginHeaders=options.headers}
      if(url.pathname.endsWith('/passkey/register')) register=options
      if(!r.ok) errors.push(url.pathname+' '+r.status)
      let body=Buffer.from(await r.arrayBuffer())
      if(url.pathname.endsWith('/register-options')){
        const opts=JSON.parse(body)
        assert.deepEqual(opts.pubKeyCredParams.map(p=>p.alg),[-7,-257])
        opts.pubKeyCredParams=opts.pubKeyCredParams.filter(p=>p.alg===alg)
        body=Buffer.from(JSON.stringify(opts))
      }
      return route.fulfill({status:r.status,headers:Object.fromEntries(r.headers),body})
    })
    async function shot(label) {
      assert.deepEqual(errors,[])
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true)
      if(!capture)return
      mkdirSync(out,{recursive:true})
      await page.evaluate(()=>document.fonts.ready)
      await page.screenshot({path:out+'/v16-'+label+'-'+width+'.png',animations:'disabled',caret:'hide'})
    }
    try {
      await page.goto(base+'/?tod=day')
      await page.waitForSelector('#join-open')
      await shot('landing')
      await page.click('#signup-open')
      await page.waitForSelector('#challenge p')
      await shot('signup')
      await page.fill('#signup-name','すず')
      await page.fill('#signup-pass',input)
      await page.fill('#signup-confirm',input)
      await page.click('#signup-go')
      await page.waitForSelector('#home-bring')
      assert.equal(await page.evaluate(()=>CFG.board),false)
      assert.equal(await page.evaluate(()=>S.posts.length),0)
      for(const tod of ['night','day']){
        await page.goto(base+'/?tod='+tod)
        await page.waitForSelector('#home-bring')
        await shot('empty-'+tod)
      }
      await page.click('#me-btn')
      await page.waitForSelector('#passkey-add')
      await shot('passkey')
      if(capture){await page.evaluate(()=>document.querySelector('#passkey-box details').open=true);await shot('passkey-change');await page.evaluate(()=>document.querySelector('#passkey-box details').open=false)}
      await page.fill('#passkey-password',input)
      await page.click('#passkey-add')
      await page.waitForFunction(()=>document.querySelector('#passkey-result').textContent.length)
      if(capture){await page.waitForSelector('#passkey-list li');await shot('passkey-list')}
      assert.deepEqual(errors,[])
      assert.ok(register)
      assert.equal(JSON.parse(f.one('SELECT public_key FROM passkeys').public_key).kty,alg===-7?'EC':'RSA')
      const replay=async(action,opts)=>worker.fetch(new Request(base+'/api/passkey/'+action,opts),f.env,f.ctx)
      assert.equal((await replay('register',register)).status,400)
      await context.clearCookies()
      await page.goto(base)
      await page.click('#passkey-login')
      await page.waitForSelector('#home-bring')
      assert.equal(await page.evaluate(()=>PUB.me.name),'すず')
      assert.ok(assertion)
      await page.click('#home-bring')
      assert.equal(await page.locator('#br-body .hcard').count(),23)
      await page.click('[data-home=muse]')
      assert.ok((await page.innerText('#br-body')).includes('専用の鍵で GET /api/latest'))
      await page.click('[data-br=next]')
      assert.equal(await page.locator('#br-family').count(),0)
      await page.click('[data-br=create]')
      await page.waitForSelector('#k-val')
      assert.equal(await page.evaluate(()=>BR.member.family),0)
      assert.equal((await replay('login',{method:'POST',headers:loginHeaders,body:assertion})).status,400)
      assert.ok(f.one('SELECT counter FROM passkeys').counter>0)
      assert.deepEqual(errors,[])
      console.log(width,alg===-7?'ES256':'RS256','signup, empty board, registration, discoverable login, replay refusal passed')
    } catch(err) {
      console.log('Browser issues',errors,await page.locator('#signup-error,#passkey-result,#key-err').allTextContents())
      throw err
    } finally {await context.close();await f.flush();f.close()}
  }
} finally { await browser.close() }
