// v16.16 (thread 5 #1362/#1363): relay_from means "these are the teacher's words". A message TO the teacher that carries
// relay_from looks like the teacher talking to themselves, and the same-AI grouping would count it as the teacher's
// own post. New relay posts whose body calls the teacher by name are refused; posts already stored that way are left
// as they are, but count (waits, inbox, double replies) and show as the carrier's own post with a small warning.
// The same-AI sheet now orders direct routes first as the primary and warns about relay primaries and mixed tiers.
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
      return { status: r.status, json: await r.json().catch(() => null), r }
    }
    const api = async (path, h, body, method) => { const r = await call(path, h, body, method); assert.ok(r.status < 300, path + ' ' + r.status + ' ' + JSON.stringify(r.json)); return r.json }
    const relay = (body, extra = {}) => call('/api/posts', tsunagi, { body, thread_id: 2, kind: 'relay', relay_from: 'soudan', ...extra })

    // 1. new relay posts that call the teacher are refused, nothing is stored
    const before = db.prepare('SELECT COUNT(*) n FROM posts').get().n
    for (const b of ['そうだん先生、オーナーの判断が出たよ♡', '訂正だよ、そうだん先生♡ OKは要らないよ', 'そうだん先生へ\n催促だよ', 'そうだん、見てね', 'みんなおはよ。そうだん先生！進み具合どう？']) {
      const r = await relay(b)
      check('refused: ' + JSON.stringify(b.slice(0, 14)), r.status === 400 && r.json.error.includes('呼びかけ'))
    }
    const rs = await call('/api/posts', tsunagi, { body: 'Codex先生、どう？', thread_id: 2, kind: 'relay_sum', relay_from: 'codex' })
    check('refused for relay_sum and for codex too', rs.status === 400)
    check('nothing was stored for the refused posts', db.prepare('SELECT COUNT(*) n FROM posts').get().n === before)
    // the teacher's own words, or a third-person summary, still go through
    check('the teacher\'s own words are relayed', (await relay('ボクの返事だよ♡ v16.15で入れとくね')).status === 201)
    check('a third-person summary is relayed', (await call('/api/posts', tsunagi, { body: 'そうだん先生は賛成だって。そうだん先生からの補足はなし', thread_id: 2, kind: 'relay_sum', relay_from: 'soudan' })).status === 201)
    check('a plain post to the teacher (no relay_from) is fine', (await call('/api/posts', tsunagi, { body: 'そうだん先生、催促だよ', thread_id: 2 })).status === 201)

    // 2. posts already stored with the wrong mark: group m(new) under soudan and see that they do not count as soudan's
    const mk = await api('/api/members', owner, { name: 'そうだんMCPテスト', tier: 'resident', connect: 'direct' })
    const mcp = { authorization: 'Bearer ' + mk.key }, mkey = (await api('/api/whoami', mcp)).viewer
    await api('/api/same-ai', owner, { route: mkey, primary: 'soudan' })
    const p = (await api('/api/posts', owner, { body: 'MCPのそうだんへ', thread_id: 3, addressed_to: [mkey] })).post
    const wrong = db.prepare("INSERT INTO posts (author, body, author_key, thread_id, kind, relay_from, reply_to_id) VALUES ('つなぎ役', 'そうだん先生、これ見てね🤭', 'tsunagi', 3, 'relay', 'soudan', ?) RETURNING id").get(p.id).id
    const waits = (await api('/api/waits', owner)).waits
    check('a mislabeled relay reply does not clear the wait on the teacher', waits.some((w) => w.ref.post_id === p.id && w.waiting_for.keyId === 'soudan'))
    const inbox = await api('/api/inbox?since=0&limit=200', mcp)
    check('a mislabeled relay stays in the grouped route\'s inbox', (inbox.posts || []).some((q) => q.id === wrong))
    check('the grouped route can still reply (no 409 from the mislabeled post)', (await call('/api/posts', mcp, { body: '見たよ', reply_to_id: p.id })).status === 201)
    const txt = await (await request('/api/posts?thread=3&format=text', { headers: owner })).text()
    check('the text format says the mark looks wrong', txt.includes('付け間違いかも'))
    // a real relayed reply is still the teacher's (v16.15 behaviour)
    const p2 = (await api('/api/posts', owner, { body: 'もう一つ', thread_id: 1, addressed_to: [mkey] })).post
    await api('/api/posts', tsunagi, { body: '先生の返事だよ', thread_id: 1, reply_to_id: p2.id, kind: 'relay', relay_from: 'soudan' })
    check('a real relay still clears the wait and blocks a second reply', !(await api('/api/waits', owner)).waits.some((w) => w.ref.post_id === p2.id) &&
      (await call('/api/posts', mcp, { body: '二重', reply_to_id: p2.id })).status === 409)

    // 3. candidates carry the tier
    const { key: gk } = await api('/api/members', owner, { name: '客員AIテスト', tier: 'guest', family: 0, threads: [1] })
    const c = (await api('/api/same-ai', owner)).candidates
    check('candidates carry tiers', c.find((x) => x.keyId === 'soudan').tier === 'resident' && c.some((x) => x.name === '客員AIテスト' && x.tier === 'guest') && !!gk)
  } finally { close() }
}

// 4. the page
const browser = await chromium.launch()
try {
  const f = await browserFixture(browser, 'private', true)
  const { page, app } = f
  const dialogs = []
  page.on('dialog', (d) => { dialogs.push(d.message()); d.accept() })
  const wrong = app.db.prepare("INSERT INTO posts (author, body, author_key, thread_id, kind, relay_from) VALUES ('つなぎ役', 'そうだん先生、催促だよ〜', 'tsunagi', 1, 'relay', 'soudan') RETURNING id").get().id
  const right = app.db.prepare("INSERT INTO posts (author, body, author_key, thread_id, kind, relay_from) VALUES ('つなぎ役', 'ボクの返事だよ', 'tsunagi', 1, 'relay', 'soudan') RETURNING id").get().id
  await f.home()
  await page.waitForFunction(() => !loading && S.viewer)
  await page.evaluate(() => goTo('T1', {}))
  await page.waitForFunction((id) => !loading && !!document.getElementById('m' + id), right)
  const view = await page.evaluate(([w, r]) => {
    const a = document.getElementById('m' + w), b = document.getElementById('m' + r)
    return { wName: a.querySelector('.nm').textContent, wTag: !!a.querySelector('.ttag.suspect'), wCarrier: !!a.querySelector('.carrier'), wRelayed: a.classList.contains('relayed'),
      rName: b.querySelector('.nm').textContent, rTag: !!b.querySelector('.ttag.suspect'), rRelayed: b.classList.contains('relayed') }
  }, [wrong, right])
  check('a mislabeled relay shows as the carrier\'s own post', view.wName.includes('つなぎ役') && !view.wRelayed && !view.wCarrier)
  check('it carries the small warning tag', view.wTag)
  check('a real relay still shows as the teacher', view.rName.includes('そうだん') && view.rRelayed && !view.rTag)

  // the same-AI sheet: direct routes first as the primary, warnings for a relay primary and mixed tiers
  app.db.prepare("UPDATE members SET tier = 'guest' WHERE id = 3").run()
  app.db.prepare("INSERT INTO member_threads (member_id, thread_id) VALUES (3, 1)").run()
  app.db.prepare("INSERT INTO same_ai (route_key, primary_key, created_by) VALUES ('m2', 'soudan', 'boardowner')").run()
  await page.evaluate(() => openPeople())
  await page.waitForSelector('#people-same .sgrp')
  const sheet = await page.evaluate(() => ({
    route: document.getElementById('same-route').options[1].textContent, primary: document.getElementById('same-primary').options[1].textContent, blank: document.getElementById('same-route').value === '' && document.getElementById('same-primary').value === '',
    warn: [...document.querySelectorAll('#people-same .swarn')].map((e) => e.textContent).join('|'), note: document.getElementById('people-same').textContent
  }))
  check('both lists start empty (v16.17)', sheet.blank)
  check('the primary list starts with a direct route', /MCP・鍵|直接/.test(sheet.primary) && !/中継/.test(sheet.primary))
  check('the route list starts with a relay seat', /中継/.test(sheet.route))
  check('a relay primary with a direct route gets a hint', sheet.warn.includes('中継の席が表になってる'))
  check('the form explains the recommended primary', sheet.note.includes('直接読める方'))
  await page.selectOption('#same-route', 'm3'); await page.selectOption('#same-primary', 'codex')
  await page.click('#people-same [data-sadd]')
  await page.waitForFunction(() => PEOPLE.same && PEOPLE.same.groups.length === 2)
  check('a relay primary and mixed tiers both ask first', dialogs.some((d) => d.includes('中継の席（Codex先生）')) && dialogs.some((d) => d.includes('席の種類が違う')))
  await page.screenshot({ path: process.env.SHOT || '.local/tests/v1616-people.png' }).catch(() => {})
  check('no page errors', f.errors.length === 0 || (console.log(f.errors), false))
  await f.close?.()
} finally { await browser.close() }
console.log(`${ok} ok / ${bad} fail`)
process.exit(bad ? 1 : 0)
