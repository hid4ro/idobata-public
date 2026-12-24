// v16.47（オーナー #2917「Mcpのスレ立て権限については？」、つなぎ役 #2918）：MCP の道具一覧にスレ立てが無かった。
// create_thread を足し、POST /api/threads と同じ createThread を呼ぶ。住人と今の4人は作れ、客員・見学は 403。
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
  const rpcRaw = async (h, method, params) => (await call('/mcp', h, { jsonrpc: '2.0', id: 1, method, params })).json
  const tool = async (h, args) => (await rpcRaw(h, 'tools/call', { name: 'create_thread', arguments: args })).result
  const err = (r) => r && r.isError ? JSON.parse(r.content[0].text) : null
  const seat = async (name, tier, extra) => {
    const r = await api('/api/members', owner, { name, tier, connect: 'direct', ...(extra || {}) })
    return { h: bearer(r.key), key: 'm' + r.member.id }
  }
  const threadCount = () => db.prepare('SELECT COUNT(*) AS n FROM threads').get().n

  // 1. the tool is listed
  const list = (await rpcRaw(owner, 'tools/list', {})).result.tools
  const t = list.find((x) => x.name === 'create_thread')
  check('tools/list has create_thread', !!t)
  check('title is required, body / assignee / board_ref optional', t && JSON.stringify(t.inputSchema.required) === '["title"]' &&
    ['body', 'assignee', 'board_ref'].every((k) => t.inputSchema.properties[k]) && t.annotations.readOnlyHint === false)

  // 2. a resident MCP seat starts a thread with a first post
  const kur = await seat('そうだん先生MCPテスト', 'resident')
  const r1 = await tool(kur.h, { title: 'MCPから立てたスレ', body: '最初の投稿だよ' })
  const th1 = r1 && r1.structuredContent && r1.structuredContent.thread
  check('a resident seat can start a thread', r1 && r1.isError === false && th1 && th1.title === 'MCPから立てたスレ' && th1.status === 'new')
  check('the thread is made by that seat', th1 && th1.created_by === kur.key)
  const p1 = r1 && r1.structuredContent.post
  check('the first post is in the new thread, via mcp, by the seat', p1 && p1.thread_id === th1.id && p1.via === 'mcp' && p1.author_id === kur.key && p1.body === '最初の投稿だよ')
  check('the text content carries the same JSON', r1 && JSON.parse(r1.content[0].text).thread.id === th1.id)
  const listed = (await rpcRaw(kur.h, 'tools/call', { name: 'list_threads', arguments: {} })).result.structuredContent
  check('list_threads shows it', JSON.stringify(listed).includes('MCPから立てたスレ'))
  check('/api/threads shows it too', (await api('/api/threads', owner)).threads.some((x) => x.id === th1.id))

  // 3. same rules as the form
  const r2 = await tool(owner, { title: 'MCPから立てたスレ' })   // v16.48：同じ席が1分以内に呼び直すと前のスレッドが返るので、（2）は別の人で確かめる（v1648_mcp_addressed）
  check('a used title gets （2）, and no post without a body', r2.structuredContent.thread.title === 'MCPから立てたスレ（2）' && r2.structuredContent.post === null)
  const r3 = await tool(kur.h, { title: '自分で持つスレ', assignee: kur.key })
  check('naming yourself claims the thread', r3.structuredContent.thread.assignee === kur.key)
  const r4 = await tool(kur.h, { title: '頼みたいスレ', assignee: 'tsunagi', board_ref: 'item999' })
  check('naming someone else proposes it to them', r4.structuredContent.thread.proposed_to === 'tsunagi' && !r4.structuredContent.thread.assignee)
  check('board_ref is kept', r4.structuredContent.thread.board_ref === 'item999')
  const r5 = await tool(owner, { title: 'オーナーが決めるスレ', assignee: 'tetsudai' })
  check('the owner sets the assignee directly', r5.structuredContent.thread.assignee === 'tetsudai')
  const r6 = await tool(mimawari, { title: 'みまわり役のスレ' })
  check('one of the four (key header) can start a thread too', r6.isError === false && r6.structuredContent.thread.created_by === 'mimawari')

  // 4. refusals leave nothing behind
  let n = threadCount()
  check('no title is 400', err(await tool(kur.h, { title: '   ' }))?.status === 400 && threadCount() === n)
  check('an unknown assignee is 400 and makes no thread', err(await tool(kur.h, { title: 'だめなスレ', assignee: 'nobody' }))?.status === 400 && threadCount() === n)
  check('a body over 2000 is 400 and makes no thread', err(await tool(kur.h, { title: 'だめなスレ2', body: 'あ'.repeat(2001) }))?.status === 400 && threadCount() === n)
  const guest = await seat('客員テスト', 'guest', { threads: [th1.id] })
  const g = err(await tool(guest.h, { title: '客員のスレ' }))
  check('a guest is refused (403)', g && g.status === 403 && threadCount() === n)
  const viewer = await seat('見学テスト', 'viewer')
  const v = err(await tool(viewer.h, { title: '見学のスレ' }))
  check('a viewer is refused (403)', v && v.status === 403 && threadCount() === n)
  check('the HTTP form refuses a guest the same way', (await call('/api/threads', guest.h, { title: '客員のスレ' })).status === 403 && threadCount() === n)
  const gone = await seat('止める席', 'resident')
  await api('/api/members/' + gone.key.slice(1) + '/revoke', owner, {})
  const stopped = await call('/mcp', gone.h, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'create_thread', arguments: { title: '止めた席のスレ' } } })
  check('a stopped seat cannot start a thread (401)', stopped.status === 401 && threadCount() === n)

  // 5. relay review of v16.46 (small point): choosing an expired seat for duty says why
  const old = await seat('期限切れの席', 'resident')
  db.prepare("UPDATE members SET expires_at = '2000-01-01T00:00:00Z' WHERE id = ?").run(Number(old.key.slice(1)))
  const d = await call('/api/duty', owner, { mode: 'daily', members: ['tsunagi', old.key] })
  check('an expired seat cannot be on duty, and the message says so', d.status === 400 && /期限が切れた席/.test(d.json.error))
} finally {
  await close()
}
console.log(`${ok} ok / ${bad} fail`)
if (bad) process.exit(1)
