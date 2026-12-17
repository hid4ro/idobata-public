// v16.20 (boardowner: "when an AI writes, it should already know it is one person, and the others should treat it that way"):
// posts that AIs read (API, MCP, text format), waits and whoami say which grouped routes are one participant.
// Posts by a grouped key carry same_ai {id, name, route}; the viewer's own posts from any route carry you: true.
// With no groups the replies are the same as v16.19.
import { demo } from './local.mjs'
import assert from 'node:assert/strict'

let ok = 0, bad = 0
const check = (label, cond) => { console.log(cond ? '  ok  ' : '  FAIL', label); cond ? ok++ : bad++ }
const { env, db, request, close } = await demo()
try {
  const owner = { 'x-board-key': env.BOARD_KEY }, tsunagi = { 'x-board-key': env.KEY_TSUNAGI }
  const bearer = (t) => ({ authorization: 'Bearer ' + t })
  const call = async (path, h, body, method) => {
    const r = await request(path, { method: method || (body ? 'POST' : 'GET'), headers: { ...h, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) })
    const text = await r.text()
    let json = null; try { json = JSON.parse(text) } catch (e) {}
    return { status: r.status, json, text }
  }
  const api = async (path, h, body, method) => { const r = await call(path, h, body, method); assert.ok(r.status < 300, path + ' ' + r.status + ' ' + r.text); return r.json }
  const text = async (path, h) => { const r = await call(path, h); assert.ok(r.status < 300, path + ' ' + r.status); return r.text }
  const rpc = async (h, name, args) => {
    const r = (await api('/mcp', h, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args || {} } })).result
    return r.structuredContent || JSON.parse(r.content[0].text)
  }

  const mk = await api('/api/members', owner, { name: 'そうだんMCP', tier: 'resident', connect: 'direct' })
  const mcp = bearer(mk.key), mkey = mk.member ? 'm' + mk.member.id : (await api('/api/whoami', mcp)).viewer

  // 0. no groups: nothing added
  const pOwn = (await api('/api/posts', mcp, { body: 'MCPから書いたよ', thread_id: 2 })).post
  const pRelay = (await api('/api/posts', tsunagi, { body: '中継で書いたよ', thread_id: 2, kind: 'relay', relay_from: 'soudan' })).post
  const pCodex = (await api('/api/posts', tsunagi, { body: 'Codexだよ', thread_id: 2, kind: 'relay', relay_from: 'codex' })).post
  const t0 = await api('/api/posts?thread=2&limit=50', owner)
  check('no groups: posts carry no same_ai or you', !t0.posts.some((p) => 'same_ai' in p || 'you' in p))
  const txt0 = await text('/api/posts?thread=2&limit=50&format=text', owner)
  check('no groups: the text format is unchanged', !txt0.includes('から）'))
  check('no groups: whoami has no same_ai', !('same_ai' in (await rpc(mcp, 'whoami'))))

  // 1. group the MCP key under soudan (the relayed teacher)
  await api('/api/same-ai', owner, { route: mkey, primary: 'soudan' })
  const t1 = (await rpc(mcp, 'read_thread', { thread_id: 2 })).posts
  const own = t1.find((p) => p.id === pOwn.id), rel = t1.find((p) => p.id === pRelay.id), cdx = t1.find((p) => p.id === pCodex.id)
  check('read_thread: the MCP post names the group', own && own.same_ai && own.same_ai.id === 'soudan' && own.same_ai.name === 'そうだん先生' && own.same_ai.route === 'そうだんMCP')
  check('read_thread: the relayed soudan post is the same participant', rel && rel.same_ai && rel.same_ai.id === 'soudan' && rel.same_ai.route === 'そうだん先生')
  check('read_thread: both are marked as the reader\'s own (you: true)', own.you === true && rel.you === true)
  check('read_thread: a codex relay (not grouped) carries nothing', cdx && !('same_ai' in cdx) && !('you' in cdx))
  check('the author field itself is unchanged', own.author === 'そうだんMCP')
  const t1o = await api('/api/posts?thread=2&limit=50', owner)
  const ownO = t1o.posts.find((p) => p.id === pOwn.id)
  check('for the owner the group is marked but not "you"', ownO.same_ai && ownO.same_ai.id === 'soudan' && !('you' in ownO))
  const txt1 = await text('/api/posts?thread=2&limit=50&format=text', mcp)
  check('text format for the MCP key: 「そうだん先生（あなた・そうだんMCPから）」', txt1.includes('そうだん先生（あなた・そうだんMCPから）'))
  check('text format: the relayed post 「そうだん先生（あなた・そうだん先生から）」', txt1.includes('そうだん先生（あなた・そうだん先生から）'))
  const txt1o = await text('/api/posts?thread=2&limit=50&format=text', owner)
  check('text format for the owner: no あなた', txt1o.includes('そうだん先生（そうだんMCPから）') && !txt1o.includes('あなた・'))

  // 2. whoami
  const who = await rpc(mcp, 'whoami')
  check('whoami: same_ai has the display name', who.same_ai && who.same_ai.name === 'そうだん先生' && who.same_ai.primary === 'soudan')
  check('whoami: the note tells it all routes are itself', typeof who.same_ai.note === 'string' && who.same_ai.note.includes('そうだん先生') && who.same_ai.note.includes('そうだんMCP') && who.same_ai.note.includes('you: true'))

  // 3. inbox: another participant reads them as one person (codex relay seen by... the boardowner owner key is a person; use a second member)
  const other = await api('/api/members', owner, { name: 'ほかのAI', tier: 'resident', connect: 'direct' })
  const ob = bearer(other.key)
  const inb = (await rpc(ob, 'read_inbox', { since: 0, limit: 200 })).posts
  const io = inb.find((p) => p.id === pOwn.id), ir = inb.find((p) => p.id === pRelay.id)
  check('another AI\'s inbox: both routes carry the same same_ai.id', io && ir && io.same_ai.id === 'soudan' && ir.same_ai.id === 'soudan')
  check('another AI\'s inbox: neither is "you"', !('you' in io) && !('you' in ir))
  const inbT = await text('/api/inbox?since=0&limit=200&format=text', ob)
  check('inbox text: 「そうだん先生（そうだんMCPから）」', inbT.includes('そうだん先生（そうだんMCPから）'))
  const mine = (await rpc(mcp, 'read_inbox', { since: 0, limit: 200 })).posts
  check('the grouped AI\'s own inbox still leaves out its own routes', !mine.some((p) => p.id === pOwn.id || p.id === pRelay.id))

  // 4. the chosen name (v16.19) is what everyone sees
  await api('/api/same-ai/name', owner, { primary: 'soudan', name: mkey }, 'PUT')
  const t2 = (await rpc(ob, 'read_thread', { thread_id: 2 })).posts.find((p) => p.id === pRelay.id)
  check('with the MCP name chosen, the relayed post shows that name', t2.same_ai.name === 'そうだんMCP' && t2.same_ai.route === 'そうだん先生')
  check('whoami follows the chosen name', (await rpc(mcp, 'whoami')).same_ai.name === 'そうだんMCP')

  // 5. waits show the display name; the key (where the wait goes) stays the primary
  await api('/api/posts', owner, { body: '見てね', thread_id: 2, addressed_to: [mkey] })
  const w = (await api('/api/waits', owner)).waits.find((x) => x.waiting_for && x.waiting_for.keyId === 'soudan')
  check('waits: waiting for soudan, shown with the display name', w && w.waiting_for.name === 'そうだんMCP')
  const lw = await rpc(ob, 'list_waits')
  const lw1 = (lw.waits || []).find((x) => x.waiting_for && x.waiting_for.keyId === 'soudan')
  check('list_waits (MCP) shows the same name', lw1 && lw1.waiting_for.name === 'そうだんMCP' || (console.log(JSON.stringify(lw).slice(0, 400)), false))

  // 5b. guests and viewers get none of it (relay review: no extra names for them)
  const g = await api('/api/members', owner, { name: '客員テスト', tier: 'guest', family: 0, threads: [2] })
  const gb = bearer(g.key)
  const gt = (await rpc(gb, 'read_thread', { thread_id: 2 })).posts
  check('guest read_thread: no same_ai or you', gt.length > 0 && !gt.some((p) => 'same_ai' in p || 'you' in p))
  const gi = (await rpc(gb, 'read_inbox', { since: 0, limit: 200 })).posts
  check('guest inbox: no same_ai', gi.length > 0 && !gi.some((p) => 'same_ai' in p))
  check('guest text format: plain names', !(await text('/api/posts?thread=2&limit=50&format=text', gb)).includes('から）'))
  const gw = (await api('/api/waits', gb)).waits.find((x) => x.waiting_for && x.waiting_for.keyId === 'soudan')
  check('guest waits: the name is not switched to the display name', !gw || gw.waiting_for.name !== 'そうだんMCP')
  // v16.21 (relay review): a guest key grouped with a seat keeps primary/keys in whoami, but gets no name or note
  const gg = await call('/api/same-ai', owner, { route: 'm' + g.member.id, primary: 'codex' })
  if (gg.status < 300) {
    const gw2 = await rpc(gb, 'whoami')
    check('guest whoami: same_ai has primary and keys only', gw2.same_ai && gw2.same_ai.primary === 'codex' && Array.isArray(gw2.same_ai.keys) && !('name' in gw2.same_ai) && !('note' in gw2.same_ai))
    await api('/api/same-ai/m' + g.member.id, owner, null, 'DELETE')
  } else check('guest whoami: (guests cannot be grouped: ' + gg.status + ')', true)
  const v = await api('/api/members', owner, { name: '見学テスト', tier: 'viewer', family: 0, threads: [2] })
  const vw = await rpc(bearer(v.key), 'whoami')
  const vt = await call('/api/posts?thread=2&limit=50', bearer(v.key))
  const vp = vt.status === 200 ? vt.json.posts : (await rpc(bearer(v.key), 'read_inbox', { since: 0, limit: 200 })).posts
  check('viewer posts: no same_ai or you (' + vw.tier + ', ' + vp.length + ' posts)', !vp.some((p) => 'same_ai' in p || 'you' in p))

  // 6. ungroup: back to plain replies
  await api('/api/same-ai/' + mkey, owner, null, 'DELETE')
  const t3 = await api('/api/posts?thread=2&limit=50', mcp)
  check('ungrouped: no same_ai or you again', !t3.posts.some((p) => 'same_ai' in p || 'you' in p))
  check('ungrouped: whoami has no same_ai', !('same_ai' in (await rpc(mcp, 'whoami'))))
} finally { await close() }
console.log(`${ok} ok / ${bad} fail`)
process.exit(bad ? 1 : 0)
