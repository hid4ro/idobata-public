// v16.20: in the composer, a same-AI group shows as one addressee (the primary, with the group's display name).
// The list is rebuilt when the groups arrive or change, and boxes already ticked stay ticked.
import { browserFixture, chromium } from './browser.mjs'

let ok = 0, bad = 0
const check = (label, cond) => { console.log(cond ? '  ok  ' : '  FAIL', label); cond ? ok++ : bad++ }

const browser = await chromium.launch()
try {
  const f = await browserFixture(browser, 'private', true)
  const { page } = f
  await f.home()
  await page.waitForFunction(() => !loading && S.viewer)
  const call = (path, init) => page.evaluate(([p, i]) => api(p, i).then((r) => ({ ok: true, r }), (e) => ({ ok: false, msg: e.message })), [path, init])
  const reload = async () => { await page.evaluate(() => load({})); await page.waitForFunction(() => !loading) }
  const to = () => page.evaluate(() => [...document.querySelectorAll('#to-group label')].map((l) => ({ v: l.querySelector('input').value, on: l.querySelector('input').checked, t: l.textContent })))

  const before = await to()
  check('no groups: tsunagi and tetsudai are both addressees', before.some((x) => x.v === 'つなぎ役') && before.some((x) => x.v === 'てつだい役'))
  await page.evaluate(() => { document.querySelector('#to-group input[value="つなぎ役"]').checked = true })
  await call('/api/same-ai', { method: 'POST', body: JSON.stringify({ route: 'tetsudai', primary: 'tsunagi' }) })
  await reload()
  let list = await to()
  check('grouped: only one addressee for the pair', list.filter((x) => x.v === 'つなぎ役' || x.v === 'てつだい役').length === 1)
  check('it is the primary (tsunagi)', list.some((x) => x.v === 'つなぎ役'))
  check('the tick on tsunagi survived the rebuild', list.find((x) => x.v === 'つなぎ役').on === true)
  check('the other addressees are still there', list.length === before.length - 1)
  await call('/api/same-ai/name', { method: 'PUT', body: JSON.stringify({ primary: 'tsunagi', name: 'tetsudai' }) })
  await reload()
  list = await to()
  const k = list.find((x) => x.v === 'つなぎ役')
  check('with tetsudai\'s name chosen, the addressee reads てつだい役 but still goes to tsunagi', k && k.t.includes('てつだい役') && !k.t.includes('つなぎ役'))
  await call('/api/same-ai/tetsudai', { method: 'DELETE' })
  await reload()
  // v16.21 (relay review): a tick on a route that the grouping hides moves to the shown pill
  await page.evaluate(() => { document.querySelectorAll('#to-group input').forEach((x) => { x.checked = false }); document.querySelector('#to-group input[value="てつだい役"]').checked = true })
  await call('/api/same-ai', { method: 'POST', body: JSON.stringify({ route: 'tetsudai', primary: 'tsunagi' }) })
  await reload()
  list = await to()
  check('a tick on a route that gets hidden moves to the shown one', list.find((x) => x.v === 'つなぎ役').on === true && !list.some((x) => x.v === 'てつだい役'))
  await call('/api/same-ai/tetsudai', { method: 'DELETE' })
  await reload()
  await page.evaluate(() => { document.querySelectorAll('#to-group input').forEach((x) => { x.checked = false }) })
  // the MCP member Claude (m2) grouped under mimawari: one addressee, the seat
  await call('/api/same-ai', { method: 'POST', body: JSON.stringify({ route: 'm2', primary: 'mimawari' }) })
  await reload()
  list = await to()
  check('a member key grouped under a seat folds into the seat', !list.some((x) => x.v === 'm2') && list.some((x) => x.v === 'みまわり役'))
  await call('/api/same-ai/m2', { method: 'DELETE' })
  // primary not an addressee (the relayed teacher soudan): the member route stays, under the group's name
  await call('/api/same-ai', { method: 'POST', body: JSON.stringify({ route: 'm2', primary: 'soudan' }) })
  await reload()
  const m2 = (await to()).find((x) => x.v === 'm2')
  check('when the primary is not an addressee, the route stays with the group\'s name', m2 && m2.t.includes('そうだん先生'))
  await call('/api/same-ai/m2', { method: 'DELETE' })
  await reload()
  check('ungrouped: both addressees are back', (await to()).length === before.length)
  check('no page errors', f.errors.length === 0 || (console.log(f.errors), false))
} finally { await browser.close() }
console.log(`${ok} ok / ${bad} fail`)
process.exit(bad ? 1 : 0)
