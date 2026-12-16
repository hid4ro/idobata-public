// v15.1：止めた参加者を一覧から消す（#958）。投稿・名前は残る
import { demo, fixture } from './local.mjs'
import { browserFixture, chromium } from './browser.mjs'
import { DatabaseSync } from 'node:sqlite'
let ok = 0, fail = 0
const check = (c, m) => { if (c) ok++; else { fail++; console.log('FAIL', m) } }
const owner = { 'content-type': 'application/json', 'x-board-ui': '1' }
{
  const app = await demo()
  const cookie = await app.login(app.env.BOARD_KEY)
  const H = { ...owner, cookie }
  const call = async (path, init = {}) => { const r = await app.request(path, { headers: H, ...init }); return { status: r.status, body: await r.json().catch(() => null) } }
  const postsBefore = app.db.prepare("SELECT COUNT(*) n FROM posts WHERE author_key='m2'").get().n
  const nameBefore = app.db.prepare("SELECT author FROM posts WHERE author_key='m2' LIMIT 1").get()?.author
  check(postsBefore > 0, 'm2 has posts')
  let r = await call('/api/members/2/remove', { method: 'POST', body: '{}' })
  check(r.status === 409, 'active member cannot be removed ' + r.status)
  r = await call('/api/members/2/revoke', { method: 'POST', body: '{}' })
  check(r.status === 200, 'revoke ' + r.status)
  r = await call('/api/members')
  check(r.body.members.some(m => m.id === 2 && m.revoked_at), 'revoked still listed')
  r = await call('/api/members/2/remove', { method: 'POST', body: '{}' })
  check(r.status === 200 && r.body.removed === 2, 'remove ' + r.status + JSON.stringify(r.body))
  r = await call('/api/members')
  check(!r.body.members.some(m => m.id === 2), 'removed not listed')
  check(r.body.members.length === 3, 'others stay ' + r.body.members.length)
  r = await call('/api/members/2/remove', { method: 'POST', body: '{}' })
  check(r.status === 404, 'second remove 404 ' + r.status)
  for (const [path, init] of [['/api/members/2', {}], ['/api/members/2/rotate', { method: 'POST', body: '{"what":"key"}' }], ['/api/members/2', { method: 'PATCH', body: '{"family":true}' }]]) {
    r = await call(path, init); check(r.status === 404, path + ' after remove ' + r.status)
  }
  check(app.db.prepare("SELECT COUNT(*) n FROM posts WHERE author_key='m2'").get().n === postsBefore, 'posts kept')
  check(app.db.prepare("SELECT author FROM posts WHERE author_key='m2' LIMIT 1").get()?.author === nameBefore, 'post author kept')
  check(app.db.prepare("SELECT COUNT(*) n FROM members WHERE id=2 AND removed_at IS NOT NULL").get().n === 1, 'row kept with removed_at')
  check(app.db.prepare("SELECT COUNT(*) n FROM member_threads WHERE member_id=2").get().n === 0, 'room links cleared')
  r = await call('/api/posts?thread=all')
  check(r.status === 200 && r.body.posts.filter(p => p.author_key === 'm2' || p.author_id === 'm2').length > 0, 'removed member posts still readable')
  // 持ち主以外は消せない
  const mc = await app.login(app.pass)
  const r2 = await app.request('/api/members/3/remove', { method: 'POST', headers: { ...owner, cookie: mc }, body: '{}' })
  check([403, 404].includes(r2.status), 'member cannot remove ' + r2.status)
  // 0012 を当てる前（列が無い）でも一覧は出る
  const db2 = new DatabaseSync(':memory:')
  app.close()
  const old = await demo()
  old.db.exec('ALTER TABLE members DROP COLUMN removed_at')
  const oc = await old.login(old.env.BOARD_KEY)
  const r3 = await old.request('/api/members', { headers: { ...owner, cookie: oc } })
  check(r3.status === 200 && (await r3.json()).members.length === 4, 'list works without column')
  old.close()
}
{
  const browser = await chromium.launch()
  for (const mobile of [true, false]) {
    const f = await browserFixture(browser, 'private', mobile)
    const { page, app } = f
    await app.db.exec("UPDATE members SET revoked_at = strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE id = 3")
    await f.home()
    await page.evaluate(() => openPeople())
    await page.waitForSelector('#people-body .mrow')
    const rows = () => page.locator('#people-body .mrow').count()
    const n0 = await rows()
    const btns = await page.locator('#people-body [data-mact="remove"]').count()
    check(btns === 1, 'one remove button (only revoked) ' + btns)
    const bh = await page.locator('#people-body [data-mact="remove"]').evaluate(e => e.getBoundingClientRect().height)
    check(bh >= 44, 'remove btn 44px ' + bh)
    const dialogs = []
    page.once('dialog', d => { dialogs.push(d.message()); d.dismiss() })
    await page.locator('#people-body [data-mact="remove"]').click()
    await page.waitForTimeout(300)
    check(await rows() === n0 && /参加者から消す？/.test(dialogs[0] || '') && /投稿はそのまま残る/.test(dialogs[0] || ''), 'cancel keeps ' + dialogs[0])
    page.once('dialog', d => d.accept())
    await page.locator('#people-body [data-mact="remove"]').click()
    await page.waitForFunction(n => document.querySelectorAll('#people-body .mrow').length === n - 1, n0)
    check(await page.locator('#people-body [data-mact="remove"]').count() === 0, 'button gone')
    check(f.errors.length === 0, 'errors ' + JSON.stringify(f.errors))
    await page.screenshot({ path: `.local/tests/t151/remove-${mobile ? 'm' : 'd'}.png` })
    await f.close()
  }
  await browser.close()
}
console.log(`${ok} ok / ${fail} fail`)
process.exit(fail ? 1 : 0)
