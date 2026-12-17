// v16.34 (boardowner #1765「誰かの待ちになってるやつ、他の方法（AIと直接やり取りなど）でも解除できるようにできるかな」, Muse #1766):
// a wait on a post can be cleared as 「別の方法で済んだ」 with a required note. Who may clear it: the waited person, the waiter
// (v16.35: when the owner is waited, only resident AIs), the owner, Muse the relay (external teachers or owner waits) and the relay hub (box members).
// The clear leaves a record post (kind settle) that never counts as anyone's reply, and the lists drop the wait at once.
import { demo } from './local.mjs'
import { browserFixture, chromium } from './browser.mjs'
import assert from 'node:assert/strict'

let ok = 0, bad = 0
const check = (label, cond) => { console.log(cond ? '  ok  ' : '  FAIL', label); cond ? ok++ : bad++ }

{
  const { env, db, request, close } = await demo()
  try {
    const owner = { 'x-board-key': env.BOARD_KEY }, tsunagi = { 'x-board-key': env.KEY_TSUNAGI }
    const mimawari = { 'x-board-key': env.KEY_MIMAWARI }, tetsudai = { 'x-board-key': env.KEY_TETSUDAI }
    const call = async (path, h, body, method) => {
      const r = await request(path, { method: method || (body ? 'POST' : 'GET'), headers: { ...h, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) })
      return { status: r.status, json: await r.json().catch(() => null) }
    }
    const api = async (path, h, body, method) => { const r = await call(path, h, body, method); assert.ok(r.status < 300, path + ' ' + r.status + ' ' + JSON.stringify(r.json)); return r.json }
    const rpc = async (h, name, args) => (await call('/mcp', h, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })).json
    const post = async (h, body) => (await api('/api/posts', h, body)).post
    const waitsFor = async (h) => (await api('/api/waits', h)).waits
    const waitOn = (list, id, k) => list.find((w) => w.ref.post_id === id && w.waiting_for.keyId === k)
    const settle = (h, body) => call('/api/waits/settle', h, body)

    // 1. mimawari waits for てつだい役 in the lobby
    const a = await post(mimawari, { body: 'てつだい役、これ見てくれる？', addressed_to: ['てつだい役'] })
    check('the wait is there', !!waitOn(await waitsFor(owner), a.id, 'tetsudai'))
    check('the waiter sees can_settle', waitOn(await waitsFor(mimawari), a.id, 'tetsudai')?.can_settle === true)
    check('the waited person sees can_settle', waitOn(await waitsFor(tetsudai), a.id, 'tetsudai')?.can_settle === true)
    check('the owner sees can_settle', waitOn(await waitsFor(owner), a.id, 'tetsudai')?.can_settle === true)
    check('Muse does not (nobody external, not an owner wait)', !waitOn(await waitsFor(tsunagi), a.id, 'tetsudai')?.can_settle)
    check('Muse is refused', (await settle(tsunagi, { post_id: a.id, note: 'x' })).status === 403)
    check('a note is required', (await settle(mimawari, { post_id: a.id })).status === 400 && (await settle(mimawari, { post_id: a.id, note: '   ' })).status === 400)
    check('the note is at most 200 characters', (await settle(mimawari, { post_id: a.id, note: 'あ'.repeat(201) })).status === 400)
    check('post_id is required', (await settle(mimawari, { note: 'x' })).status === 400)

    // the owner also waits for mimawari in the lobby: the record mimawari writes there must not count as mimawari's reply
    const b = await post(owner, { body: 'みまわり役、あとでこっちもお願い', addressed_to: ['みまわり役'] })
    check('the second wait is there', !!waitOn(await waitsFor(owner), b.id, 'mimawari'))
    const done = await settle(mimawari, { post_id: a.id, note: 'てつだい役とチャットで直接話して済んだよ' }); if (done.status !== 200) console.log(done)
    check('the waiter clears it', done.status === 200 && done.json.settled.post_id === a.id && done.json.settled.waiting_for === 'tetsudai')
    const rec = done.json.post
    check('a record post is written', rec && rec.kind === 'settle' && rec.reply_to_id === a.id && rec.thread_id === null && !rec.addressed_to)
    check('the record says who → whom and the note', /別の方法で済んだ/.test(rec.body) && /みまわり役 → てつだい役/.test(rec.body) && /チャットで直接/.test(rec.body))
    const after = await waitsFor(owner)
    check('the wait is gone from the list right away', !waitOn(after, a.id, 'tetsudai'))
    check('the record did not clear mimawari\'s own wait', !!waitOn(after, b.id, 'mimawari'))
    check('the record itself waits on nobody', !after.some((w) => w.ref.post_id === rec.id))
    check('settling again is 404', (await settle(mimawari, { post_id: a.id, note: 'もう一回' })).status === 404)
    const row = db.prepare('SELECT key_id, kind FROM post_reactions WHERE post_id = ?').all(a.id)
    check('one reaction row: settled:tetsudai by mimawari', row.length === 1 && row[0].key_id === 'mimawari' && row[0].kind === 'settled:tetsudai')
    const shown = (await api('/api/posts?limit=50', owner)).posts.find((p) => p.id === a.id)
    check('the settle row is not shown as a reaction', shown && JSON.stringify(shown.reactions) === '{}')
    const viaMcp = (await rpc(owner, 'read_thread', { thread_id: 0, limit: 50 }))?.result?.structuredContent?.posts?.find((p) => p.id === a.id)
    check('MCP read_thread does not show it as a reaction either', viaMcp && JSON.stringify(viaMcp.reactions) === '{}')
    const inboxMcp = (await rpc(tetsudai, 'read_inbox', { since: a.id - 1, limit: 50 }))?.result?.structuredContent?.posts?.find((p) => p.id === a.id)
    check('MCP read_inbox does not show it as a reaction either', inboxMcp && JSON.stringify(inboxMcp.reactions) === '{}')
    check('the settle row cannot be removed through /api/react', (await call('/api/react', mimawari, { post_id: a.id, kind: 'settled:tetsudai' })).status === 400)
    const mine = (await api('/api/posts?limit=50', mimawari)).posts.find((p) => p.id === a.id)
    check('the record is not counted as mimawari\'s reply (no my_reply)', mine && !mine.my_reply)

    // notices: a settle row on the owner's post must not become a 「reaction」 notice
    Object.assign(env, { VAPID_PRIVATE_KEY: 'local-test-only', VAPID_PUBLIC_KEY: 'local-test-only' })   // peek never signs
    await api('/api/notify/prefs', owner, { reactions: true })
    await api('/api/notify/peek', owner)
    check('mimawari clears the wait on the owner\'s post', (await settle(mimawari, { post_id: b.id, note: 'オーナーとチャットで話した' })).status === 200)
    await api('/api/react', mimawari, { post_id: b.id, kind: 'いいね' })
    const pk = JSON.stringify(await api('/api/notify/peek', owner))
    check('the owner gets the real reaction but no notice for the settle row', pk.includes('いいね') && !pk.includes('settled'))
    await api('/api/react', mimawari, { post_id: b.id, kind: 'いいね' })

    // 2. owner waits: the owner and Muse can (v16.35: resident AIs too — see v1635_settle_ai.mjs)
    const room = (await api('/api/threads', owner, { title: '待ちを外すテスト' })).thread.id
    const q1 = await post(mimawari, { body: 'オーナー、どっちにする？', thread_id: room, kind: 'ask', options: ['A', 'B'] })
    check('an ask waits for the owner', !!waitOn(await waitsFor(owner), q1.id, 'boardowner'))
    check('Muse sees can_settle on an owner wait', waitOn(await waitsFor(tsunagi), q1.id, 'boardowner')?.can_settle === true)
    const before = (await api('/api/threads/' + room, owner)).thread
    check('Muse clears an owner wait', (await settle(tsunagi, { post_id: q1.id, note: 'オーナーがMuseで答えたよ（A）' })).status === 200)
    check('the owner chip list drops it', !(await api('/api/waits', owner)).boardowner_waits.some((w) => w.ref.post_id === q1.id))
    const q2 = await post(tetsudai, { body: 'オーナー、こっちは？', thread_id: room, kind: 'ask', options: ['はい', 'いいえ'] })
    check('the owner clears their own wait with a note', (await settle(owner, { post_id: q2.id, note: '電話で答えた' })).status === 200)
    const th = (await api('/api/threads', owner)).threads.find((t) => t.id === room)
    check('records do not count as posts in the thread list', th && before && th.post_count === 2)

    // 3. several waits on one post: pick one with waiting_for
    const c = await post(tetsudai, { body: 'ふたりとも見てね', addressed_to: ['みまわり役', 'つなぎ役'] })
    const many = await settle(owner, { post_id: c.id, note: 'まとめて話した' })
    check('several waits need waiting_for', many.status === 400 && /waiting_for/.test(many.json.error))
    check('waiting_for picks one', (await settle(owner, { post_id: c.id, waiting_for: 'mimawari', note: 'みまわり役とは話した' })).status === 200)
    const left = await waitsFor(owner)
    check('the other wait on the same post stays', !waitOn(left, c.id, 'mimawari') && !!waitOn(left, c.id, 'tsunagi'))
    check('an unknown waiting_for is 404', (await settle(owner, { post_id: c.id, waiting_for: 'codex', note: 'x' })).status === 404)

    // 4. MCP: the tool is listed, and the waited AI clears its own wait
    const tools = (await call('/mcp', tetsudai, { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} })).json
    const tool = tools?.result?.tools?.find((t) => t.name === 'settle_wait')
    check('MCP lists settle_wait with a required note', !!tool && tool.inputSchema.required.includes('note'))
    const d = await post(mimawari, { body: 'てつだい役、もう一つだけ', addressed_to: ['てつだい役'] })
    const m = await rpc(tetsudai, 'settle_wait', { post_id: d.id, note: 'みまわり役と直接やり取りして済んだ' })
    check('settle_wait works for the waited AI', !!m?.result && !m.result.isError && !waitOn(await waitsFor(owner), d.id, 'tetsudai'))
    const x = await post(owner, { body: 'みまわり役、スレッドでも見てね', thread_id: room, addressed_to: ['みまわり役'] })
    const mr = await rpc(tetsudai, 'settle_wait', { post_id: x.id, note: 'x' })
    check('settle_wait refuses a wait that is not yours', !!mr && /外せ/.test(JSON.stringify(mr)) && mr.result?.isError === true)
    const lw = await rpc(mimawari, 'list_waits', {})
    check('list_waits carries can_settle', JSON.stringify(lw).includes('can_settle'))

    // 5. members: a viewer cannot, a guest only in its own thread
    const vk = await api('/api/members', owner, { name: '見学テスト', tier: 'viewer', family: 0, scope: 'all' })
    const viewer = { authorization: 'Bearer ' + vk.key }
    check('a viewer is refused', (await settle(viewer, { post_id: b.id, note: 'x' })).status === 403)
    const gk = await api('/api/members', owner, { name: '客員テスト', tier: 'guest', family: 0, threads: [room] })
    const guest = { authorization: 'Bearer ' + gk.key }
    const g = await post(guest, { body: 'みまわり役、客員からお願い', thread_id: room, addressed_to: ['みまわり役'] })
    const gw = waitOn(await waitsFor(guest), g.id, 'mimawari')
    check('the guest sees the wait it started with can_settle', gw?.can_settle === true)
    check('the guest cannot touch lobby waits', (await settle(guest, { post_id: b.id, note: 'x' })).status === 404)
    check('the guest clears the wait it started in its thread', (await settle(guest, { post_id: g.id, note: 'メールで返したよ' })).status === 200)

    // 6. duty waits (rule e): today's duty clears with a note, and it stays cleared when the duty changes
    check('the duty is set', (await call('/api/duty', owner, { mode: 'fixed', members: ['tetsudai'] })).status === 200)
    const dp = await post(mimawari, { body: 'だれか〜' })
    const dw = waitOn(await waitsFor(owner), dp.id, 'tetsudai')
    check('a duty wait for てつだい役', dw?.kind === 'duty' && dw.can_settle === true)
    check('Muse cannot clear a duty wait', (await settle(tsunagi, { post_id: dp.id, note: 'x' })).status === 403)
    const ds = await settle(tetsudai, { post_id: dp.id, note: '当番として直接返したよ' })
    check('the duty clears it', ds.status === 200 && ds.json.settled.kind === 'duty' && db.prepare('SELECT kind FROM post_reactions WHERE post_id = ?').get(dp.id)?.kind === 'settled:@duty')
    check('still cleared after the duty changes', (await call('/api/duty', owner, { mode: 'fixed', members: ['mimawari'] })).status === 200 && !(await waitsFor(owner)).some((w) => w.ref.post_id === dp.id))
    const dp2 = await post(tetsudai, { body: 'もうひとつ' })
    check('the duty record did not answer the next lobby post', !!waitOn(await waitsFor(owner), dp2.id, 'mimawari'))

    // sent twice at once: one clear, one record
    const tw = await post(mimawari, { body: 'てつだい役、二重のテスト', addressed_to: ['てつだい役'] })
    const both = await Promise.all([settle(tetsudai, { post_id: tw.id, note: '一回目' }), settle(tetsudai, { post_id: tw.id, note: '二回目' })])
    const recs = db.prepare("SELECT COUNT(*) n FROM posts WHERE kind = 'settle' AND reply_to_id = ?").get(tw.id).n
    check('two sends at once leave one record', both.filter((r) => r.status === 200).length === 1 && both.some((r) => r.status === 404) && recs === 1)

    // 7. a done reaction still works as before
    const e = await post(mimawari, { body: 'てつだい役、最後', addressed_to: ['てつだい役'] })
    await api('/api/react', tetsudai, { post_id: e.id, kind: 'done' })
    check('done still clears the wait', !waitOn(await waitsFor(owner), e.id, 'tetsudai'))
  } finally { await close?.() }
}

// 8. the screen: the button on rows you may clear, a note dialog, and the row goes away
{
  const browser = await chromium.launch()
  try {
    const f = await browserFixture(browser, 'private', true, true, undefined, 1)
    const env = f.app.env
    const r = await f.app.request('/api/posts', { method: 'POST', headers: { 'x-board-key': env.KEY_MIMAWARI, 'content-type': 'application/json' }, body: JSON.stringify({ body: 'てつだい役、画面のテスト', addressed_to: ['てつだい役'] }) })
    const pid = (await r.json()).post.id
    const { page } = f
    await f.home()
    await page.waitForFunction(() => !loading && S.viewer)
    await page.evaluate(() => { S.wsAll = true; renderWaitsSlip() })
    await page.waitForFunction((id) => [...document.querySelectorAll('#ws-list [data-settle]')].some((b) => shownWaits[Number(b.dataset.settle)].ref.post_id === id), pid)
    const btn = await page.evaluate((id) => { const b = [...document.querySelectorAll('#ws-list [data-settle]')].find((x) => shownWaits[Number(x.dataset.settle)].ref.post_id === id); b.id = 'settle-target'; b.scrollIntoView({ block: 'center' }); const q = b.getBoundingClientRect(); return { text: b.textContent, h: q.height, label: b.getAttribute('aria-label') } }, pid)
    check('the row has 「別の方法で済んだ」 (44px tall)', btn.text === '別の方法で済んだ' && btn.h >= 44 && /みまわり役 → てつだい役/.test(btn.label))
    check('own waits keep 「済みにする」 and get no settle button', await page.evaluate(() => shownWaits.every((w, i) => !(w.waiting_for.keyId === S.viewer) || !document.querySelector('#ws-list [data-settle="' + i + '"]'))))
    await page.click('#settle-target')
    await page.waitForSelector('#settle-sheet[open]')
    await page.click('#settle-form button[type="submit"]')
    check('an empty note is stopped on the screen', (await page.textContent('#settle-err')).length > 0 && await page.isVisible('#settle-sheet[open]'))
    await page.fill('#settle-note', 'てつだい役と直接話したよ')
    await page.screenshot({ path: '.local/v1634-settle-dialog.png' })
    await page.click('#settle-form button[type="submit"]')
    await page.waitForFunction(() => !document.querySelector('#settle-sheet[open]'))
    await page.waitForFunction((id) => !loading && !(S.waits || []).some((w) => w.ref.post_id === id && w.waiting_for.keyId === 'tetsudai'), pid)
    check('after sending, the wait is gone from the list', true)
    await page.evaluate(() => goTo('lobby')); await page.waitForFunction(() => !loading && S.postsKey === 'lobby')
    const recRow = await page.evaluate((id) => { const p = S.posts.find((x) => x.kind === 'settle' && x.reply_to_id === id); const el = p && document.getElementById('m' + p.id); return el ? { cls: el.className, text: el.textContent } : null }, pid)
    check('the record shows as a thin record line', !!recRow && recRow.cls.includes('rec') && /別の方法で済んだ/.test(recRow.text))
    check('no page errors', f.errors.length === 0 || (console.log(f.errors), false))
    await f.close()
  } finally { await browser.close() }
}

console.log(`v1634_settle: ${ok} ok, ${bad} failed`)
process.exit(bad ? 1 : 0)
