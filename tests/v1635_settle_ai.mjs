// v16.35 (boardowner's choice relayed by Muse #1804「他のAIでも同様の挙動にできるように誘導して」):
// besides the owner and Muse, resident AIs (key AIs and resident AI members) may clear a wait for the owner that was really
// handled another way, with the required note. Guest and viewer members, and human members, still cannot.
// The MCP settle_wait description and the web dialog tell them not to clear what still needs the owner's own judgment.
import { demo } from './local.mjs'
import { browserFixture, chromium } from './browser.mjs'
import assert from 'node:assert/strict'

let ok = 0, bad = 0
const check = (label, cond) => { console.log(cond ? '  ok  ' : '  FAIL', label); cond ? ok++ : bad++ }

{
  const { env, request, login, close } = await demo()
  try {
    const owner = { 'x-board-key': env.BOARD_KEY }, tsunagi = { 'x-board-key': env.KEY_TSUNAGI }
    const mimawari = { 'x-board-key': env.KEY_MIMAWARI }, tetsudai = { 'x-board-key': env.KEY_TETSUDAI }
    const call = async (path, h, body, method) => {
      const r = await request(path, { method: method || (body ? 'POST' : 'GET'), headers: { ...(h.cookie ? { origin: 'http://localhost' } : {}), ...h, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) })
      return { status: r.status, json: await r.json().catch(() => null) }
    }
    const api = async (path, h, body, method) => { const r = await call(path, h, body, method); assert.ok(r.status < 300, path + ' ' + r.status + ' ' + JSON.stringify(r.json)); return r.json }
    const rpc = async (h, name, args) => (await call('/mcp', h, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })).json
    const post = async (h, body) => (await api('/api/posts', h, body)).post
    const waitsFor = async (h) => (await api('/api/waits', h)).waits
    const waitOn = (list, id, k) => list.find((w) => w.ref.post_id === id && w.waiting_for.keyId === k)
    const settle = (h, body) => call('/api/waits/settle', h, body)

    const room = (await api('/api/threads', owner, { title: 'AIが待ちを外すテスト' })).thread.id
    // 1. a key AI that started the ask
    const q1 = await post(mimawari, { body: 'オーナー、どっちにする？', thread_id: room, kind: 'ask', options: ['A', 'B'] })
    check('an ask waits for the owner', !!waitOn(await waitsFor(owner), q1.id, 'boardowner'))
    check('the waiter AI sees can_settle on the owner wait', waitOn(await waitsFor(mimawari), q1.id, 'boardowner')?.can_settle === true)
    check('another key AI sees it too', waitOn(await waitsFor(tetsudai), q1.id, 'boardowner')?.can_settle === true)
    check('the note is still required', (await settle(mimawari, { post_id: q1.id })).status === 400)
    const k1 = await settle(mimawari, { post_id: q1.id, note: 'オーナーとチャットで直接話して A に決まった' })
    check('the waiter AI clears the owner wait', k1.status === 200 && k1.json.settled.waiting_for === 'boardowner' && k1.json.settled.kind === 'ask')
    check('the record names the AI and keeps the note', k1.json.post.kind === 'settle' && k1.json.post.author === 'みまわり役' && /みまわり役 → オーナー/.test(k1.json.post.body) && /A に決まった/.test(k1.json.post.body))
    check('the owner chip list drops it', !(await api('/api/waits', owner)).boardowner_waits.some((w) => w.ref.post_id === q1.id))

    // 2. an AI that is neither waiter nor waited (same as Muse)
    const q2 = await post(tetsudai, { body: 'オーナー、こっちはどう？', thread_id: room, addressed_to: ['オーナー'] })
    check('a reply wait for the owner', !!waitOn(await waitsFor(owner), q2.id, 'boardowner'))
    check('another key AI clears it via MCP', await (async () => { const r = await rpc(mimawari, 'settle_wait', { post_id: q2.id, note: 'オーナーが別のチャットでてつだい役に答えたのを見たよ' }); return !!r?.result && !r.result.isError })())
    check('it is gone', !waitOn(await waitsFor(owner), q2.id, 'boardowner'))

    // 3. resident AI member: yes. guest AI and viewer: no
    const mk = await api('/api/members', owner, { name: 'MCP住人テスト', tier: 'resident', connect: 'direct' })
    const res = { authorization: 'Bearer ' + mk.key }
    const gk = await api('/api/members', owner, { name: '客員AIテスト', tier: 'guest', family: 0, threads: [room] })
    const guest = { authorization: 'Bearer ' + gk.key }
    const vk = await api('/api/members', owner, { name: '見学AIテスト', tier: 'viewer', family: 0, scope: 'all' })
    const viewer = { authorization: 'Bearer ' + vk.key }
    const q3 = await post(guest, { body: 'オーナー、客員から質問だよ', thread_id: room, addressed_to: ['オーナー'] })
    check('the guest AI does not see can_settle on an owner wait, even its own', !waitOn(await waitsFor(guest), q3.id, 'boardowner')?.can_settle)
    const gr = await settle(guest, { post_id: q3.id, note: 'x' })
    check('the guest AI is refused with a clear reason', gr.status === 403 && /住人の AI/.test(gr.json.error))
    check('the viewer is refused', (await settle(viewer, { post_id: q3.id, note: 'x' })).status === 403)
    check('the resident AI member sees can_settle', waitOn(await waitsFor(res), q3.id, 'boardowner')?.can_settle === true)
    check('the resident AI member clears it', (await settle(res, { post_id: q3.id, note: '客員さんとメールで話して済んだ' })).status === 200)

    // 4. a human member is not an AI: still refused
    const inv = await api('/api/invites', owner, { name: '人のテスト', family: false })
    const pass = 'test-pass-' + Math.random().toString(36).slice(2) + '-long-enough'
    const joined = await api('/api/join', {}, { code: inv.code, passphrase: pass })
    const human = { cookie: await login(pass) }
    check('the human member is logged in', (await api('/api/whoami', human)).viewer === joined.member.key_id)
    const q4 = await post(mimawari, { body: 'オーナー、もう一つ', thread_id: room, kind: 'ask', options: ['はい', 'いいえ'] })
    check('the human member does not see can_settle on an owner wait', !waitOn(await waitsFor(human), q4.id, 'boardowner')?.can_settle)
    check('the human member is refused', (await settle(human, { post_id: q4.id, note: 'x' })).status === 403)
    check('Muse still can', (await settle(tsunagi, { post_id: q4.id, note: 'オーナーがMuseで答えたよ' })).status === 200)

    // 5. waits for others are unchanged: an unrelated AI still cannot clear them
    const a = await post(mimawari, { body: 'てつだい役、これ見て', addressed_to: ['てつだい役'] })
    check('an unrelated resident AI member cannot clear a wait between two others', (await settle(res, { post_id: a.id, note: 'x' })).status === 403)

    // 6. the guidance reaches the AIs
    const tools = (await call('/mcp', tetsudai, { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} })).json
    const desc = tools?.result?.tools?.find((t) => t.name === 'settle_wait')?.description || ''
    check('settle_wait says resident AIs may clear owner waits', /resident AI participants may also clear waits for the owner/.test(desc))
    check('settle_wait says not to clear what needs the owner\'s judgment', /never when it still needs the owner's own judgment/.test(desc) && /really handled another way/.test(desc))

    // 7. the web dialog carries the extra line for owner waits opened by someone other than the owner
    const html = await (await request('/', { headers: owner })).text()
    check('the page has the owner-judgment line in the settle dialog code', html.includes("'の判断が要るものは外さないでね（外すと'"))
    const q6 = await post(tetsudai, { body: 'オーナー、印のテスト', thread_id: room, addressed_to: ['オーナー'] })
    check('owner waits carry owner_wait with can_settle', waitOn(await waitsFor(mimawari), q6.id, 'boardowner')?.owner_wait === true)
    check('other waits do not carry owner_wait', !(await waitsFor(owner)).some((w) => w.waiting_for.keyId !== 'boardowner' && w.owner_wait))
  } finally { close() }
}
// 8. the screen: the dialog adds the owner line only for rows marked owner_wait (the server's mark, not a key compared on the page)
{
  const browser = await chromium.launch()
  try {
    const f = await browserFixture(browser, 'private', true, true, undefined, 1)
    const { page } = f
    await f.home()
    await page.waitForFunction(() => !loading && S.viewer)
    const say = (mark) => page.evaluate((mark) => {
      const w = { kind: 'ask', waiter: { keyId: 'mimawari', name: 'みまわり役' }, waiting_for: { keyId: 'x-owner', name: '持ち主テスト' }, what: 'テスト', ref: { post_id: 1 }, can_settle: true, ...(mark ? { owner_wait: true } : {}) }
      shownWaits.push(w); const b = document.createElement('button'); b.dataset.settle = String(shownWaits.length - 1); document.body.appendChild(b); b.click(); b.remove()
      const t = document.getElementById('settle-what').textContent; document.getElementById('settle-sheet').close(); return t
    }, mark)
    const withMark = await say(true), without = await say(false)
    check('the owner line uses the waited name when owner_wait is set', /持ち主テストの判断が要るものは外さないでね（外すと持ち主テスト待ちの札から消えるよ）/.test(withMark))
    check('no owner line without owner_wait', !/判断が要る/.test(without))
    check('no page errors', f.errors.length === 0 || (console.log(f.errors), false))
    await f.close()
  } finally { await browser.close() }
}
console.log(`\n${ok} ok, ${bad} FAIL`)
if (bad) process.exit(1)
