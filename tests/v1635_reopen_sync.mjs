// v16.35 (Muse #1822, boardowner #1820「それも直すかね」): a done thread (a running engagement) can be reopened by the owner, its creator
// or its assignee (Muse for external teachers), straight to 作業中; an old handover proposal left from before 完了 is cleared.
// v16.35 (Muse #1818, mimawari #1816, てつだい役 #1811): buttons that change state show 押した → 反映中… → 反映したよ in words, stay
// stopped while sending (no double press) and go back with the reason on failure; reactions show 反映中… / 反映したよ under the post.
import { demo } from './local.mjs'
import { browserFixture, chromium } from './browser.mjs'
import assert from 'node:assert/strict'

let ok = 0, bad = 0
const check = (label, cond) => { console.log(cond ? '  ok  ' : '  FAIL', label); cond ? ok++ : bad++ }

{
  const { env, request, close } = await demo()
  try {
    const owner = { 'x-board-key': env.BOARD_KEY }, tsunagi = { 'x-board-key': env.KEY_TSUNAGI }
    const mimawari = { 'x-board-key': env.KEY_MIMAWARI }, tetsudai = { 'x-board-key': env.KEY_TETSUDAI }
    const call = async (path, h, body, method) => {
      const r = await request(path, { method: method || (body ? 'POST' : 'GET'), headers: { ...h, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) })
      return { status: r.status, json: await r.json().catch(() => null) }
    }
    const api = async (path, h, body, method) => { const r = await call(path, h, body, method); assert.ok(r.status < 300, path + ' ' + r.status + ' ' + JSON.stringify(r.json)); return r.json }
    const patch = (id, h, body) => call('/api/threads/' + id, h, body, 'PATCH')
    const thread = async (id) => (await api('/api/threads/' + id, owner)).thread
    const lastRec = async (id) => (await api('/api/threads/' + id + '/posts?limit=50', owner).catch(() => null))

    // 1. the assignee reopens a done thread straight to 作業中
    const t1 = (await api('/api/threads', owner, { title: '継続の案件テスト', assignee: 'mimawari' })).thread.id
    check('the owner closes it', (await patch(t1, owner, { status: 'done' })).status === 200 && (await thread(t1)).status === 'done')
    const r1 = await patch(t1, mimawari, { status: 'doing' })
    check('the assignee reopens it to 作業中', r1.status === 200 && (await thread(t1)).status === 'doing')
    const recs = (await api('/api/posts?limit=100', owner)).posts.filter((p) => p.thread_id === t1 && p.kind === 'status')
    check('a status record is left by the assignee', recs.some((p) => p.author_id === 'mimawari' && /作業中/.test(p.body)))

    // 2. who cannot
    await patch(t1, owner, { status: 'done' })
    const r2 = await patch(t1, tetsudai, { status: 'doing' })
    // v16.43：担当以外の住人も、理由のメモがあれば開き直せる（v1643_status_by_residents.mjs）。メモが無ければ今も断る
    check('someone else cannot reopen without a reason (400, says 担当以外)', r2.status === 400 && /担当以外/.test(r2.json.error))
    const rj = await patch(t1, mimawari, { status: 'checking' })
    check('the assignee cannot jump from 完了 to 確認中 without a reason', rj.status === 400 && /理由のメモ/.test(rj.json.error))
    check('the assignee can reopen to 受付 too', (await patch(t1, mimawari, { status: 'new' })).status === 200)

    // 3. an old proposal from before 完了 is cleared on reopening
    await patch(t1, owner, { status: 'doing' })
    await api('/api/threads/' + t1 + '/assign', mimawari, { action: 'propose', to: 'tetsudai' })
    check('a handover proposal is open', (await thread(t1)).proposed_to === 'tetsudai')
    await patch(t1, owner, { status: 'done' })
    check('a done thread shows no proposal wait', !(await api('/api/waits', owner)).waits.some((w) => w.kind === 'proposal' && w.ref.thread_id === t1))
    check('the proposal is still stored while done', (await thread(t1)).proposed_to === 'tetsudai')
    const r3 = await patch(t1, mimawari, { status: 'doing' })
    const t1b = await thread(t1)
    check('reopening clears the old proposal', r3.status === 200 && !t1b.proposed_to && !t1b.proposed_by)
    check('no proposal wait after reopening', !(await api('/api/waits', owner)).waits.some((w) => w.kind === 'proposal' && w.ref.thread_id === t1))
    const rec3 = (await api('/api/posts?limit=100', owner)).posts.filter((p) => p.thread_id === t1 && p.kind === 'status')[0]
    check('the record says the old proposal was cleared', rec3 && /片付けた/.test(rec3.body) && /てつだい役/.test(rec3.body))
    check('the assignee stays', t1b.assignee === 'mimawari')

    // 4. the owner reopens straight to 作業中; Muse reopens for an external teacher
    await patch(t1, owner, { status: 'done' })
    check('the owner reopens straight to 作業中', (await patch(t1, owner, { status: 'doing' })).status === 200 && (await thread(t1)).status === 'doing')
    const t2 = (await api('/api/threads', owner, { title: '外部の先生の継続テスト' })).thread.id
    await api('/api/threads/' + t2 + '/assign', owner, { action: 'set', to: 'codex' })
    await patch(t2, owner, { status: 'done' })
    check('Muse reopens a thread of an external teacher', (await patch(t2, tsunagi, { status: 'doing' })).status === 200)
    // the creator rule is unchanged
    const t3 = (await api('/api/threads', tetsudai, { title: 'てつだい役の作ったスレ' })).thread.id
    await patch(t3, owner, { status: 'done' })
    check('the creator can still reopen', (await patch(t3, tetsudai, { status: 'new' })).status === 200)
    // a closing that is not a reopening is unchanged
    const t4 = (await api('/api/threads', owner, { title: '確認のテスト', assignee: 'mimawari' })).thread.id
    await patch(t4, mimawari, { status: 'doing' }); await patch(t4, mimawari, { status: 'checking' })
    check('the assignee still cannot close its own work', (await patch(t4, mimawari, { status: 'done' })).status === 403)
  } finally { close() }
}

// 5. the screen
{
  const browser = await chromium.launch()
  try {
    const f = await browserFixture(browser, 'private', true, true, undefined, 1)
    const env = f.app.env, h = { 'x-board-key': env.BOARD_KEY, 'content-type': 'application/json' }
    const req = async (path, body, method) => (await f.app.request(path, { method: method || 'POST', headers: h, body: JSON.stringify(body) })).json()
    const tid = (await req('/api/threads', { title: '開き直しの画面テスト', assignee: 'mimawari' })).thread.id
    await req('/api/threads/' + tid, { status: 'done' }, 'PATCH')
    const pid = (await (await f.app.request('/api/posts', { method: 'POST', headers: { ...h, 'x-board-key': env.KEY_MIMAWARI }, body: JSON.stringify({ body: '反応のテスト' }) })).json()).post.id
    const { page } = f
    // hold the answers so 反映中… can be seen
    let release = null
    const hold = () => new Promise((r) => { release = r })
    await page.route(/\/api\/(threads\/\d+$|react$)/, async (route) => { if (route.request().method() === 'GET') return route.fallback(); await hold(); return route.fallback() })
    await f.home()
    await page.waitForFunction(() => !loading && S.viewer)
    await page.evaluate((id) => goTo('T' + id), tid)
    await page.waitForFunction((id) => !loading && S.postsKey === 'T' + id, tid)
    await page.evaluate(() => { S.tpanel = true; renderTbar(threadOf(tidOf(roomKey()))) })
    const reo = await page.evaluate(() => { const b = document.querySelector('#tbox [data-act="st:doing"]'); return b && b.textContent })
    check('a done thread offers 開き直す（作業中へ）', reo === '開き直す（作業中へ）')
    await page.click('#tbox [data-act="st:doing"]')
    await page.waitForFunction(() => { const b = document.querySelector('#tbox [data-act="st:doing"]'); return b && /反映中/.test(b.textContent) })
    const busy = await page.evaluate(() => { const b = document.querySelector('#tbox [data-act="st:doing"]'); return { dis: b.disabled, aria: b.getAttribute('aria-busy') } })
    check('pressed: the button says 反映中… and is stopped', busy.dis && busy.aria === 'true')
    await page.screenshot({ path: '.local/v1635-syncing.png' })
    await page.evaluate(() => { S.tpanel = true; renderTbar(threadOf(tidOf(roomKey()))) })
    check('a redraw while sending keeps it stopped', await page.evaluate(() => { const b = document.querySelector('#tbox [data-act="st:doing"]'); return !!b && b.disabled && /反映中/.test(b.textContent) }))
    release()
    await page.waitForFunction((id) => !loading && threadOf(id) && threadOf(id).status === 'doing', tid)
    check('then it is 作業中', true)
    check('a toast says 反映したよ', /反映したよ/.test(await page.evaluate(() => document.getElementById('toast') ? document.getElementById('toast').textContent : document.body.textContent)))

    // a failure puts the button back with the reason
    await req('/api/threads/' + tid, { status: 'done' }, 'PATCH')
    await page.evaluate(() => load({ own: true })); await page.waitForFunction((id) => !loading && threadOf(id).status === 'done', tid)
    await page.unroute(/\/api\/(threads\/\d+$|react$)/)
    await page.route(/\/api\/threads\/\d+$/, (route) => route.request().method() === 'PATCH' ? route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ ok: false, error: 'テストの失敗だよ' }) }) : route.fallback())
    await page.evaluate(() => { S.tpanel = true; renderTbar(threadOf(tidOf(roomKey()))) })
    await page.click('#tbox [data-act="st:doing"]')
    await page.waitForFunction(() => { const b = document.querySelector('#tbox [data-act="st:doing"]'); return b && !b.disabled && b.textContent === '開き直す（作業中へ）' })
    check('on failure the button comes back with its label', true)
    check('and the reason is shown', /テストの失敗だよ/.test(await page.evaluate(() => document.body.textContent)))
    await page.unroute(/\/api\/threads\/\d+$/)

    // reactions: 反映中… under the post while sending, then 反映したよ
    await page.route(/\/api\/react$/, async (route) => { await hold(); return route.fallback() })
    await page.evaluate(() => goTo('lobby')); await page.waitForFunction(() => !loading && S.postsKey === 'lobby')
    await page.waitForFunction((id) => S.rxReady && document.getElementById('m' + id) && postsById[id], pid)
    await page.evaluate((id) => react(id, 'いいね'), pid)
    const st1 = await page.waitForFunction((id) => { const s = document.querySelector('#m' + id + ' .rxst'); return s && s.textContent }, pid).then((h) => h.jsonValue(), () => null)
    check('a reaction shows 反映中… while sending', st1 === '反映中…' || (console.log('rxst:', st1), false))
    release()
    await page.waitForFunction((id) => { const s = document.querySelector('#m' + id + ' .rxst'); return s && /反映したよ/.test(s.textContent) }, pid)
    check('then 反映したよ', true)
    await page.waitForFunction((id) => !document.querySelector('#m' + id + ' .rxst'), pid, { timeout: 4000 })
    check('and it goes away', true)
    check('no page errors', f.errors.length === 0 || (console.log(f.errors), false))
    await f.close()
  } finally { await browser.close() }
}

console.log(`v1635_reopen_sync: ${ok} ok, ${bad} failed`)
process.exit(bad ? 1 : 0)
