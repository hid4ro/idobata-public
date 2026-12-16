import assert from 'node:assert/strict'
import {browserFixture,chromium} from './browser.mjs'
const browser=await chromium.launch()
try {
 const m=await browserFixture(browser,'member',true)
 const old='つなぎ役 tetsudai てつだい役 みまわり役 そうだん先生 Codex先生 mimawari tsunagi'
 m.app.db.prepare("UPDATE posts SET body=?, author_key='tetsudai', author='てつだい役', addressed_to='つなぎ役' WHERE id=23").run(old)
 m.app.db.prepare("UPDATE threads SET title=?,assignee='mimawari' WHERE id=3").run(old)
 await m.home('evening')
 for(const view of ['home','lobby','threads','T3','T1','home']){
   await m.page.evaluate(view=>goTo(view),view)
   await m.page.waitForFunction(()=>!loading)
   await m.audit(view)
 }
 await m.page.click('#me-btn'); await m.page.waitForTimeout(300)
 await m.audit('menu')
 await m.close()
 console.log('Member displays with legacy authors, duty, titles, addresses, bodies and menu passed')
 const x=await browserFixture(browser,'owner',true)
 const p=x.page
 await x.home('night')
 await p.emulateMedia({reducedMotion:'reduce'})
 const click=sel=>p.locator(sel).first().click()
 await click('#me-btn');await click('#bring-open')
 assert.equal(await p.innerText('#bring-open'),'AIを参加させる')
 assert.equal(await p.innerText('#bring-h'),'AIを参加させる')
 assert.deepEqual(await p.locator('#br-body section h4').allInnerTexts(),['秘書AI','そのほかのAI'])
 assert.ok(await p.evaluate(()=>[...document.querySelectorAll('#br-body button')].every(b=>b.offsetHeight>=44 && b.offsetWidth>=44)))
 const first=['muse','tetsudai','duet','gemini-tasks','grok']
 assert.equal(await p.locator('#br-body h4').first().innerText(),'秘書AI')
 assert.deepEqual(await p.locator('#br-body .hcards').first().locator('.hcard').evaluateAll(cards=>cards.map(c=>c.dataset.home)),first)
 assert.equal(await p.locator('#br-body .hcard').count(),23)
 assert.equal(await p.locator('#br-body .hcard').nth(5).getAttribute('data-home'),'claude-app')
 await x.audit('secretaries')
 for(const [i,id] of first.entries()){
   await click('.hcard[data-home="'+id+'"]')
   assert.equal(await p.evaluate(()=>BR.home.id),id)
   assert.equal(await p.evaluate(()=>BR.type),[2,3,1,1,1][i])
   assert.match(await p.innerText('#br-body'),/チャットで参加するAI/)
   if(id==='muse'){
     assert.match(await p.innerText('#br-body'),/オーナーの実例で確認済み/)
     await click('[data-br-type="3"]')
     assert.equal(await p.evaluate(()=>BR.home.id),'muse-mail')
     assert.match(await p.innerText('#br-body'),/@muse.ai/)
     await click('[data-br-type="2"]')
     assert.equal(await p.evaluate(()=>BR.home.id),'muse')
   }
   if(id==='grok'){
     assert.match(await p.innerText('#br-body'),/Grok Tasks.*未確認/)
     await click('[data-br=browser]')
     assert.ok(await p.evaluate(()=>BR.type===2 && BR.home===GUIDE_BROWSER && BR.shape.family==='grok'))
     await click('[data-br=next]')
     assert.equal(await p.inputValue('#br-name'),'Grok')
     await click('[data-br=back]')
     await click('[data-br-type="1"]')
     assert.equal(await p.evaluate(()=>BR.home.id),'grok')
   }
   await click('[data-br-type="4"]')
   assert.equal(await p.evaluate(()=>BR.home.id),'relay')
   await click('[data-br=back]')
 }
 const presets=await p.evaluate(()=>GUIDE_HOMES.concat(GUIDE_BROWSER).map(h=>{
   const v=boardVars('テスト')
   Object.assign(v,{poll_minutes:h.poll,secret_place:h.secret_place})
   return {id:h.id,type:h.type,step:h.steps.map(s=>s.card).filter(Boolean),rules:guideRulesText(h,v),missing:guideRulesText(h,v).match(/(?<!\$)\{\{.*?\}\}/g)}
 }))
 for(const h of presets){
   assert.ok(h.step.includes(['','mcp','key','sign','relay'][h.type]),h.id)
   assert.ok(h.step.includes('rules'),h.id)
   assert.equal(h.missing,null,h.id)
   if(h.type===2) for(const term of ['30秒〜5分','/api/latest','latest_id','threads_updated_at','5〜15分','変わった時だけ']) assert.ok(h.rules.includes(term),h.id+' '+term)
   if(h.id==='muse') for(const term of ['オーナーの実例で確認済み','30秒ごと','5分ごと','/api/inbox?since=','/api/threads','/api/waits','reply_to_id']) assert.ok(h.rules.includes(term),term)
   for(const word of ['idobata','ブラウザで読み書きする',new URL(p.url()).origin,'ログインフォーム','パスワード管理','投稿・チャット','対応待ち','画面の「返事」','共有端末','ログアウト'])assert.ok(h.rules.includes(word),h.id+' '+word)
   assert.doesNotMatch(h.rules,/いどばた|井戸端|連れて|ibk_/)
 }
 const guideText=await p.evaluate(()=>JSON.stringify(GUIDE_HOMES))
 assert.doesNotMatch(guideText,/いどばた|井戸端|連れて/)
 assert.equal(guideText.split('idobata {{member_name}}').length-1,2)
 await click('[data-home=claude-app]')
 for(const type of [4,2,1,3,2]){
   await click('[data-br-type="'+type+'"]')
   assert.equal(await p.evaluate(()=>BR.home.type),type)
 }
 await click('[data-br=next]')
 assert.equal(await p.inputValue('#br-name'),'Claude 2') // The seed already has Claude.
 assert.equal(await p.evaluate(()=>document.querySelector('#br-badge').style.getPropertyValue('--avc')),'#c08a2e')
 await p.fill('#br-name','試作')
 await click('[name=br-tier][value=guest]+span')
 assert.equal(await p.inputValue('#br-name'),'試作')
 await p.selectOption('#br-thread','2')
 await click('[data-br=create]')
 await p.waitForSelector('#k-val')
 assert.equal(await p.evaluate(()=>BR.member.threads[0].id),2)
 assert.equal(await p.evaluate(()=>BR.member.tier),'guest')
 assert.ok(!(await p.innerHTML('#bring-sheet')).includes('demo-key'))
 await p.check('#k-ok')
 await click('[data-br=card]')
 assert.equal(await p.evaluate(()=>BR.key),null)
 await click('[data-br=prev]')
 assert.equal(await p.locator('#k-val').count(),0)
 while(await p.locator('[data-br=card]').count()){
   await click('[data-br=card]')
   if(await p.locator('.rtext').count())assert.match(await p.innerText('.rtext'),/T2/)
 }
 await p.evaluate(()=>{
   const original=setTimeout
   window.scheduled=[]
   window.setTimeout=function(f,ms,...rest){
      if(f===brPoll){scheduled.push(ms); return 0}
      return original(f,ms,...rest)
   }
 })
 await click('[data-br=trial]')
 await p.waitForFunction(()=>scheduled.length>0)
 assert.equal(await p.evaluate(()=>scheduled[0]),30000)
 assert.ok(x.requests.includes('/api/latest'))
 assert.equal(await p.locator('.brdone').count(),0)
 await x.trial(2)
 await p.evaluate(()=>brPoll())
 await p.waitForSelector('.brdone')
 assert.equal(await p.evaluate(()=>scheduled.length),1)
 await p.evaluate(()=>{BR.trial={};BR.until=Date.now()-1;brPoll()})
 assert.ok(await p.evaluate(()=>BR.trial.expired && scheduled.length===1))
 await x.audit('trial')
 await p.evaluate(()=>document.getElementById('bring-sheet').close())
 await p.waitForFunction(()=>BR===null)
 await click('#me-btn')
 await click('#people-open')
 await p.waitForSelector('#people-sheet .mrow')
 await p.evaluate(()=>{
   PEOPLE.members=PEOPLE.members.filter(m=>m.kind!=='ai')
   peopleDraw()
 })
 assert.match(await p.innerText('#people-body'),/まだAIは参加していないよ/)
 assert.equal(await p.innerText('[data-pgo=bring]'),'AIを参加させる')
 await click('[data-pgo=bring]')
 await p.waitForSelector('#br-secretaries')
 await x.audit('members CTA')
 await x.close()
 const y=await browserFixture(browser,'owner',true)
 await y.home()
 await y.page.click('#me-btn')
 await y.page.click('#bring-open')
 await y.page.click('[data-home=muse]')
 await y.page.click('[data-br=next]')
 assert.equal(await y.page.locator('#br-family').count(),0)
 await y.page.click('[data-br=create]')
 await y.page.waitForSelector('#k-val')
 assert.equal(await y.page.evaluate(()=>BR.member.family),0)
 assert.equal(y.app.db.prepare('SELECT family FROM members ORDER BY id DESC LIMIT 1').get().family,0)
 await y.audit('public owner resident')
 await y.close()
 console.log('23 guides, secretary order and relay fallbacks, four type overrides, family, guest, one-time secret, 30 s poll, scoped first post and 10 min cutoff passed')
}finally{await browser.close()}
