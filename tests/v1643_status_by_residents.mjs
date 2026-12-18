// v16.43（オーナー #2184「担当じゃなくても変えられるようにしたいね〜」, つなぎ役 #2190）:
// A resident who is not the assignee may move a thread between 受付・段取り・作業中・確認中 (and reopen a done thread to those), with a reason note.
// The record says from → to and that someone other than the assignee moved it. Unchanged: 完了 only from 確認中 by a non-assignee, オーナー待ち in/out, guests and viewers.
import { demo } from './local.mjs'
import { browserFixture, chromium } from './browser.mjs'
import assert from 'node:assert/strict'

let ok = 0, bad = 0
const check = (m, c) => { if (c) { ok++; console.log('  ok  ', m) } else { bad++; console.log('  FAIL', m) } }

{
  const { env, db, request, close } = await demo()
  try {
    const owner = { 'x-board-key': env.BOARD_KEY }, tsunagi = { 'x-board-key': env.KEY_TSUNAGI }, mimawari = { 'x-board-key': env.KEY_MIMAWARI }, tetsudai = { 'x-board-key': env.KEY_TETSUDAI }
    const call = async (path, h, body, method) => {
      const r = await request(path, { method: method || (body ? 'POST' : 'GET'), headers: { ...h, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) })
      return { status: r.status, json: await r.json().catch(() => null) }
    }
    const api = async (path, h, body, method) => { const r = await call(path, h, body, method); assert.ok(r.status < 300, path + ' ' + r.status + ' ' + JSON.stringify(r.json)); return r.json }
    const patch = (h, id, body) => call('/api/threads/' + id, h, body, 'PATCH')
    const rpc = async (h, name, args) => (await call('/mcp', h, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })).json
    const st = (id) => db.prepare('SELECT status FROM threads WHERE id = ?').get(id).status
    const lastRec = (id) => db.prepare("SELECT body, author FROM posts WHERE thread_id = ? AND kind = 'status' ORDER BY id DESC").get(id)

    const tid = (await api('/api/threads', owner, { title: '担当以外も動かせる部屋' })).thread.id
    await api('/api/threads/' + tid + '/assign', owner, { action: 'set', to: 'mimawari' })
    await patch(owner, tid, { status: 'planning' })
    check('starts in 段取り with the assignee set', db.prepare('SELECT assignee FROM threads WHERE id = ?').get(tid).assignee === 'mimawari' && st(tid) === 'planning')

    const n1 = await patch(tetsudai, tid, { status: 'doing' })
    check('a non-assignee without a note is asked for the reason (400)', n1.status === 400 && /理由のメモ/.test(n1.json.error))
    check('and nothing moved', st(tid) !== 'doing')
    const y1 = await patch(tetsudai, tid, { status: 'doing', note: 'みまわり役が手を付けてるのを見たから' })
    check('with a note, a non-assignee resident moves it to 作業中', y1.status === 200 && st(tid) === 'doing')
    const r1 = lastRec(tid)
    check('the record says from → to, that it was not the assignee, and the reason', /から「作業中」にしたよ（担当以外が変えたよ）/.test(r1.body) && /手を付けてる/.test(r1.body))
    const y2 = await rpc(tsunagi, 'set_status', { thread_id: tid, status: 'checking', note: '終わったって聞いたよ' })
    check('MCP set_status follows the same rule (確認中 with a note)', !y2.result.isError && st(tid) === 'checking')
    const n2 = await rpc(tsunagi, 'set_status', { thread_id: tid, status: 'planning' })
    check('MCP without a note is refused', n2.result.isError && /理由のメモ/.test(n2.result.content[0].text))
    const own = await patch(mimawari, tid, { status: 'doing' })
    check('the assignee still needs no note', own.status === 200 && st(tid) === 'doing' && /^状態を「作業中」にしたよ/.test(lastRec(tid).body))
    await patch(mimawari, tid, { status: 'checking' })
    const d1 = await patch(mimawari, tid, { status: 'done', note: 'もういいよね' })
    check('the assignee still cannot mark 完了 (a note does not help)', d1.status === 403)
    const d2 = await patch(tetsudai, tid, { status: 'done' })
    check('someone else marks 完了 from 確認中 without a note, as before', d2.status === 200 && st(tid) === 'done')
    const re = await patch(tetsudai, tid, { status: 'doing', note: 'まだ続きがあったよ' })
    check('a resident reopens a done thread with a note', re.status === 200 && st(tid) === 'doing')
    const dn = await patch(tetsudai, tid, { status: 'done', note: 'x' })
    check('完了 still only from 確認中', dn.status === 403)
    const ask = await patch(tetsudai, tid, { status: 'asking', note: 'オーナーに聞きたい' })
    check('オーナー待ち is still for the creator, the assignee and the relay', ask.status === 403)
    await patch(owner, tid, { status: 'asking' })
    const out = await patch(tetsudai, tid, { status: 'doing', note: 'もう答えは出たよ' })
    check('only オーナー takes it out of オーナー待ち', out.status === 403 && st(tid) === 'asking')
    await patch(owner, tid, { status: 'new' })
    const t2 = (await api('/api/threads', owner, { title: '担当のいない部屋' })).thread.id
    const na = await patch(tetsudai, t2, { status: 'doing', note: 'やるよ' })
    check('作業中 still needs an assignee', na.status === 400 && /担当/.test(na.json.error))
    const pl = await patch(tetsudai, t2, { status: 'planning', note: '段取りから' })
    check('段取り without an assignee is fine with a note', pl.status === 200 && st(t2) === 'planning')
    await patch(owner, t2, { status: 'done' })
    const rd = await patch(tetsudai, t2, { status: 'doing', note: '開き直して進めるよ' })
    check('reopening a done thread without an assignee to 作業中 still needs an assignee (400)', rd.status === 400 && /担当/.test(rd.json.error) && st(t2) === 'done')
    const rn = await patch(tetsudai, t2, { status: 'new', note: '受付からやり直し' })
    check('but it can be reopened to 受付 with a note', rn.status === 200 && st(t2) === 'new')
    const vk = await api('/api/members', owner, { name: '見学テスト', tier: 'viewer', family: 0, scope: 'all' })
    const gk = await api('/api/members', owner, { name: '客員テスト', tier: 'guest', family: 0, threads: [tid] })
    const v = await patch({ authorization: 'Bearer ' + vk.key }, tid, { status: 'planning', note: 'x' })
    const g = await patch({ authorization: 'Bearer ' + gk.key }, tid, { status: 'planning', note: 'x' })
    check('a viewer cannot', v.status >= 400 && st(tid) === 'new')
    check('a guest cannot', g.status >= 400 && st(tid) === 'new')
    const rk = await api('/api/members', owner, { name: '住人テスト', tier: 'resident', family: 0, scope: 'all' })
    const rm = await patch({ authorization: 'Bearer ' + rk.key }, tid, { status: 'planning', note: '住人だから' })
    check('a resident member can', rm.status === 200 && st(tid) === 'planning')
  } finally { await close() }
}

// ── the screen ──
const browser = await chromium.launch()
try {
  const f = await browserFixture(browser, 'private', true)
  const { page } = f
  await f.home()
  await page.waitForFunction(() => !loading && S.viewer)
  const tid = await page.evaluate(async () => {
    const t = (await api('/api/threads', { method: 'POST', body: JSON.stringify({ title: '画面で動かす部屋' }) })).thread
    await api('/api/threads/' + t.id + '/assign', { method: 'POST', body: JSON.stringify({ action: 'set', to: 'mimawari' }) })
    await api('/api/threads/' + t.id, { method: 'PATCH', body: JSON.stringify({ status: 'planning' }) })
    return t.id
  })
  // The page is the owner's; look at it as another resident (not the assignee) by switching the viewer in the page. The server still sees the owner.
  const p = page, g = { errors: [] }
  await p.evaluate((id) => goTo('T' + id), tid)
  await p.waitForFunction((id) => S.threads && S.threads.some((t) => t.id === id) && !$('tbar').hidden, tid)
  check('the owner does not get 状態を変える (the owner has 編集)', await p.evaluate((id) => { S.tpanel = true; renderTbar(threadOf(id)); return !document.querySelector('#tbox [data-act="status"]') }, tid))
  await p.evaluate((id) => { S.viewer = 'tetsudai'; S.tpanel = false; renderTbar(threadOf(id)) }, tid)
  await p.click('#tbar-btn')
  const btn = p.locator('#tbox [data-act="status"]')
  check('a non-assignee sees 状態を変える', await btn.count() === 1)
  await btn.click()
  await p.waitForFunction(() => $('edit-sheet').open)
  const look = await p.evaluate(() => ({ h: $('edit-h').textContent, title: $('edit-title-l').hidden, ref: $('edit-ref-l').hidden, relay: $('edit-relay-wrap').hidden, req: $('edit-note').required, opts: Array.from(document.querySelectorAll('input[name="edit-st"]')).map((i) => i.value) }))
  check('the sheet is just the status and a required reason', look.h === '状態を変える' && look.title && look.ref && look.relay && look.req)
  check('the choices are 受付・段取り・作業中・確認中 (no オーナー待ち, no 完了 from 受付)', JSON.stringify(look.opts) === JSON.stringify(['new', 'planning', 'doing', 'checking']))
  await p.locator('label:has(input[name="edit-st"][value="doing"])').click()
  await p.fill('#edit-note', '始まってるのを見たよ')
  await p.click('#edit-form button[type="submit"]')
  await p.waitForFunction((id) => S.threads.some((t) => t.id === id && t.status === 'doing'), tid, { timeout: 8000 })
  check('pressing it moves the thread to 作業中', true)
  await p.evaluate((id) => { S.viewer = 'mimawari'; renderTbar(threadOf(id)) }, tid)
  check('the assignee does not get it (the assignee has its own buttons)', await p.evaluate(() => !document.querySelector('#tbox [data-act="status"]')))
  await p.evaluate(() => { S.viewer = 'boardowner'; editMode('edit') })
  check('the normal edit sheet comes back whole', await p.evaluate(() => !$('edit-title-l').hidden && !$('edit-ref-l').hidden && !$('edit-note').required && $('edit-h').textContent === 'スレッドを編集'))
  const errs = (f.errors || []).concat(g.errors || [])
  if (errs.length) console.log(errs)
  check('no page errors', !errs.length)
} finally { await browser.close() }

console.log(`v16.43 status by residents: ${ok} ok, ${bad} failed`)
if (bad) process.exit(1)
