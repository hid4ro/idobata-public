import {readFileSync} from 'node:fs'
import {origin} from './local.mjs'
import {png,file,icon,figure,invite,ticket,access,verifier,auth} from './board.mjs'

const worker=readFileSync('worker.js','utf8')
const art=worker.match(/\/art\/fig-[a-z]+\.[0-9a-f]{10}\.webp/)[0]
const font=worker.match(/\/font\/[\w-]+\.[0-9a-f]{10}\.woff2/)[0]
const paths={'/files/':'/files/'+file,'/icon/':icon,'/figure/':figure,'/art/':art,'/font/':font,'/icons/':'/icons/example.png'}
const post={body:'合成投稿',thread_id:1}
const rpc={jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'whoami',arguments:{}}}
const read={room:'thread:1',last_post_id:1}
const react={post_id:1,kind:'done'}
const payload={
  '/api/posts':post,'/api/threads':{title:'追加室'},'/api/threads/{id}':{title:'変更'},
  '/api/threads/{id}/assign':{action:'accept'},'/api/read':read,'/api/react':react,'/api/waits/settle':{post_id:1,note:'別の方法で済んだ'},
  '/api/later':{post_id:1,until:'2026-12-14T03:00:00Z'},'/api/duty':{members:['tetsudai']},
  '/api/notify/subscribe':{endpoint:origin+'/push',keys:{p256dh:'x'.repeat(32),auth:'a'.repeat(16)}},
  '/api/notify/unsubscribe':{id:1},'/api/notify/prefs':{reactions:true},
  '/api/join':{code:invite,passphrase:'fictional-passphrase'},'/api/members':{name:'追加'},
  '/api/members/{id}':{name:'変更'},'/api/members/{id}/extend':{days:1},
  '/api/members/{id}/rotate':{what:'key'},'/api/members/{id}/relay':post,
  '/api/members/{id}/relay-assign':{thread_id:2,action:'claim'},'/api/invites':{name:'招待'},
  '/api/bell/ring':{member_id:8,thread_id:1},'/api/bell/read':{ticket},'/api/bell/post':{ticket,...post},
  '/api/oauth/grants/revoke':{grant_id:'a'.repeat(16)},'/oauth/register':{redirect_uris:[auth.redirect_uri]},
  '/oauth/token':new URLSearchParams({client_id:auth.client_id,redirect_uri:auth.redirect_uri,grant_type:'authorization_code',code:'test',code_verifier:verifier}),
  '/oauth/revoke':new URLSearchParams({client_id:auth.client_id,token:access}),'/mcp':rpc
}
const routes=[...readFileSync('docs/API.md','utf8').matchAll(/^\|([A-Z, ]+)\|`([^`]+)`\|/gm)]
export const matrix=routes.flatMap(([,verbs,path])=>
  (verbs==='ANY'?['GET','HEAD','POST','PATCH','PUT','DELETE','OPTIONS']:verbs.split(', ')).map(method=>[method,path]))

export function* requests({role,headers,login,cookie,csrf,password}) {
  const session=cookie?{cookie}:{}
  for(const [method,template] of matrix){
    const label=method+' '+template
    let path=paths[template.split('{')[0]] || template.replace('{id}',template.includes('/relay')?'7':'1').replace('{memberKey}','m1')
    if(template==='/icons/*') path=paths['/icons/']
    let h=headers,body=['POST','PATCH','PUT'].includes(method)?payload[template]??{}:undefined
    if(path==='/login') body=login
    if(path==='/logout') {h=session;body=new URLSearchParams({scope:'all'})}
    if(path==='/oauth/authorize') {
      h=session
      if(method==='GET') path+='?'+new URLSearchParams(auth)
      else body=new URLSearchParams({...auth,step:'approve',member_id:1,csrf})
    }
    if(path==='/api/files'||method==='PUT') {
      h={...headers,'content-type':'image/png','x-file-name':'test.png'}
      body=png
    }
    yield {label,path,method,headers:h,body}
  }
  for(const path of ['/missing','/api/missing','/api/posts?thread=2','/api/threads/2','/mcp','/api/inbox?format=text','/api/posts?format=text',
    '/art/hero.'+worker.match(/\/art\/hero\.([a-f0-9]{10})/)[1]+'.webp',art.replace(/\.[a-f0-9]{10}\./,'.0000000000.')])
    yield {label:'GET '+path,path,method:'GET',headers}
  for(const range of ['bytes=0-3','bytes=999999-'])
    yield {label:'Range '+range,path:'/files/'+file,method:'GET',headers:{...headers,range}}
  yield {label:'without FILES',path:'/',method:'GET',headers,noFiles:true}
  yield {label:'SW_OFF',path:'/sw.js',method:'GET',headers,swOff:true}
  yield {label:'cookie write',path:'/api/posts',method:'POST',headers:session,body:post}
  yield {label:'cookie UI write',path:'/api/posts',method:'POST',headers:{...session,'x-board-ui':'1'},body:post}
  yield {label:'cookie MCP',path:'/mcp',method:'POST',headers:session,body:rpc}
  if(password) {
    yield {label:'Bearer',path:'/api/whoami',method:'GET',headers:{authorization:'Bearer '+password}}
    yield {label:'cookie and key',path:'/api/me',method:'GET',headers:{...session,...headers}}
    yield {label:'two keys',path:art,method:'GET',headers:{...headers,authorization:'Bearer '+password}}
  }
  if(role==='legacy-owner') {
    yield {label:'with device',path:'/api/notify/test',method:'POST',headers,body:{},push:true}
    yield {label:'with mail',path:'/api/posts',method:'POST',headers,body:post,mail:true}
    yield {label:'with draft',path:'/api/outbox/drain',method:'POST',headers,body:{},draft:true}
  }
  if(role==='none') {
    yield {label:'MCP OAuth',path:'/mcp',method:'POST',headers:{authorization:'Bearer '+access},body:rpc}
    for(const path of ['/api/bell/read','/api/bell/post','/api/join']) yield {label:'invalid '+path,path,method:'POST',headers,body:{}}
  }
  if(role==='guest'||role==='viewer') {
    const cases=[['/api/read',{room:'thread:2',last_post_id:2}]]
    if(role==='guest') cases.push(['/api/react',{...react,post_id:2}])
    for(const [path,data] of cases) for(const format of ['JSON','form','multipart']) {
      const body=format==='JSON'?data:new URLSearchParams(data)
      const form=new FormData()
      for(const [k,v] of Object.entries(data)) form.set(k,v)
      yield {label:'outside '+format+' '+path,path,method:'POST',headers,body:format==='multipart'?form:body,
        outside:true}
    }
  }
}
