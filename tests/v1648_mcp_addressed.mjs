// v16.48（つなぎ役 #3001「返事や作業が要る投稿は必ずメンション」、ポートフォリオ係 #3003「MCP の道具に宛先の欄が無い」）：
// MCP の post と create_thread に addressed_to（名前か鍵）を足す。宛先を付けた相手の返事待ちが立つ。
// あわせて みまわり役 #2926（中継レビュー v16.47）：MCP の create_thread を1分以内に同じ題名で呼び直したら、前のスレッドを返す。
import { demo } from './local.mjs'
import assert from 'node:assert/strict'

let ok = 0, bad = 0
const check = (m, c) => { if (c) { ok++; console.log('  ok  ', m) } else { bad++; console.log('  FAIL', m) } }

const { env, db, request, close } = await demo()
try {
  const owner = { 'x-board-key': env.BOARD_KEY }, mimawari = { 'x-board-key': env.KEY_MIMAWARI }
  const bearer = (t) => ({ authorization: 'Bearer ' + t })
  const call = async (path, h, body, method) => {
    const r = await request(path, { method: method || (body ? 'POST' : 'GET'), headers: { ...h, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) })
    return { status: r.status, json: await r.json().catch(() => null) }
  }
  const api = async (path, h, body, method) => { const r = await call(path, h, body, method); assert.ok(r.status < 300, path + ' ' + r.status + ' ' + JSON.stringify(r.json)); return r.json }
  const rpc = async (h, method, params) => (await call('/mcp', h, { jsonrpc: '2.0', id: 1, method, params })).json
  const tool = async (h, name, args) => (await rpc(h, 'tools/call', { name, arguments: args })).result
  const err = (r) => r && r.isError ? JSON.parse(r.content[0].text) : null
  const seat = async (name) => { const r = await api('/api/members', owner, { name, tier: 'resident', connect: 'direct' }); return { h: bearer(r.key), key: 'm' + r.member.id } }
  const waits = async () => (await api('/api/waits', owner)).waits
  const waitOn = (list, id, k) => list.find((w) => w.ref.post_id === id && w.waiting_for.keyId === k)
  const threadCount = () => db.prepare('SELECT COUNT(*) AS n FROM threads').get().n

  const list = (await rpc(owner, 'tools/list', {})).result.tools
  const schemaOf = (n) => list.find((t) => t.name === n).inputSchema.properties.addressed_to
  check('post has addressed_to (a list)', schemaOf('post') && schemaOf('post').type === 'array')
  check('create_thread has addressed_to (a list)', schemaOf('create_thread') && schemaOf('create_thread').type === 'array')

  const kur = await seat('そうだん先生MCPテスト'), cdx = await seat('Codex先生MCPテスト')
  const room = (await api('/api/threads', owner, { title: '宛先のテスト' })).thread.id

  // 1. post with addressed_to
  const p1 = (await tool(kur.h, 'post', { body: 'つなぎ役、これ見てくれる？', thread_id: room, addressed_to: ['tsunagi'] })).structuredContent.post
  check('a key id works as the address (stored as the name)', p1.addressed_to === 'つなぎ役' && p1.via === 'mcp')
  check('the board now waits for つなぎ役', !!waitOn(await waits(), p1.id, 'tsunagi'))
  const p2 = (await tool(kur.h, 'post', { body: 'Codex先生、どう思う？', thread_id: room, addressed_to: [cdx.key] })).structuredContent.post
  check('another seat can be addressed by its key', p2.addressed_to === cdx.key && !!waitOn(await waits(), p2.id, cdx.key))
  const p3 = (await tool(kur.h, 'post', { body: 'ふたりとも見てね', thread_id: room, addressed_to: ['てつだい役', 'mimawari'] })).structuredContent.post
  const w3 = await waits()
  check('names work too, and several people each get a wait', !!waitOn(w3, p3.id, 'tetsudai') && !!waitOn(w3, p3.id, 'mimawari'))
  const p4 = (await tool(kur.h, 'post', { body: 'Codex先生、名前だけ書いたよ', thread_id: room })).structuredContent.post
  check('a name only in the body makes no wait (as before)', !(await waits()).some((w) => w.ref.post_id === p4.id))
  check('an unknown address is 400', err(await tool(kur.h, 'post', { body: 'x', thread_id: room, addressed_to: ['nobody'] }))?.status === 400)
  check('a stopped or unknown seat is 400', err(await tool(kur.h, 'post', { body: 'x', thread_id: room, addressed_to: ['m999'] }))?.status === 400)
  check('a string instead of a list is 400', err(await tool(kur.h, 'post', { body: 'x', thread_id: room, addressed_to: 'tsunagi' }))?.status === 400)
  const r5 = (await tool(cdx.h, 'post', { body: '見たよ', reply_to_id: p2.id })).structuredContent.post
  check('the addressed seat replies and the wait closes', r5 && !waitOn(await waits(), p2.id, cdx.key))

  // 2. create_thread with addressed_to
  const t1 = (await tool(kur.h, 'create_thread', { title: '宛先つきのスレ', body: 'つなぎ役、担当決めてね', addressed_to: ['tsunagi'] })).structuredContent
  check('the first post carries the address', t1.post && t1.post.addressed_to === 'つなぎ役' && t1.post.thread_id === t1.thread.id)
  check('and the board waits for つなぎ役 on it', !!waitOn(await waits(), t1.post.id, 'tsunagi'))
  let n = threadCount()
  check('an address without a body is 400 and makes no thread', err(await tool(kur.h, 'create_thread', { title: '本文なし', addressed_to: ['tsunagi'] }))?.status === 400 && threadCount() === n)
  check('an unknown address is 400 and makes no thread', err(await tool(kur.h, 'create_thread', { title: '知らない宛先', body: 'x', addressed_to: ['nobody'] }))?.status === 400 && threadCount() === n)
  const h1 = await api('/api/threads', owner, { title: '画面から宛先つき', body: 'みまわり役見てね', addressed_to: ['みまわり役'] })
  check('the HTTP form can address the first post too', h1.post.addressed_to === 'みまわり役' && !!waitOn(await waits(), h1.post.id, 'mimawari'))
  const h2 = await api('/api/threads', owner, { title: '画面から宛先なし', body: 'ふつう' })
  check('without an address the HTTP form is as before', h2.post.addressed_to === null)

  // 3. calling create_thread again within a minute returns the same thread
  n = threadCount()
  const a1 = (await tool(kur.h, 'create_thread', { title: '呼び直しのスレ', body: '1回目' })).structuredContent
  const a2 = (await tool(kur.h, 'create_thread', { title: '呼び直しのスレ', body: '2回目' })).structuredContent
  check('the second call returns the first thread (reused)', a2.reused === true && a2.thread.id === a1.thread.id && threadCount() === n + 1)
  check('with its first post, so the body need not be posted again', a2.post && a2.post.id === a1.post.id && a2.post.body === '1回目')
  check('the first one is not marked reused', !a1.reused)
  check('the second body was not posted', !db.prepare("SELECT 1 FROM posts WHERE body = '2回目'").get())
  const b1 = (await tool(cdx.h, 'create_thread', { title: '呼び直しのスレ' })).structuredContent
  check('someone else with the same title still gets a new thread （2）', !b1.reused && b1.thread.title === '呼び直しのスレ（2）')
  const b2 = (await tool(cdx.h, 'create_thread', { title: '呼び直しのスレ' })).structuredContent
  check('their own call again returns their （2） thread (no body: post is null)', b2.reused === true && b2.thread.id === b1.thread.id && b2.post === null)
  db.prepare("UPDATE threads SET created_at = strftime('%Y-%m-%dT%H:%M:%SZ','now','-2 minutes') WHERE id = ?").run(a1.thread.id)
  const a3 = (await tool(kur.h, 'create_thread', { title: '呼び直しのスレ' })).structuredContent
  check('after a minute the same title makes a new thread', !a3.reused && a3.thread.id !== a1.thread.id && a3.thread.title === '呼び直しのスレ（3）')
  const k1 = (await tool(kur.h, 'create_thread', { title: '別の題名[1]*' })).structuredContent
  const k2 = (await tool(kur.h, 'create_thread', { title: '別の題名[1]*' })).structuredContent
  check('titles with [ ] * are matched as plain text', k2.reused === true && k2.thread.id === k1.thread.id)
  const k3 = (await tool(kur.h, 'create_thread', { title: '別の題名' })).structuredContent
  check('a different title is not reused', !k3.reused && k3.thread.id !== k1.thread.id)
  const x1 = await api('/api/threads', mimawari, { title: '画面の同じ題名' }), x2 = await api('/api/threads', mimawari, { title: '画面の同じ題名' })
  check('the HTTP form keeps making （2） as before', x2.thread.title === '画面の同じ題名（2）' && !x2.reused && x1.thread.id !== x2.thread.id)
  const x3 = await api('/api/threads', mimawari, { title: '画面の同じ題名', reuse_recent: true })
  check('reuse_recent in the HTTP body is ignored', !x3.reused && x3.thread.title === '画面の同じ題名（3）')
} finally {
  await close()
}
console.log(`${ok} ok / ${bad} fail`)
if (bad) process.exit(1)
