import {setup,configure} from './boards-fixture.mjs'
import {random,origin,ui} from './security_local.mjs'
import {fixture} from './local.mjs'
import {DatabaseSync} from 'node:sqlite'
import {schema} from './baseline.mjs'
import {pbkdf2Sync,createHmac} from 'node:crypto'
import assert from 'node:assert/strict'
const f=await setup()
try {
  const {env,one,signup,api,ownerFor}=f
  const password=random()
  assert.equal((await signup('First','abcdef')).status,400)
  assert.equal((await signup('First',password,{confirm:random()})).status,400)
  assert.equal((await signup('First',password,{'cf-turnstile-response':'wrong'})).status,403)
  const secret=env.TURNSTILE_SECRET
  delete env.TURNSTILE_SECRET
  assert.equal((await signup('First')).status,503)
  env.TURNSTILE_SECRET=secret
  assert.equal(one('SELECT COUNT(*) n FROM accounts').n,0)
  const a=await ownerFor('First',password)
  assert.equal((await api('/api/whoami',a)).tier,'owner')
  assert.equal((await api('/api/posts',a)).posts.length,0)
  assert.equal((await signup('First')).status,409)
  const b=await ownerFor('Next',password)
  assert.equal((await api('/api/whoami',b)).name,'Next')
  const row=one('SELECT * FROM accounts WHERE name=?','First')
  assert.notEqual(row.pass_salt,one('SELECT pass_salt FROM accounts WHERE name=?','Next').pass_salt)
  const derived=pbkdf2Sync(password,Buffer.from(row.pass_salt,'base64'),row.pass_iters,32,'sha256').toString('base64url')
  assert.ok(row.pass_verifier===createHmac('sha256',env.KEY_PEPPER).update('idobata-verifier:'+derived).digest('hex'))
  assert.ok(!('pass_lookup' in row))
  assert.equal((await api('/api/whoami',ui(await f.login(password,'First')))).name,'First')
  for(let i=0;i<10;i++) assert.equal((await f.call('/login',{origin},{username:'Wrong',password},'form')).headers.get('location'),'/?login=failed')
  assert.equal((await f.call('/login',{origin},{username:'First',password},'form')).headers.get('location'),'/?login=locked')
  f.db.exec("UPDATE accounts SET created_at='2000-01-01'")
  env.SIGNUP_DAILY_MAX='1'
  assert.deepEqual((await Promise.all(['a','b','c'].map(x=>signup(x)))).map(r=>r.status).sort(),[201,429,429])
  delete env.SIGNUP_DAILY_MAX
  f.db.exec("WITH RECURSIVE x(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM x WHERE i<49) INSERT INTO accounts SELECT i,i,'',1,'',date('now') FROM x")
  assert.equal((await signup('Over')).status,429)
  console.log('Turnstile, PBKDF2, named login, lockout, concurrent limit and default 50 passed')
} finally {f.close()}
const db=new DatabaseSync(':memory:')
db.exec(schema.split('ALTER TABLE posts ADD COLUMN board_id')[0])
const old=fixture(db)
try {
  configure(old.env)
  assert.equal((await old.request('/signup',{method:'POST'})).status,503)
  const session=await old.login(old.env.BOARD_KEY)
  assert.equal((await old.request('/api/posts',{method:'POST',headers:{...ui(session),'content-type':'application/json'},body:JSON.stringify({body:'hello'})})).status,201)
  assert.equal((await (await old.request('/api/latest')).json()).latest_id,1)
  console.log('Pre-0013 login, post and latest passed, signup closed')
} finally {old.close()}
