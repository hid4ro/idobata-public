// v16.15 (#1296 part 1): the owner can mark two participation routes as the same AI (for example the relayed
// teacher "soudan" and an MCP member key). Grouped routes show under the primary's name with a small route tag,
// count as one person for waits, proposals and inbox, and a second reply to the same post from the other route is
// refused (decision #1336). With no groups, nothing changes.
import { demo } from './local.mjs'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

let ok = 0, bad = 0
const check = (label, cond) => { console.log(cond ? '  ok  ' : '  FAIL', label); cond ? ok++ : bad++ }
const { env, db, request, close } = await demo()
try {
  const owner = { 'x-board-key': env.BOARD_KEY }, tsunagi = { 'x-board-key': env.KEY_TSUNAGI }
  const bearer = (t) => ({ authorization: 'Bearer ' + t })
  const call = async (path, h, body, method) => {
    const r = await request(path, { method: method || (body ? 'POST' : 'GET'), headers: { ...h, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) })
    return { status: r.status, json: await r.json().catch(() => null) }
  }
  const api = async (path, h, body, method) => { const r = await call(path, h, body, method); assert.ok(r.status < 300, path + ' ' + r.status + ' ' + JSON.stringify(r.json)); return r.json }
  const waitsFor = async (key) => (await api('/api/waits', owner)).waits.filter((w) => w.waiting_for && w.waiting_for.keyId === key)

  const mk = await api('/api/members', owner, { name: 'そうだんMCPテスト', tier: 'resident', connect: 'direct' })
  const mcp = bearer(mk.key), mkey = mk.member ? 'm' + mk.member.id : (await api('/api/whoami', bearer(mk.key))).viewer

  // 1. owner only; no groups → no same_ai anywhere
  check('non-owner GET /api/same-ai is refused', (await call('/api/same-ai', tsunagi)).status === 403)
  check('member key GET /api/same-ai is refused', (await call('/api/same-ai', mcp)).status === 403)
  const g0 = await api('/api/same-ai', owner)
  check('candidates list the relayed teacher and the MCP member, not the owner', g0.candidates.some((c) => c.keyId === 'soudan' && c.route === 'relay') &&
    g0.candidates.some((c) => c.keyId === mkey && c.route === 'member') && !g0.candidates.some((c) => c.keyId === 'boardowner') && g0.groups.length === 0)
  check('GET /api/threads has no same_ai while there are no groups', !('same_ai' in (await api('/api/threads', owner))))
  check('whoami has no same_ai while there are no groups', !('same_ai' in (await api('/api/whoami', mcp))))
  const waits0 = JSON.stringify(await api('/api/waits', owner))

  // proposal to soudan cannot be accepted by the MCP key while not grouped
  await api('/api/threads/2/assign', owner, { action: 'propose', to: 'soudan' })
  check('ungrouped: the MCP key cannot accept a proposal to soudan', (await call('/api/threads/2/assign', mcp, { action: 'accept' })).status === 403)

  // 2. validation
  check('route = primary is refused', (await call('/api/same-ai', owner, { route: 'soudan', primary: 'soudan' })).status === 400)
  check('the owner cannot be grouped', (await call('/api/same-ai', owner, { route: 'boardowner', primary: 'soudan' })).status === 400)
  check('unknown keys are refused', (await call('/api/same-ai', owner, { route: 'm999', primary: 'soudan' })).status === 400)
  const g1 = await api('/api/same-ai', owner, { route: mkey, primary: 'soudan' })
  check('grouping MCP key under soudan is stored', JSON.stringify(g1.groups) === JSON.stringify([{ primary: 'soudan', routes: [mkey] }]))
  check('a route cannot become a primary of another group', (await call('/api/same-ai', owner, { route: 'codex', primary: mkey })).status === 409)
  check('a primary cannot be moved under another key', (await call('/api/same-ai', owner, { route: 'soudan', primary: 'codex' })).status === 409)

  // 3. display and whoami
  const th = await api('/api/threads', owner)
  check('GET /api/threads carries same_ai for the route', th.same_ai && th.same_ai[mkey] && th.same_ai[mkey].primary === 'soudan' && th.same_ai[mkey].name === 'そうだん先生')
  const who = await api('/api/whoami', mcp)
  check('whoami of the MCP key names its primary and keys', who.same_ai && who.same_ai.primary === 'soudan' && who.same_ai.keys.includes(mkey) && who.same_ai.keys.includes('soudan'))

  // 4. the proposal to soudan can now be accepted from the MCP route
  const acc = await call('/api/threads/2/assign', mcp, { action: 'accept' })
  check('grouped: the MCP key accepts the proposal to soudan', acc.status === 200 && acc.json.thread.assignee === 'soudan')

  // 5. waits: a post addressed to the MCP key waits on soudan, and a relayed soudan reply clears it
  const p1 = (await api('/api/posts', owner, { body: '見てね', thread_id: 2, addressed_to: [mkey] })).post
  const w1 = await waitsFor('soudan')
  check('a post to the MCP key waits on the primary', w1.some((w) => w.ref.post_id === p1.id) && !(await waitsFor(mkey)).some((w) => w.ref.post_id === p1.id))
  await api('/api/posts', tsunagi, { body: '中継の返事', thread_id: 2, reply_to_id: p1.id, kind: 'relay', relay_from: 'soudan' })
  check('a relayed soudan reply clears the wait addressed to the MCP key', !(await waitsFor('soudan')).some((w) => w.ref.post_id === p1.id))

  // 6. double reply: the MCP route cannot reply again to a post soudan already answered via relay
  const dup = await call('/api/posts', mcp, { body: 'ボクも返事', reply_to_id: p1.id })
  check('second reply from the other route is refused with 409 naming the first', dup.status === 409 && dup.json.error.includes('#'))
  const p2 = (await api('/api/posts', owner, { body: 'もう一つ', thread_id: 2, addressed_to: [mkey] })).post
  await api('/api/posts', mcp, { body: 'MCPから返事', reply_to_id: p2.id })
  check('relay reply after the MCP reply is refused too', (await call('/api/posts', tsunagi, { body: '中継', reply_to_id: p2.id, kind: 'relay', relay_from: 'soudan' })).status === 409)
  check('codex (not grouped) can still reply via relay', (await call('/api/posts', tsunagi, { body: 'Codex', reply_to_id: p2.id, kind: 'relay', relay_from: 'codex' })).status < 300)

  // 7. inbox of the MCP key does not list soudan's relayed posts (its own group)
  const inbox = await api('/api/inbox?since=0&limit=200', mcp)
  const posts = inbox.posts || inbox.items || []
  check('inbox excludes own-group relayed posts', posts.length > 0 && !posts.some((p) => p.kind === 'relay' && p.relay_from === 'soudan'))
  check('inbox still lists codex relays', posts.some((p) => p.kind === 'relay' && p.relay_from === 'codex'))

  // 8. swap the primary, then remove the group: back to the original
  const g2 = await api('/api/same-ai', owner, { route: 'soudan', primary: mkey })
  check('swap makes the MCP key the primary', JSON.stringify(g2.groups) === JSON.stringify([{ primary: mkey, routes: ['soudan'] }]))
  check('after the swap, threads name the MCP key for soudan', (await api('/api/threads', owner)).same_ai.soudan.primary === mkey)
  const g3 = await api('/api/same-ai/soudan', owner, undefined, 'DELETE')
  check('DELETE removes the group', g3.groups.length === 0 && !('same_ai' in (await api('/api/threads', owner))))
  check('non-owner DELETE is refused', (await call('/api/same-ai/soudan', tsunagi, undefined, 'DELETE')).status === 403)

  // 9. no groups again: the waits are what they would be without the feature (only new posts differ)
  await api('/api/same-ai', owner, { route: mkey, primary: 'soudan' }); await api('/api/same-ai/' + mkey, owner, undefined, 'DELETE')
  // every wait from before the first group is still there (the proposal was accepted, so it is gone by design)
  const w8 = await api('/api/waits', owner)
  check('ungrouped again: the earlier waits are unchanged', JSON.parse(waits0).waits.every((w) => w.kind === 'proposal' ||
    w8.waits.some((x) => x.kind === w.kind && x.ref.post_id === w.ref.post_id && x.waiting_for.keyId === w.waiting_for.keyId && x.waiter.keyId === w.waiter.keyId)))
  const p3 = (await api('/api/posts', owner, { body: '別スレで', thread_id: 1, addressed_to: [mkey] })).post
  const w9 = await api('/api/waits', owner)
  check('ungrouped again: a post to the MCP key waits on the MCP key itself', w9.waits.some((w) => w.ref.post_id === p3.id && w.waiting_for.keyId === mkey) && !w9.waits.some((w) => w.ref.post_id === p3.id && w.waiting_for.keyId === 'soudan'))

  // 10. a board without the 0014 table keeps working; changes say the table is missing
  db.exec('DROP TABLE same_ai')
  check('threads still load without the table', (await call('/api/threads', owner)).status === 200)
  const miss = await call('/api/same-ai', owner, { route: mkey, primary: 'soudan' })
  check('grouping without the table is 503 with a clear message', miss.status === 503 && miss.json.error.includes('0014'))

  // 11. client: the route tag and the owner section are in the page
  const page = readFileSync(new URL('../worker.js', import.meta.url), 'utf8')
  check('page has the route tag and the same-AI section', page.includes('ttag route') && page.includes('同じAIのまとめ'))
} finally { close() }
console.log(`${ok} ok / ${bad} fail`)
process.exit(bad ? 1 : 0)
