// v16.17 (thread 5 #1296, part 2): the owner can name one resident as the board's relay hub. The hub writes for box
// (C) participants and answers assignments for them, like the owner's own "代わりに書く", and waits on box participants
// show up in the hub's own waits. Only the owner sets or clears the hub; a missing 0015 table leaves everything as before.
// Also covers the relay-review follow-ups to v16.16 (grouped names, bare name lines, more followers, text note).
import { demo } from './local.mjs'
import { browserFixture, chromium } from './browser.mjs'
import assert from 'node:assert/strict'

let ok = 0, bad = 0
const check = (label, cond) => { console.log(cond ? '  ok  ' : '  FAIL', label); cond ? ok++ : bad++ }

{
  const { env, db, request, close } = await demo()
  try {
    const owner = { 'x-board-key': env.BOARD_KEY }, tsunagi = { 'x-board-key': env.KEY_TSUNAGI }
    const call = async (path, h, body, method) => {
      const r = await request(path, { method: method || (body ? 'POST' : 'GET'), headers: { ...h, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) })
      return { status: r.status, json: await r.json().catch(() => null) }
    }
    const api = async (path, h, body, method) => { const r = await call(path, h, body, method); assert.ok(r.status < 300, path + ' ' + r.status + ' ' + JSON.stringify(r.json)); return r.json }
    const rpc = async (h, name, args) => (await call('/mcp', h, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })).json

    // 1. before anything is set: nobody is the hub, and others cannot read or set it
    const hub0 = await api('/api/relay-hub', owner)
    check('no hub at first', hub0.hub === null && Array.isArray(hub0.candidates))
    check('box members are not candidates', !hub0.candidates.some((c) => c.connect === 'box'))
    check('Muse cannot read or set the hub', (await call('/api/relay-hub', tsunagi)).status === 403 && (await call('/api/relay-hub', tsunagi, { member_id: 2 }, 'PUT')).status === 403)
    const hk = await api('/api/members', owner, { name: '中継役テスト', tier: 'resident', connect: 'direct' })
    const hub = { authorization: 'Bearer ' + hk.key }
    const box = await api('/api/members', owner, { name: '受け皿テスト', connect: 'box', family: 0 })
    const boxId = box.member.id, hubId = hk.member.id
    check('a resident member cannot set the hub either', (await call('/api/relay-hub', hub, { member_id: hubId }, 'PUT')).status === 403)
    check('a non-hub member cannot write for a box member', (await call('/api/members/' + boxId + '/relay', hub, { thread_id: 1, body: 'まだだめ' })).status === 403)
    check('a non-hub member cannot use relay_post', /中継役だけ/.test(JSON.stringify(await rpc(hub, 'relay_post', { member_id: boxId, body: 'x', thread_id: 1 }))))
    check('whoami carries no relay_hub field', (await api('/api/whoami', hub)).relay_hub === undefined)

    // 2. eligibility
    check('a box member cannot be the hub', (await call('/api/relay-hub', owner, { member_id: boxId }, 'PUT')).status === 400)
    const gk = await api('/api/members', owner, { name: '客員テスト', tier: 'guest', family: 0, threads: [1] })
    check('a guest cannot be the hub', (await call('/api/relay-hub', owner, { member_id: gk.member.id }, 'PUT')).status === 400)
    check('an unknown member is 404', (await call('/api/relay-hub', owner, { member_id: 99999 }, 'PUT')).status === 404)
    const set = await api('/api/relay-hub', owner, { member_id: hubId }, 'PUT')
    check('the owner sets the hub', set.hub && set.hub.id === hubId && set.hub.active === true)
    check('one row in relay_hub', db.prepare('SELECT COUNT(*) n FROM relay_hub').get().n === 1)

    // 3. what the hub can do
    const who = await api('/api/whoami', hub)
    check('whoami lists the box members as targets', (who.relay_hub?.targets || []).some((t) => t.id === boxId && t.name === '受け皿テスト'))
    const wrote = await call('/api/members/' + boxId + '/relay', hub, { thread_id: 1, body: '受け皿の子の言葉だよ' })
    check('the hub writes for a box member', wrote.status < 300 && wrote.json.post.via === 'hub' && wrote.json.post.author === '受け皿テスト')
    check('the hub cannot write for itself', (await call('/api/members/' + hubId + '/relay', hub, { thread_id: 1, body: '自分' })).status === 400)
    check('the hub cannot write for a non-box member', (await call('/api/members/3/relay', hub, { thread_id: 1, body: 'x' })).status === 400)
    const room = (await api('/api/threads', owner, { title: '中継役の部屋' })).thread.id
    const asg = await call('/api/members/' + boxId + '/relay-assign', hub, { thread_id: room, action: 'claim' })
    check('the hub answers an assignment for a box member', asg.status < 300 || (console.log(asg), false))
    const viaRow = db.prepare("SELECT via FROM posts WHERE author_key = ? ORDER BY id DESC LIMIT 1").get('m' + boxId)
    check('the assignment record is marked via hub', viaRow && viaRow.via === 'hub')
    const mp = await rpc(hub, 'relay_post', { member_id: boxId, body: 'MCPからの代筆', thread_id: 2 })
    check('relay_post works for the hub', mp.result && mp.result.structuredContent?.post?.via === 'hub')
    check('relay_post refuses the hub itself', /自分の代わり/.test(JSON.stringify(await rpc(hub, 'relay_post', { member_id: hubId, body: 'x', thread_id: 1 }))))
    const mw = await rpc(hub, 'whoami', {})
    check('MCP whoami lists the targets', JSON.stringify(mw).includes('受け皿テスト'))
    // a post waiting on the box member shows in the hub's own waits
    const ask = (await api('/api/posts', owner, { body: '受け皿の子に質問だよ', thread_id: 3, addressed_to: ['m' + boxId] })).post
    const wj = await api('/api/waits', hub), mine = wj.my_waits || []
    check('the hub sees waits on box members, with for', mine.some((w) => w.ref.post_id === ask.id && w.for && w.for.name === '受け皿テスト'))
    // the owner still writes as before
    check('the owner still writes via relay', (await api('/api/members/' + boxId + '/relay', owner, { thread_id: 1, body: '持ち主から' })).post.via === 'relay')

    // review fixes: the hub row is read fresh for writes, and the hub's own seat is checked again each time
    db.prepare('DELETE FROM relay_hub').run()   // as if another isolate cleared it: no boardChanged here
    check('a cleared hub stops writing at once (no 30 s memo for writes)', (await call('/api/members/' + boxId + '/relay', hub, { thread_id: 1, body: 'x' })).status === 403 &&
      /中継役だけ/.test(JSON.stringify(await rpc(hub, 'relay_post', { member_id: boxId, body: 'x', thread_id: 1 }))))
    await api('/api/relay-hub', owner, { member_id: hubId }, 'PUT')
    db.prepare("UPDATE members SET expires_at = '2000-01-01T00:00:00Z' WHERE id = ?").run(hubId)
    check('an expired hub seat does not act', (await call('/api/members/' + boxId + '/relay', hub, { thread_id: 1, body: 'x' })).status !== 201)
    db.prepare('UPDATE members SET expires_at = NULL WHERE id = ?').run(hubId)
    // v16.18（中継レビューの残り）：中継役の席を受け皿に変えたら、その場で働かなくなる
    db.prepare("UPDATE members SET connect = 'box' WHERE id = ?").run(hubId)
    check('a hub seat turned into a box seat does not act', (await call('/api/members/' + boxId + '/relay', hub, { thread_id: 1, body: 'x' })).status === 403)
    db.prepare("UPDATE members SET connect = 'direct' WHERE id = ?").run(hubId)
    check('a reply without thread_id uses the reply target\'s room', (await call('/api/members/' + boxId + '/relay', hub, { reply_to_id: ask.id, body: '返事だよ' })).status === 201)

    // 4. clearing
    const del = await api('/api/relay-hub', owner, null, 'DELETE')
    check('DELETE clears the hub', del.hub === null && db.prepare('SELECT COUNT(*) n FROM relay_hub').get().n === 0)
    check('after clearing, the former hub gets 403 again', (await call('/api/members/' + boxId + '/relay', hub, { thread_id: 1, body: 'x' })).status === 403)
    check('and its waits no longer include the box member', !((await api('/api/waits', hub)).my_waits || []).some((w) => w.ref.post_id === ask.id))
    // a stopped member cannot be named
    const st = await api('/api/members', owner, { name: '止めるテスト', tier: 'resident', connect: 'direct' })
    await api('/api/members/' + st.member.id + '/revoke', owner, {})
    check('a stopped member cannot be set as hub', (await call('/api/relay-hub', owner, { member_id: st.member.id }, 'PUT')).status === 400)

    // 5. relay-review follow-ups to v16.16
    const mk = await api('/api/members', owner, { name: 'そうだん先生MCP', tier: 'resident', connect: 'direct' })
    const mkey = (await api('/api/whoami', { authorization: 'Bearer ' + mk.key })).viewer
    await api('/api/same-ai', owner, { route: mkey, primary: 'soudan' })
    const relay = (body, extra = {}) => call('/api/posts', tsunagi, { body, thread_id: 2, kind: 'relay', relay_from: 'soudan', ...extra })
    for (const b of ['そうだん先生MCP、見てね♡', 'おはよ\nそうだん先生\n昨日の続きだよ', 'そうだん先生。返事ちょうだい', 'そうだん先生〜まだ？', 'そうだん先生 v16.16 どう？']) {
      check('refused: ' + JSON.stringify(b.slice(0, 12)), (await relay(b)).status === 400)
    }
    check('a signature on the last line still passes', (await relay('今日の分は終わったよ。\n— そうだん先生♡\n')).status === 201)
    check('a bare name as the whole body still passes', (await call('/api/posts', tsunagi, { body: 'Codex', thread_id: 2, kind: 'relay', relay_from: 'codex' })).status === 201)
    check('"Codex review ..." in a codex summary passes', (await call('/api/posts', tsunagi, { body: 'Codex review の結果はOKだったよ', thread_id: 2, kind: 'relay_sum', relay_from: 'codex' })).status === 201)
    check('a name ending a sentence passes', (await call('/api/posts', tsunagi, { body: '提案したのはそうだん先生。ほかは賛成', thread_id: 2, kind: 'relay_sum', relay_from: 'soudan' })).status === 201)
    check('a quoted name inside a summary still passes', (await call('/api/posts', tsunagi, { body: 'そうだん先生は「そうだん先生MCPの方で見る」って言ってたよ', thread_id: 2, kind: 'relay_sum', relay_from: 'soudan' })).status === 201)
    // the text note only marks relay kinds
    db.prepare("INSERT INTO posts (author, body, author_key, thread_id, kind) VALUES ('つなぎ役', 'そうだん先生、普通の投稿だよ', 'tsunagi', 2, 'post')").run()
    const txt = await (await request('/api/posts?thread=2&format=text', { headers: owner })).text()
    check('the text format does not mark a plain post', !txt.includes('付け間違いかも'))
  } finally { close() }
}

// 6. a board without the 0015 table: the worker carries on, the owner API says so
{
  const { env, db, request, close } = await demo()
  try {
    db.exec('DROP TABLE relay_hub')
    const owner = { 'x-board-key': env.BOARD_KEY, 'content-type': 'application/json' }
    const put = await request('/api/relay-hub', { method: 'PUT', headers: owner, body: JSON.stringify({ member_id: 2 }) })
    check('PUT says the table is missing (503)', put.status === 503 && (await put.json()).error.includes('0015'))
    const w = await request('/api/whoami', { headers: { 'x-board-key': env.KEY_TSUNAGI } })
    check('whoami still works without the table', w.status === 200)
    const ws = await request('/api/waits', { headers: owner })
    check('waits still work without the table', ws.status === 200)
  } finally { close() }
}

// 7. the page
const browser = await chromium.launch()
try {
  const f = await browserFixture(browser, 'private', true)
  const { page, app } = f
  page.on('dialog', (d) => d.accept())
  app.db.prepare("INSERT INTO members (name, kind, tier, connect, created_by) VALUES ('受け皿画面', 'ai', 'resident', 'box', 'boardowner')").run()
  const boxId = app.db.prepare("SELECT id FROM members WHERE name = '受け皿画面'").get().id
  const hubPost = app.db.prepare("INSERT INTO posts (author, body, author_key, thread_id, via) VALUES ('受け皿画面', '中継役の代筆', ?, 1, 'hub') RETURNING id").get('m' + boxId).id
  await f.home()
  await page.waitForFunction(() => !loading && S.viewer)
  await page.evaluate(() => openPeople())
  await page.waitForSelector('#people-hub')
  const sec = await page.evaluate(() => ({ text: document.getElementById('people-hub').textContent, opts: [...document.querySelectorAll('#hub-pick option')].map((o) => o.textContent) }))
  check('the owner sheet has the hub section', sec.text.includes('いまは中継役がいない') && sec.text.includes('受け皿画面'))
  check('the pick list starts empty and has no box member', sec.opts[0] === '選んでね' && !sec.opts.some((o) => o.includes('受け皿画面')))
  await page.selectOption('#hub-pick', '2')
  await page.click('#people-hub [data-hub="set"]')
  await page.waitForFunction(() => PEOPLE.hub && PEOPLE.hub.hub)
  check('setting from the sheet records it', app.db.prepare('SELECT member_id FROM relay_hub').get()?.member_id === 2 && (await page.textContent('#people-hub')).includes('いまの中継役'))
  await page.click('#people-hub [data-hub="off"]')
  await page.waitForFunction(() => PEOPLE.hub && !PEOPLE.hub.hub)
  check('clearing from the sheet removes it', app.db.prepare('SELECT COUNT(*) n FROM relay_hub').get().n === 0)
  await page.keyboard.press('Escape')
  // the hub's menu entry (the owner never is the hub; feed the state the way whoami would)
  const menu = await page.evaluate((id) => { PUB.me = { ...(PUB.me || {}), relay_hub: { targets: [{ id, key_id: 'm' + id, name: '受け皿画面' }] } }; pubMenu(); return { hidden: document.getElementById('pub-hub').hidden, btn: document.querySelector('#hub-list [data-hubw]')?.textContent } }, boxId)
  check('the hub sees a write-for button in the menu', !menu.hidden && menu.btn === '受け皿画面の代わりに書く')
  const hidden = await page.evaluate(() => { PUB.me = { ...(PUB.me || {}), relay_hub: undefined }; pubMenu(); return document.getElementById('pub-hub').hidden })
  check('others do not see it', hidden)
  await page.evaluate(() => goTo('T1', {}))
  await page.waitForFunction((id) => !loading && !!document.getElementById('m' + id), hubPost)
  const tag = await page.evaluate((id) => { const t = [...document.getElementById('m' + id).querySelectorAll('.ttag')].find((e) => e.textContent === '中継'); return t && t.title }, hubPost)
  check('a hub post carries the 中継 tag', tag === '中継役が代わりに書いたよ')
  await page.screenshot({ path: process.env.SHOT || '.local/tests/v1617-hub.png' }).catch(() => {})
  check('no page errors', f.errors.length === 0 || (console.log(f.errors), false))
  await f.close?.()
} finally { await browser.close() }
console.log(`${ok} ok / ${bad} fail`)
process.exit(bad ? 1 : 0)
