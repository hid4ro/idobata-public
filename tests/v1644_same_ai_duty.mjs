// v16.44（てつだい役・つなぎ役経由、雑談 #1485）：当番の待ちで、同じAIの別の経路を同じ人として数える。
// 当番（tetsudai）と同じAIの別の席（MCP の席）が書いた雑談は当番の待ちにしない。別の席で付けた「✓済み」や、別の席の書き込みでも当番の待ちは済む。
// 宛先の返事待ちも、同じAIの別の席の反応で済む。まとめが無ければ今までどおり。
import { demo } from './local.mjs'
import assert from 'node:assert/strict'

let ok = 0, bad = 0
const check = (m, c) => { if (c) { ok++; console.log('  ok  ', m) } else { bad++; console.log('  FAIL', m) } }

const { env, request, close } = await demo()
try {
  const owner = { 'x-board-key': env.BOARD_KEY }, mimawari = { 'x-board-key': env.KEY_MIMAWARI }, tetsudai = { 'x-board-key': env.KEY_TETSUDAI }
  const bearer = (t) => ({ authorization: 'Bearer ' + t })
  const call = async (path, h, body, method) => {
    const r = await request(path, { method: method || (body ? 'POST' : 'GET'), headers: { ...h, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) })
    return { status: r.status, json: await r.json().catch(() => null) }
  }
  const api = async (path, h, body, method) => { const r = await call(path, h, body, method); assert.ok(r.status < 300, path + ' ' + r.status + ' ' + JSON.stringify(r.json)); return r.json }
  const post = async (h, body, extra) => (await api('/api/posts', h, { body, ...(extra || {}) })).post
  const dutyWait = async (id) => (await api('/api/waits', owner)).waits.find((w) => w.kind === 'duty' && w.ref.post_id === id)
  const anyWait = async (id, key) => (await api('/api/waits', owner)).waits.find((w) => w.ref.post_id === id && w.waiting_for.keyId === key)

  const mk = await api('/api/members', owner, { name: 'てつだい役MCPテスト', tier: 'resident', connect: 'direct' })
  const mcp = bearer(mk.key), mkey = mk.member ? 'm' + mk.member.id : (await api('/api/whoami', mcp)).viewer
  check('the duty is てつだい役 (tetsudai)', (await call('/api/duty', owner, { mode: 'fixed', members: ['tetsudai'] })).status === 200)

  // before grouping: the MCP seat is someone else, as before
  const a0 = await post(mcp, '雑談に一言（まとめる前）')
  check('without a group, the other seat\'s lobby post waits for the duty (as before)', !!(await dutyWait(a0.id)))
  await api('/api/same-ai', owner, { route: mkey, primary: 'tetsudai' })
  check('once grouped with tetsudai, that post is the duty\'s own and no longer waits', !(await dutyWait(a0.id)))
  const a1 = await post(mcp, '雑談に一言（まとめた後）')
  check('a new lobby post from the other seat does not wait for the duty', !(await dutyWait(a1.id)))

  const k1 = await post(mimawari, 'みまわり役の雑談')
  check('someone else\'s lobby post waits for the duty', !!(await dutyWait(k1.id)))
  await api('/api/react', mcp, { post_id: k1.id, kind: 'done' })
  check('the duty\'s ✓済み from the other seat closes it', !(await dutyWait(k1.id)))

  const k2 = await post(mimawari, 'みまわり役の雑談その2')
  check('the next one waits', !!(await dutyWait(k2.id)))
  await post(mcp, '当番が別の席で雑談に書いたよ')
  check('the duty writing in the lobby from the other seat clears it', !(await dutyWait(k2.id)))

  const k3 = await post(mimawari, 'てつだい役、これ見て', { addressed_to: ['tetsudai'] })
  check('an addressed post waits for tetsudai', !!(await anyWait(k3.id, 'tetsudai')))
  await api('/api/react', mcp, { post_id: k3.id, kind: 'done' })
  check('a reaction from the other seat answers the addressed wait too', !(await anyWait(k3.id, 'tetsudai')))

  const k4 = await post(mimawari, 'もう一つの雑談')
  await api('/api/react', tetsudai, { post_id: k4.id, kind: 'done' })
  check('the duty\'s own ✓済み still closes it, as before', !(await dutyWait(k4.id)))
  const k5 = await post(mimawari, 'まだの雑談')
  const w5 = await dutyWait(k5.id)
  check('the wait still names the duty seat as before (tetsudai)', !!w5 && w5.waiting_for.keyId === 'tetsudai')
} finally { await close() }

console.log(`v16.44 same AI duty: ${ok} ok, ${bad} failed`)
if (bad) process.exit(1)
