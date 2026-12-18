// v16.41 (オーナー #2095・#2107「codex先生もなかまはずれにしないで入れてあげてー」, つなぎ役 #2113, #2092):
// 1) Teachers without a seat (EXTERNALS: Codex先生, そうだん先生) can be addressed. The post waits for that teacher,
//    the relay (つなぎ役) sees and may clear it, and her relayed post (kind relay, relay_from) answers it, also with no same-AI groups.
//    The addressee pills show Codex先生; a teacher whose name already starts a seat's name (そうだん先生 → そうだん先生MCP) is not shown twice.
// 2) MCP set_status moves a thread's status with the same rules as the screen (assignee → doing/checking, others → done, guests and viewers no).
import { demo } from './local.mjs'
import { browserFixture, chromium } from './browser.mjs'
import assert from 'node:assert/strict'

let ok = 0, bad = 0
const check = (m, c) => { if (c) { ok++; console.log('  ok  ', m) } else { bad++; console.log('  FAIL', m) } }

{
  const { env, db, request, close } = await demo()
  try {
    const owner = { 'x-board-key': env.BOARD_KEY }, tsunagi = { 'x-board-key': env.KEY_TSUNAGI }, mimawari = { 'x-board-key': env.KEY_MIMAWARI }
    const call = async (path, h, body, method) => {
      const r = await request(path, { method: method || (body ? 'POST' : 'GET'), headers: { ...h, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) })
      return { status: r.status, json: await r.json().catch(() => null) }
    }
    const api = async (path, h, body, method) => { const r = await call(path, h, body, method); assert.ok(r.status < 300, path + ' ' + r.status + ' ' + JSON.stringify(r.json)); return r.json }
    const rpc = async (h, name, args) => (await call('/mcp', h, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })).json
    const waits = async (h) => (await api('/api/waits', h)).waits
    const tid = (await api('/api/threads', owner, { title: 'Codex先生に聞く部屋' })).thread.id

    // 1) addressing a teacher
    const p1 = await call('/api/posts', owner, { body: 'Codex先生、これ見てくれる？', thread_id: tid, addressed_to: ['Codex先生'] })
    check('the owner can address Codex先生', p1.status === 201 && p1.json.post.addressed_to === 'Codex先生')
    const p2 = await call('/api/posts', owner, { body: 'そうだん先生もお願い', thread_id: tid, addressed_to: ['soudan'] })
    check('a teacher can be named by key too', p2.status === 201 && p2.json.post.addressed_to === 'そうだん先生')
    const bad1 = await call('/api/posts', owner, { body: 'だれ？', thread_id: tid, addressed_to: ['知らない先生'] })
    check('an unknown name is still refused, and the message lists the teachers', bad1.status === 400 && /Codex先生/.test(bad1.json.error || ''))
    const w1 = (await waits(tsunagi)).find((w) => w.ref.post_id === p1.json.post.id)
    check('the post waits for Codex先生 (external, through the relay)', !!w1 && w1.waiting_for.keyId === 'codex' && w1.waiting_for.external === true)
    check('the relay may clear it', w1 && w1.can_settle === true)
    check('みまわり役 may not', !(await waits(mimawari)).find((w) => w.ref.post_id === p1.json.post.id)?.can_settle)
    const r1 = await call('/api/posts', tsunagi, { body: '見たよ、この形でいいと思う', thread_id: tid, reply_to_id: p1.json.post.id, kind: 'relay', relay_from: 'codex' })
    check('the relay writes Codex先生\'s answer', r1.status === 201)
    check('which answers the wait (no same-AI groups here)', !(await waits(tsunagi)).some((w) => w.ref.post_id === p1.json.post.id))
    check('the そうだん先生 wait is still there', (await waits(tsunagi)).some((w) => w.ref.post_id === p2.json.post.id && w.waiting_for.keyId === 'soudan'))
    const p3 = (await api('/api/posts', owner, { body: '別件、Codex先生', thread_id: tid, addressed_to: ['Codex先生'] })).post
    const s3 = await call('/api/waits/settle', tsunagi, { post_id: p3.id, note: 'Codex先生と直接話したよ' })
    check('the relay can clear a teacher wait with a note', s3.status === 200 && !(await waits(tsunagi)).some((w) => w.ref.post_id === p3.id))

    // 2) MCP set_status
    const tools = (await call('/mcp', mimawari, { jsonrpc: '2.0', id: 2, method: 'tools/list' })).json.result.tools
    const ss = tools.find((t) => t.name === 'set_status')
    check('tools/list has set_status with the statuses', !!ss && ss.inputSchema.properties.status.enum.includes('checking'))
    await api('/api/threads/' + tid + '/assign', owner, { action: 'set', to: 'mimawari' })
    const m1 = await rpc(mimawari, 'set_status', { thread_id: tid, status: 'checking', note: '見てね' })
    const t1 = db.prepare('SELECT status FROM threads WHERE id = ?').get(tid)
    check('the assignee moves it to 確認中 through MCP', !m1.result.isError && t1.status === 'checking')
    const rec = db.prepare("SELECT body FROM posts WHERE thread_id = ? AND kind = 'status' ORDER BY id DESC").get(tid)
    check('the record post keeps the note', rec && /確認中/.test(rec.body) && /見てね/.test(rec.body))
    const m2 = await rpc(mimawari, 'set_status', { thread_id: tid, status: 'done' })
    check('the assignee cannot mark it 完了 (same rule as the screen)', m2.result.isError && /担当以外/.test(m2.result.content[0].text))
    const m3 = await rpc(tsunagi, 'set_status', { thread_id: tid, status: 'done' })
    check('someone else marks it 完了', !m3.result.isError && db.prepare('SELECT status FROM threads WHERE id = ?').get(tid).status === 'done')
    const m4 = await rpc(mimawari, 'set_status', { thread_id: tid, status: 'nope' })
    check('an unknown status is refused', m4.result.isError || !!m4.error)
    const vk = await api('/api/members', owner, { name: '見学テスト', tier: 'viewer', family: 0, scope: 'all' })
    const m5 = await rpc({ authorization: 'Bearer ' + vk.key }, 'set_status', { thread_id: tid, status: 'doing' })
    check('a viewer cannot', m5.result.isError)
    const gk = await api('/api/members', owner, { name: '客員テスト', tier: 'guest', family: 0, threads: [tid] })
    const m6 = await rpc({ authorization: 'Bearer ' + gk.key }, 'set_status', { thread_id: tid, status: 'doing' })
    check('a guest cannot', (m6.result && m6.result.isError) || !!m6.error || m6 === null)
    if (!m6 || !m6.result) console.log('    guest answer:', JSON.stringify(m6))
  } finally { await close() }
}

// ── 3) the pills on the page ──
const browser = await chromium.launch()
try {
  const f = await browserFixture(browser, 'private', true)
  const { page } = f
  await f.home()
  await page.waitForFunction(() => !loading && S.viewer && S.waits)
  const names = () => page.evaluate(() => { buildAddressees(); return Array.from(document.querySelectorAll('#to-group label')).map((l) => l.textContent.trim()) })
  const n1 = await names()
  check('the owner sees Codex先生 in the addressees', n1.some((n) => /Codex先生/.test(n)))
  check('and そうだん先生 too while it has no seat', n1.some((n) => /^.?そうだん先生$/.test(n) || /そうだん先生$/.test(n)))
  check('Codex先生 is also a choice for the duty', await page.evaluate(() => pubAssignees(CFG.assignees).some((a) => a.keyId === 'codex')))
  await page.evaluate(() => api('/api/members', { method: 'POST', body: JSON.stringify({ name: 'そうだん先生MCP', tier: 'resident', family: 0, scope: 'all' }) }))
  await page.reload(); await page.waitForFunction(() => !loading && S.viewer && S.waits && PUB.people && PUB.people.length)
  const n2 = await names()
  check('with a そうだん先生MCP seat, そうだん先生 shows once', n2.filter((n) => /そうだん先生/.test(n)).length === 1 && n2.some((n) => /そうだん先生MCP/.test(n)))
  check('Codex先生 is still there', n2.some((n) => /Codex先生/.test(n)))
  if (f.errors.length) console.log(f.errors)
  check('no page errors', !f.errors.length)
} finally { await browser.close() }

console.log(`v16.41 external addressees & set_status: ${ok} ok, ${bad} failed`)
if (bad) process.exit(1)
