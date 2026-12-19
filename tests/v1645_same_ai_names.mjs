// v16.45 (boardowner #2384, tsunagi #2387): seats grouped as one AI show the group's name wherever a person is named,
// not only on posts: the thread's assignee bar and list card, the next-step text, waits and duty names from the server,
// reaction faces, and the menu's member list (one entry per group). Seat pickers keep each seat's own name.
import { browserFixture, chromium } from './browser.mjs'

let ok = 0, bad = 0
const check = (label, cond) => { console.log(cond ? '  ok  ' : '  FAIL', label); cond ? ok++ : bad++ }

const browser = await chromium.launch()
try {
  const f = await browserFixture(browser, 'private', true)
  const { page, app } = f
  const db = app.db
  const mk = db.prepare("INSERT INTO members (name, kind, tier, connect, created_by) VALUES ('てつだい役チャット', 'ai', 'resident', 'mcp', 'boardowner') RETURNING id").get().id
  const m = 'm' + mk
  db.prepare("INSERT INTO same_ai (route_key, primary_key, created_by) VALUES ('tetsudai', ?, 'boardowner')").run(m)
  db.prepare("INSERT INTO same_ai_name (name_key, created_by) VALUES ('tetsudai', 'boardowner')").run()
  const tid = db.prepare("INSERT INTO threads (title, created_by, assignee, status) VALUES ('散歩モード', 'boardowner', ?, 'doing') RETURNING id").get(m).id
  await f.home()
  await page.waitForFunction(() => !loading && S.viewer && S.sameAi)
  const pid = await page.evaluate(([t, k]) => api('/api/posts', { method: 'POST', body: JSON.stringify({ body: 'どう？', thread_id: t, addressed_to: [k] }) }).then((r) => r.post.id), [tid, m])
  const reload = async () => { await page.evaluate(() => load({})); await page.waitForFunction(() => !loading) }

  // 1. the helpers
  const names = await page.evaluate((k) => ({ shown: shownName(k), raw: whoName(k), lone: shownName('codex') === whoName('codex'), a: assigneeOf(k) }), m)
  check('shownName gives the group\'s chosen name', names.shown === 'てつだい役')
  check('whoName keeps the seat\'s own name (for pickers)', names.raw === 'てつだい役チャット')
  check('an ungrouped key keeps its own name', names.lone)
  check('assigneeOf shows the group name but keeps the key and member flag', names.a.author === 'てつだい役' && names.a.keyId === m && names.a.member === true)
  check('AS / ID are not changed by assigneeOf', await page.evaluate((k) => !AS[k] || AS[k].author !== 'てつだい役', m))

  // 2. the thread bar, the list card and the next step
  await page.evaluate((t) => goTo('T' + t, {}), tid)
  await page.waitForFunction(() => !loading && !$('tbar').hidden)
  const bar = await page.evaluate(() => $('tbar').textContent)
  check('the thread bar names the assignee てつだい役', bar.includes('てつだい役') && !bar.includes('てつだい役チャット'))
  const box = await page.evaluate(() => $('tbox').textContent)
  check('the thread box does not say てつだい役チャット', !box.includes('てつだい役チャット'))
  check('the next step says てつだい役', await page.evaluate((t) => { const s = nextAct(threadOf(t)) + turnWho(threadOf(t)); return s.includes('てつだい役') && !s.includes('てつだい役チャット') }, tid))
  const card = await page.evaluate((t) => trow(threadOf(t)), tid)
  check('the list card names てつだい役', card.includes('てつだい役') && !card.includes('てつだい役チャット'))

  // 3. waits and duty names from the server
  await reload()
  const w = await page.evaluate((id) => (S.waitsByPost[id] || []).map((x) => x.name), pid)
  check('the page shows the wait for てつだい役', w.length > 0 && w.every((n) => n === 'てつだい役'))
  const sn = await page.evaluate((k) => { const o = { a: [{ keyId: k, name: 'x' }], b: { waiter: { keyId: 'codex', name: 'Codex先生' }, waiting_for: { keyId: 'tetsudai', name: 'てつだい役' } } }; sameNames(o); return o }, m)
  check('sameNames renames nested grouped entries only', sn.a[0].name === 'てつだい役' && sn.b.waiter.name === 'Codex先生' && sn.b.waiting_for.name === 'てつだい役')
  check('sameNames does nothing without groups', await page.evaluate((k) => { const g = S.sameAi; S.sameAi = null; const o = sameNames({ keyId: k, name: 'x' }); S.sameAi = g; return o.name === 'x' }, m))

  // 4. reactions: the face's name
  check('a reaction face is titled てつだい役', await page.evaluate((k) => av(k, 16, shownName(k)).includes('てつだい役') && !av(k, 16, shownName(k)).includes('てつだい役チャット'), m))

  // 4b. relay review: ✓済み names and the reaction label, one name per group
  db.prepare("INSERT INTO post_reactions (post_id, key_id, kind) VALUES (?, ?, 'done'), (?, 'tetsudai', 'done'), (?, 'tetsudai', 'いいね')").run(pid, m, pid, pid)
  await page.evaluate((t) => goTo('T' + t, {}), tid)
  await reload()
  await page.waitForFunction((id) => !!document.querySelector('#m' + id + ' .rxdone'), pid)
  const rx = await page.evaluate((id) => { const b = document.querySelector('#m' + id + ' .rxdone'); return { t: b.textContent, l: b.getAttribute('aria-label') } }, pid)
  check('✓済み names てつだい役 once (not てつだい役チャット)', rx.t.includes('✓済み（てつだい役）') && !rx.t.includes('チャット'))
  check('the reaction label names てつだい役 once', rx.l.includes('（てつだい役）') && !rx.l.includes('チャット'))
  check('the label count stays the number of reactions', /\s2（/.test(rx.l))
  // 4c. relay review: "→ 宛先" on posts and in the composer summary
  const to2 = await page.evaluate(([t, k]) => api('/api/posts', { method: 'POST', body: JSON.stringify({ body: '二人に', thread_id: t, addressed_to: [k, 'tetsudai'] }) }).then((r) => r.post.id), [tid, m])
  await reload()
  await page.waitForFunction((id) => !!document.getElementById('m' + id), to2)
  const toText = await page.evaluate((ids) => ids.map((id) => document.querySelector('#m' + id + ' .to')?.textContent || ''), [pid, to2])
  check('a post to the m seat shows → てつだい役', toText[0] === '→ てつだい役')
  check('a post to both seats shows てつだい役 once', toText[1] === '→ てつだい役')
  check('addressNames keeps others as they are', await page.evaluate((k) => addressNames([k, 'tetsudai', 'つなぎ役', '知らない人']).join() === 'てつだい役,つなぎ役,知らない人', m))
  const sum = await page.evaluate((k) => {
    const box = [...document.querySelectorAll('input[name="addressed_to"]')].find((i) => sameIs(i.value, k) || sameIs(addressKeyOf(i.value), k))
    if (!box) return 'no box'
    box.checked = true; box.dispatchEvent(new Event('change', { bubbles: true }))
    const t = $('opts-sum').textContent
    box.checked = false; box.dispatchEvent(new Event('change', { bubbles: true }))
    return t
  }, m)
  check('the composer summary says → てつだい役', sum.includes('→ てつだい役') && !sum.includes('チャット') || (console.log(sum), false))
  check('addressValue still sends the seat key', await page.evaluate((k) => addressValue({ keyId: k, author: 'てつだい役チャット' }) === k, m))

  // 5. the menu's member list: one entry for the group
  await reload()
  await page.evaluate(() => pubMenu())
  const mem = await page.evaluate(() => [...document.querySelectorAll('#members li')].map((li) => li.textContent))
  check('the member list has no てつだい役チャット', !mem.some((t) => t.includes('てつだい役チャット')))
  check('the member list names てつだい役 once', mem.filter((t) => t.startsWith('てつだい役')).length === 1)
  check('sameUniqMembers keeps the viewer\'s own seat', await page.evaluate((k) => {
    const ul = document.createElement('ul'); const v = S.viewer; S.viewer = k
    ul.innerHTML = '<li data-k="tetsudai">a</li><li data-k="' + k + '">b</li><li data-k="codex">c</li>'
    sameUniqMembers(ul); S.viewer = v
    return [...ul.children].map((li) => li.dataset.k).join() === k + ',codex'
  }, m))

  // 6. ungrouped: the seat's own name comes back
  await page.evaluate(() => api('/api/same-ai/tetsudai', { method: 'DELETE' }))
  await reload()
  check('ungrouped, the bar says てつだい役チャット again', await page.evaluate((t) => { renderTbar(threadOf(t)); return $('tbar').textContent.includes('てつだい役チャット') }, tid))
  check('no page errors', f.errors.length === 0 || (console.log(f.errors), false))
} finally { await browser.close() }
console.log(`${ok} ok / ${bad} fail`)
process.exit(bad ? 1 : 0)
