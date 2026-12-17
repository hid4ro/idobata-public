// Evaluate foreground colors on the painted backgrounds under individual glyphs.
import {browserFixture,chromium} from './browser.mjs'
import {scratch,root} from './local.mjs'
import {writeFileSync,mkdirSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
const browser=await chromium.launch()
const dir=scratch+'/pixels/'
mkdirSync(dir,{recursive:true})
const records=[]
try{
for(const role of ['member','owner','anon']){
 const x=await browserFixture(browser,role,true)
 const p=x.page
 await p.emulateMedia({reducedMotion:'reduce'})
 async function snap(label,selector){
   await x.audit(label)
   const file=dir+label
   const runs=await p.evaluate(async selector=>{
     await document.fonts.ready
     const runs=[]
     for(const el of document.querySelectorAll(selector)){
       if(!el.getClientRects().length)continue
       const cs=getComputedStyle(el)
       if(cs.visibility==='hidden'||el.closest('[hidden],.sr')||cs.opacity==='0')continue
       for(const n of el.childNodes){
         if(n.nodeType!==3||!n.nodeValue.trim())continue
         const r=document.createRange()
         r.selectNodeContents(n)
         for(const a of r.getClientRects()){
           if(a.top<0||a.bottom>innerHeight||a.width<2||a.height<5)continue
           const top=document.elementFromPoint(a.x+a.width/2,a.y+a.height/2)
           if(!el.closest('.pbadge,.av') && top && !el.contains(top) && !top.contains(el))continue
           const target=parseFloat(cs.fontSize)>=24 || (parseFloat(cs.fontSize)>=18.67 && +cs.fontWeight>=700)?3:4.5
           runs.push({t:n.nodeValue.trim().slice(0,15),rect:[a.left,a.top,a.right,a.bottom].map(x=>Math.round(x*devicePixelRatio)),fg:cs.color,target})
         }
       }
     }
     return runs
   },selector)
   const st=await p.addStyleTag({content:'*{transition:none!important;animation-play-state:paused!important;caret-color:transparent!important;text-shadow:none!important}'})
   await p.screenshot({path:file+'.png'})
   const mask=await p.addStyleTag({content:'*{-webkit-text-fill-color:transparent!important}'})
   await p.screenshot({path:file+'-bg.png'})
   await mask.evaluate(e=>e.remove());await st.evaluate(e=>e.remove())
   records.push({file,runs})
 }
 const click=s=>p.locator(s).first().click()
 for(const tod of ['morning','day','evening','night']){
   await x.home(tod)
   if(role==='member'){
     await snap(tod+'-member','.pfw b,.av b,#hero-sub,.wrow *,.ytag')
     await click('.slip[data-go=T1]');await p.waitForSelector('#m26')
     await snap(tod+'-thread','.av b,.hbadge,#boardowner-chip,.tbar-who b,#m26 .nm,#m26 .to')
   }else if(role==='owner'){
     await click('#me-btn');await click('#people-open');await p.waitForSelector('.mrow')
     await snap(tod+'-people','#people-sheet *')
     await click('[data-pgo=bring]');await snap(tod+'-bring','#bring-sheet *')
     await click('[data-home=claude-code-cloud]');await snap(tod+'-type','#bring-sheet *')
     await click('[data-br=next]');await snap(tod+'-name','#bring-sheet *')
     await click('[data-br=create]');await p.waitForSelector('#k-val')
     await snap(tod+'-key','#bring-sheet *')
     await x.consent(tod);await snap(tod+'-consent','main *')
   }else{
     await click('#join-open');await snap(tod+'-join','#join-sheet *')
   }
 }
 await x.close()
}
}finally{await browser.close()}
writeFileSync(dir+'records.json',JSON.stringify(records))
execFileSync('python3',[root+'tests/pixels.py',dir+'records.json'],{stdio:'inherit'})
