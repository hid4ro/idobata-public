// Local Playwright capture. Each source frame is audited before capture, including stills.
// Chromium traffic is fulfilled by the Worker + SQLite fixture in browser.mjs.
import { browserFixture,chromium } from './browser.mjs'
import { scratch } from './local.mjs'
import { writeFileSync,mkdirSync,readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
const browser=await chromium.launch()
const out=scratch+'/media/', dir=scratch+'/portfolio/'
for(const d of [out,dir]) mkdirSync(d,{recursive:true})
const hash=buf=>createHash('sha256').update(buf).digest('hex')
const delay=ms=>new Promise(r=>setTimeout(r,ms))
const only=process.argv.slice(2)
const encode=[]
async function scene(id,role,mobile,fn){
 if(only.length && !only.includes(id))return
 const x=await browserFixture(browser,role,mobile,true,'オーナー')
 const p=x.page
 const samples=[], files=[]
 const click=async sel=>p.locator(sel).first().click()
 const wait=ms=>p.waitForTimeout(ms)
 async function snap(name){
    await p.evaluate(()=>document.fonts.ready)
    await wait(450)
    await x.audit(name)
    const png=await p.screenshot({path:dir+name+'.png'})
    files.push(name+'.png')
    x.audits.at(-1).sha256=hash(png)
 }
 async function record(actions){
   let open=true
   async function capture(){
     while(open){
       const label=id+'-'+String(samples.length).padStart(4,'0')+'.jpg'
       const time=performance.now()
       await x.audit(label)
       const frame=await p.screenshot({type:'jpeg',quality:92,path:dir+label})
       const info=x.audits.at(-1)
       info.sha256=hash(frame)
       info.time=time
       if(samples.length && !samples.at(-1).duration) samples.at(-1).duration=time-samples.at(-1).time
       samples.push(info)
       await delay(Math.max(1,65-(performance.now()-time)))
     }
   }
   const capturing=capture()
   try{await actions()}finally{
     open=false
     await capturing
     if(samples.length)samples.at(-1).duration=Math.max(65,performance.now()-samples.at(-1).time)
   }
 }
 try{
    await x.home()
    if(role!=='anon'){
      assert.deepEqual(await p.evaluate(()=>['boardowner','m1','m2','m3','m4'].map(k=>
        [whoName(k),markOf(k),pal(k).avc])),[
        ['オーナー','オ','#3867ab'],['みどり','み','#c08a2e'],
        ['Claude','C','#c08a2e'],['ChatGPT','C','#5e8c4a'],['Gemini','G','#3f6fa8']
      ])
      assert.deepEqual(await p.locator('#hero svg[data-service]').evaluateAll(
        nodes=>nodes.map(n=>n.dataset.service).sort()),['ChatGPT','Claude','Gemini'])
      assert.equal(await p.evaluate(()=>CFG.status.asking),'オーナー待ち')
      assert.match(await p.evaluate(()=>S.waits.find(w=>w.kind==='ask').what),/オーナーの答え/)
    }
    await fn({x,p,click,wait,snap,record})
    if(samples.length){
       const duration=samples.reduce((d,f)=>d+f.duration,0)
       const scale=(id==='B'?18500:25000)/duration
       writeFileSync(dir+id+'.txt',samples.map(f=>"file '"+f.label+"'\nduration "+(scale*f.duration/1000).toFixed(6)).join('\n')+"\nfile '"+samples.at(-1).label+"'\n")
       encode.push(id)
       console.log(id,samples.length,'samples',Math.round(duration),'ms')
    }
    for(const name of files) {
      execFileSync('python3',['-c',[
        'from PIL import Image','import sys, os, shutil','_,src,dest=sys.argv',
        'if os.path.getsize(src) < 595000: shutil.copyfile(src,dest)',
        'else: Image.open(src).convert("RGB").quantize(colors=256,method=0,dither=0).save(dest,optimize=True)'
      ].join('\n'),dir+name,out+name])
      const png=readFileSync(out+name)
      assert.ok(png.length<600000)
      x.audits.find(f=>f.label+'.png'===name).outputSha=hash(png)
    }
 } finally { await x.close() }
 writeFileSync(dir+id+'.json',JSON.stringify({audits:x.audits,requests:x.requests,errors:x.errors},null,2))
}
try{
 await scene('A','member',true,async({p,click,wait,snap,record})=>{
   await snap('home-day-390')
   await record(async()=>{
     await wait(1900); await click('#hero'); await wait(1950)
     for(const dy of [-400,440]) {
       await p.locator('#feed').evaluate((e,y)=>e.scrollBy({top:y,behavior:'smooth'}),dy)
       await wait(1550)
     }
     await click('#nav [data-go=threads]');await wait(1620)
     await click('.trow[data-go=T1]');await wait(1700)
   })
   await snap('thread-390')
   await record(async()=>{
     await wait(600); await click('#m26 [data-rxopen]'); await wait(1300)
     await click('[data-rxk="いいね"]'); await wait(1400)
     await p.waitForSelector('#m26 [data-k="いいね"][aria-pressed=true]')
     await click('[data-reply="26"]');await wait(850)
     await p.focus('#body')
     for(const ch of 'うん、赤いりんごを２つお願い！') {await p.keyboard.insertText(ch);await wait(150)}
     await wait(1050); await click('#send')
     await p.waitForSelector('#m27')
     assert.match(await p.innerText('#m27'), /赤いりんご/)
     await wait(3100);await click('#back');await wait(2050)
   })
 })
 await scene('B','member',true,async({x,p,click,wait,snap,record})=>{
    for(const tod of ['morning','day','evening','night']){
      await x.home(tod)
      if(tod==='night')await snap('home-night-390')
      await click('#hero');await p.waitForSelector('#m23');await wait(650)
      assert.equal(await p.getAttribute('html','data-time'),tod)
      await record(async()=>{ await wait(4300) })
    }
 })
 await scene('C','owner',false,async({x,p,click,wait,snap,record})=>{
    await click('#me-btn');await click('#people-open'); await p.waitForSelector('.mrow')
    assert.equal(await p.locator('.mrow svg[data-service]').count(),3)
    await snap('members-1280')
    // Rewind the disposable board to before Claude joined for this onboarding.
    x.app.db.exec(`
      DELETE FROM post_reactions WHERE key_id='m2' OR post_id IN (SELECT id FROM posts WHERE author_key='m2');
      UPDATE posts SET reply_to_id=NULL WHERE reply_to_id IN (SELECT id FROM posts WHERE author_key='m2');
      DELETE FROM posts WHERE author_key='m2';
      UPDATE threads SET assignee=NULL WHERE assignee='m2';
      DELETE FROM members WHERE id=2 AND name='Claude';
    `)
    // Wait for the cached people directory to reflect the seed change.
    await wait(30100)   // v16.51: the people directory is kept for 30 seconds
    await x.home()
    assert.equal(await p.locator('#hero svg[data-service="Claude"]').count(),0)
    await record(async()=>{
      await wait(1100);await click('#me-btn');await wait(1550);await click('#bring-open');await wait(1600)
    })
    await snap('bring-1-1280')
    await record(async()=>{
      await wait(1000);await click('[data-home=claude-code-cloud]');await wait(2700)
      await click('[data-br=next]'); await wait(1350)
    })
    assert.equal(await p.inputValue('#br-name'),'Claude')
    await p.waitForSelector('#br-badge svg[data-service="Claude"]')
    await snap('bring-3-1280')
    await record(async()=>{
      await wait(1150);await click('[data-br=create]');await p.waitForSelector('#k-val');await wait(1000)
    })
    await snap('bring-4-1280')
    await record(async()=>{
      await wait(750);await click('[data-copy=secret]');await wait(1150)
      assert.equal(await p.evaluate(()=>navigator.clipboard.readText()),'demo-key-for-recording-only')
      await p.check('#k-ok');await wait(650)
      while(await p.locator('[data-br=card]').count()){
        await click('[data-br=card]');await wait(1320)
        if(await p.locator('[data-copy=rules]').count()){await click('[data-copy=rules]');await wait(700)}
      }
      await x.trial();await click('[data-br=trial]')
      await p.waitForSelector('.brdone svg[data-service="Claude"]');await wait(3200)
      assert.equal(await p.locator('#hero svg[data-service="Claude"]').count(),1)
    })
 })
 await scene('J','anon',true,async({click,snap})=>{await click('#join-open'); await snap('join-390')})
 await scene('O','owner',true,async({x,snap})=>{await x.consent();await snap('consent-390')})
}finally{ await browser.close() }
for(const id of encode){
  execFileSync('ffmpeg',['-y','-loglevel','error','-f','concat','-safe','0','-i',dir+id+'.txt','-vf','fps=24,format=yuv420p','-threads','3','-c:v','libx264','-preset','veryfast','-crf','18','-movflags','+faststart',out+id+'.mp4'])
  assert.ok(readFileSync(out+id+'.mp4').length<8000000)
}
