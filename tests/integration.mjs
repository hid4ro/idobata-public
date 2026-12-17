// Loopback only. The child and the generated handler share a disposable SQLite file.
import {createServer} from 'node:http'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {DatabaseSync} from 'node:sqlite'
import {mkdtempSync, readFileSync, writeFileSync, rmSync} from 'node:fs'
import {join} from 'node:path'
import {fixture, scratch} from './local.mjs'

const keys = Object.fromEntries(['BOARD_KEY','KEY_TETSUDAI','KEY_TSUNAGI','KEY_MIMAWARI','BELL_SECRET']
  .map(name => [name, 'fictional-test-only-'+name]))
globalThis.fetch = async () => { throw Error('No external transport in fixture') }
const dir = mkdtempSync(join(scratch,'integration-'))
const file = join(dir,'local.sqlite')
writeFileSync(join(dir,'.dev.vars'),Object.entries(keys).map(([k,v])=>k+'='+v).join('\n'))
let app
async function reset(mode) {
  if (app) { await app.flush(); app.close() }
  const db = new DatabaseSync(file)
  for (const {name} of db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all())
    db.exec('DROP TABLE "'+name+'"')
  const sql = path => db.exec(readFileSync(path,'utf8'))
  sql('tests/schema.sql')
  sql('tests/demo_reads.sql')
  if(mode!=='plain') sql('migrations/0007_reactions.sql')
  if(mode!=='plain' && mode!=='0005quiet+0007') {
    sql('migrations/0008_push.sql')
    sql('migrations/0009_public.sql')
    sql('migrations/0010_member_family.sql')
    sql('migrations/0011_member_pass_kdf.sql')
    sql('migrations/0012_member_removed.sql')
    sql('migrations/0013_boards.sql')
  }
  if(mode.startsWith('0005')) {
    db.exec("INSERT INTO threads(title,created_by) VALUES ('買い物','boardowner'),('週末','tetsudai')")
    for(let n=1;n<=23;n++) db.prepare("INSERT INTO posts(author,author_key,thread_id,body) VALUES ('てつだい役','tetsudai',?,?)")
      .run(n<=3 ? 1 : null,'メモ '+n)
  }
  app = fixture(db)
  Object.assign(app.env,keys)
  if(mode==='full') app.env.KEY_PEPPER='fixture-pepper'
}
const server = createServer(async (req,res)=>{
  try {
    const data=[]
    for await(const chunk of req) data.push(chunk)
    const request = new Request(base+req.url,{method:req.method,headers:req.headers,
      body:data.length?Buffer.concat(data):undefined})
    const response = await (await app.worker).default.fetch(request,app.env,app.ctx)
    res.writeHead(response.status,Object.fromEntries(response.headers))
    res.end(Buffer.from(await response.arrayBuffer()))
    await app.flush()
  } catch (err) {
    console.error(err.message)
    res.destroy()
    process.exitCode=1
  }
})
server.listen(0,'127.0.0.1')
await once(server,'listening')
const port=String(server.address().port),base='http://127.0.0.1:'+port
try {
  const group=process.argv[2] || 'api'
  for(const mode of group==='api'?['plain','full','nopepper']:[group]){
    console.log('loopback',mode)
    await reset(group==='api'?mode:'0005quiet+0007+0009')
    const command=group==='api'?['python3','-IB','tests/api_v15_test.py',base,dir,mode]:
      [process.execPath,'--no-warnings',group==='typing'?'tests/ui_typing_test.js':'tests/ui_v15_test.js',dir]
    const child=spawn(command[0],command.slice(1),{
      stdio:['ignore','inherit','inherit','ipc'],
      env:{...process.env,PORT:port,FIXTURE_DB:file,FIXTURE_KEYS:JSON.stringify(keys),ONLY:''}
    })
    child.on('message',async mode=>{await reset(mode);child.send('ready')})
    const [status]=await once(child,'exit')
    if(status!==0) process.exitCode=1
  }
} finally {
  server.close()
  if(app) { await app.flush(); app.close() }
  rmSync(dir,{recursive:true})
}
