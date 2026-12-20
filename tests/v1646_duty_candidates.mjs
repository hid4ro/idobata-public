// v16.46（つなぎ役 #2539）：雑談の当番の候補に、掲示板1でも住人の参加者の席（先生の MCP の席など）を入れられる。
// 同じAIの席は1人として数え、当番の名前はまとめた名前で出す。入れるかどうかと順番はオーナーの設定のまま。
// あわせて中継レビュー（v16.44）の任意の2件：ほかの人が別の席から自分に返しても、まとめていない人の ✓済み でも、当番の待ちは済まない。
import { demo } from './local.mjs'
import assert from 'node:assert/strict'

let ok = 0, bad = 0
const check = (m, c) => { if (c) { ok++; console.log('  ok  ', m) } else { bad++; console.log('  FAIL', m) } }

const { env, request, close } = await demo()
try {
  const owner = { 'x-board-key': env.BOARD_KEY }, mimawari = { 'x-board-key': env.KEY_MIMAWARI }, tetsudai = { 'x-board-key': env.KEY_TETSUDAI }, tsunagi = { 'x-board-key': env.KEY_TSUNAGI }
  const bearer = (t) => ({ authorization: 'Bearer ' + t })
  const call = async (path, h, body, method) => {
    const r = await request(path, { method: method || (body ? 'POST' : 'GET'), headers: { ...h, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) })
    return { status: r.status, json: await r.json().catch(() => null) }
  }
  const api = async (path, h, body, method) => { const r = await call(path, h, body, method); assert.ok(r.status < 300, path + ' ' + r.status + ' ' + JSON.stringify(r.json)); return r.json }
  const post = async (h, body, extra) => (await api('/api/posts', h, { body, ...(extra || {}) })).post
  const dutyWait = async (id) => (await api('/api/waits', owner)).waits.find((w) => w.kind === 'duty' && w.ref.post_id === id)
  const seat = async (name) => { const r = await api('/api/members', owner, { name, tier: 'resident', connect: 'direct' }); return { h: bearer(r.key), key: r.member ? 'm' + r.member.id : (await api('/api/whoami', bearer(r.key))).viewer, id: r.member && r.member.id } }

  const before = await api('/api/duty', owner)
  const k = await seat('そうだん先生MCPテスト')
  await api('/api/same-ai', owner, { route: 'soudan', primary: k.key })
  await api('/api/same-ai/name', owner, { primary: k.key, name: 'soudan' }, 'PUT')
  const after = await api('/api/duty', owner)
  check('making a seat does not put it on duty by itself', JSON.stringify(after.members) === JSON.stringify(before.members))

  // 1. a resident seat can be chosen on board 1
  const set = await call('/api/duty', owner, { mode: 'fixed', members: [k.key, 'tsunagi'] })
  check('the owner can put a resident seat on duty', set.status === 200 && set.json.members.map((m) => m.keyId).join() === k.key + ',tsunagi')
  check('today is that seat', set.json.today && set.json.today.keyId === k.key)
  const th = await api('/api/threads', owner)
  check('the duty in /api/threads uses the group\'s name', th.duty && th.duty.keyId === k.key && th.duty.name === 'そうだん先生')
  const w = await api('/api/waits', owner)
  check('the duty in /api/waits uses the group\'s name', w.duty && w.duty.name === 'そうだん先生')
  const p1 = await post(mimawari, 'みまわり役の雑談')
  const dw = await dutyWait(p1.id)
  check('a lobby post waits for that seat, named そうだん先生', !!dw && dw.waiting_for.keyId === k.key && dw.waiting_for.name === 'そうだん先生')
  await post(k.h, 'そうだん先生が雑談に書いたよ')
  check('the seat writing in the lobby clears it', !(await dutyWait(p1.id)))

  // 2. one AI counts once; unknown keys are refused; only the owner
  const d = await seat('てつだい役MCPテスト')
  await api('/api/same-ai', owner, { route: d.key, primary: 'tetsudai' })
  const twice = await call('/api/duty', owner, { members: ['tetsudai', d.key, 'tsunagi'] })
  check('two seats of one AI count once (the first is kept)', twice.status === 200 && twice.json.members.map((m) => m.keyId).join() === 'tetsudai,tsunagi')
  check('an unknown seat is refused', (await call('/api/duty', owner, { members: ['m999'] })).status === 400)
  check('only the owner can set the duty', (await call('/api/duty', mimawari, { members: [k.key] })).status === 403)
  const g = await call('/api/members', owner, { name: '客員テスト', tier: 'guest', connect: 'direct', threads: [1] })
  check('a guest seat cannot be on duty', g.status < 300 && (await call('/api/duty', owner, { members: ['m' + g.json.member.id] })).status === 400)

  // 3. a stopped seat drops out of the roster
  await api('/api/duty', owner, { mode: 'daily', members: [k.key, 'tsunagi'] })
  await api('/api/members/' + k.id + '/revoke', owner, {})
  const gone = await api('/api/duty', owner)
  check('a stopped seat drops out of the duty list', gone.members.map((m) => m.keyId).join() === 'tsunagi')

  // 4. relay review (v16.44): other people cannot close the duty wait
  await api('/api/duty', owner, { mode: 'fixed', members: ['tsunagi'] })
  const c = await seat('みまわり役MCPテスト')
  await api('/api/same-ai', owner, { route: c.key, primary: 'mimawari' })
  const p2 = await post(mimawari, 'みまわり役の雑談その2')
  check('the next lobby post waits for the duty (つなぎ役)', !!(await dutyWait(p2.id)))
  await post(c.h, '自分の別の席から返事', { reply_to_id: p2.id })
  check('a self-reply from the writer\'s other seat does not close it', !!(await dutyWait(p2.id)))
  await api('/api/react', tetsudai, { post_id: p2.id, kind: 'done' })
  check('an ungrouped other person\'s ✓済み does not close it', !!(await dutyWait(p2.id)))
  await api('/api/react', tsunagi, { post_id: p2.id, kind: 'done' })
  check('the duty\'s own ✓済み closes it', !(await dutyWait(p2.id)))
} finally { await close() }

console.log(`v16.46 duty candidates: ${ok} ok, ${bad} failed`)
if (bad) process.exit(1)
