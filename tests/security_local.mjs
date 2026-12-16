// Reuse tests/local.mjs with all temporary databases inside this isolated tree.
import * as harness from './local.mjs'
import {randomBytes, createHash} from 'node:crypto'
import assert from 'node:assert/strict'
export const origin=harness.origin
export const key=k=>({'x-board-key':k})
export const bearer=k=>({authorization:'Bearer '+k})
export const ui=cookie=>({cookie,origin,'x-board-ui':'1'})
export const random=()=>randomBytes(24).toString('hex')
export const sha=s=>createHash('sha256').update(s).digest('hex')
export const rpc={jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'whoami',arguments:{}}}
export async function fixture(opts){
  const app=await harness.demo(opts)
  const {env,request,db}=app
  const owner=key(env.BOARD_KEY)
  const call=(path,headers={},obj,format='json',method=obj===undefined?'GET':'POST')=>{
    headers={...headers}
    let body
    if(obj!==undefined){
      if(format==='json'){headers['content-type']='application/json';body=JSON.stringify(obj)}
      else if(format==='form')body=new URLSearchParams(obj)
      else if(format==='multipart'){body=new FormData();for(const [k,v] of Object.entries(obj))body.append(k,v)}
      else body=obj
    }
    return request(path,{headers,method,body})
  }
  const api=async(...args)=>{
    const r=await call(...args)
    assert.ok(r.ok,args[0]+' '+r.status)
    return r.json()
  }
  const login=async(password,username='')=>{
    const r=await call('/login',{origin},{username,password},'form')
    assert.equal(r.headers.get('location'),'/')
    assert.match(r.headers.get('set-cookie'),/^__Host-idobata=.*HttpOnly; Secure; SameSite=Strict/)
    return r.headers.get('set-cookie').split(';')[0]
  }
  const add=async(name,opts={})=>api('/api/members',owner,{name,...opts})
  const upload=async(h,filename='test.txt')=>(await api('/api/files',{...h,'x-file-name':encodeURIComponent(filename)},'fixture','raw')).file
  const one=(sql,...args)=>db.prepare(sql).get(...args)
  return {...app,call,api,owner,login,add,upload,one}
}
