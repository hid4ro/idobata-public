// v16.19 (boardowner): the owner chooses which seat's name a same-AI group shows (display only; the primary still
// receives assignments and waits), and once grouped only the seat that is shown sits on the veranda and in the headers.
import { browserFixture, chromium } from './browser.mjs'

let ok = 0, bad = 0
const check = (label, cond) => { console.log(cond ? '  ok  ' : '  FAIL', label); cond ? ok++ : bad++ }

const browser = await chromium.launch()
try {
  const f = await browserFixture(browser, 'private', true)
  const { page, app } = f
  const db = app.db
  const mk = db.prepare("INSERT INTO members (name, kind, tier, connect, created_by) VALUES ('そうだん先生MCP', 'ai', 'resident', 'mcp', 'boardowner') RETURNING id").get().id
  const m = 'm' + mk
  db.prepare("INSERT INTO same_ai (route_key, primary_key, created_by) VALUES ('soudan', ?, 'boardowner')").run(m)
  const pid = db.prepare("INSERT INTO posts (author, body, author_key, thread_id, via) VALUES ('そうだん先生MCP', 'MCPから書いたよ', ?, 1, 'mcp') RETURNING id").get(m).id
  await f.home()
  await page.waitForFunction(() => !loading && S.viewer && S.sameAi)
  const call = (path, init) => page.evaluate(([p, i]) => api(p, i).then((r) => ({ ok: true, r }), (e) => ({ ok: false, msg: e.message })), [path, init])
  const put = (primary, name) => call('/api/same-ai/name', { method: 'PUT', body: JSON.stringify({ primary, name }) })
  const reload = async () => { await page.evaluate(() => load({})); await page.waitForFunction(() => !loading) }
  const shownName = () => page.evaluate((id) => { const e = document.querySelector('#m' + id + ' .nm'); return e && e.textContent }, pid)

  // 1. the name
  const g0 = await call('/api/same-ai')
  check('a group starts with no name_key (same reply as v16.18)', g0.ok && !('name_key' in g0.r.groups[0]))
  check('threads carry no display while on auto', !('display' in (await call('/api/threads')).r.same_ai.soudan))
  await page.evaluate(() => goTo('T1', {}))
  await page.waitForFunction((id) => !loading && !!document.getElementById('m' + id), pid)
  check('auto shows the primary\'s name', (await shownName()).includes('そうだん先生MCP'))
  const chose = await put(m, 'soudan')
  check('the owner chooses soudan\'s name', chose.ok && chose.r.groups[0].name_key === 'soudan')
  const th = (await call('/api/threads')).r.same_ai.soudan
  check('threads carry the chosen name', th.display === 'そうだん先生' && th.name_key === 'soudan' && th.primary === m)
  await reload()
  const nm = await shownName()
  check('the MCP post now shows そうだん先生', nm.includes('そうだん先生') && !nm.includes('MCP'))
  check('the route tag still says MCP', await page.evaluate((id) => document.querySelector('#m' + id + ' .ttag.route')?.textContent === 'MCP', pid))
  check('the primary is still the MCP seat (assignments go there)', (await call('/api/same-ai')).r.groups[0].primary === m)
  check('a name outside the group is refused', !(await put(m, 'codex')).ok)
  check('a group that does not exist is refused', !(await put('soudan', 'soudan')).ok)
  check('only the owner can choose', (await app.request('/api/same-ai/name', { method: 'PUT', headers: { 'x-board-key': app.env.KEY_TSUNAGI, 'content-type': 'application/json' }, body: JSON.stringify({ primary: m, name: 'soudan' }) })).status === 403)
  // the sheet
  await page.evaluate(() => openPeople())
  await page.waitForSelector('[data-sname]')
  const pick = await page.evaluate(() => { const s = document.querySelector('[data-sname]'); return { v: s.value, opts: [...s.options].map((o) => o.value), first: s.options[0].textContent } })
  check('the sheet shows the name picker with soudan selected', pick.v === 'soudan' && pick.opts.join() === ',' + ['m' + mk, 'soudan'].join() && pick.first.includes('そうだん先生MCP'))
  await page.selectOption('[data-sname]', '')
  await page.waitForFunction(() => { const s = document.querySelector('[data-sname]'); return s && !s.disabled && s.getAttribute('data-was') === '' })
  check('choosing auto from the sheet clears the name', db.prepare('SELECT count(*) n FROM same_ai_name').get().n === 0)
  await page.evaluate(() => $('people-sheet').close())

  // 2. the veranda and the headers: once grouped, only the seat that is shown
  await call('/api/same-ai/soudan', { method: 'DELETE' })
  const twoArt = await call('/api/same-ai', { method: 'POST', body: JSON.stringify({ route: 'codex', primary: 'soudan' }) })
  check('soudan and codex grouped (soudan primary)', twoArt.ok)
  await reload()
  const heroSeats = () => page.evaluate(() => { heroDrawn = ''; renderHero(); return [...document.querySelectorAll('#hero-figs .seat')].map((e) => e.dataset.seat) })
  const pairs = () => page.evaluate(() => { const seen = new Set(); for (let i = 0; i < 40; i++) { sessionStorage.removeItem('idobataPair'); drawPair().forEach((a) => seen.add(a)) } return [...seen] })
  let seats = await heroSeats()
  check('auto: the veranda seats soudan and not codex', seats.includes('soudan') && !seats.includes('codex'))
  check('the header pairs never draw codex', !(await pairs()).includes('codex'))
  await call('/api/same-ai/look', { method: 'PUT', body: JSON.stringify({ primary: 'soudan', look: 'codex' }) })
  await reload()
  seats = await heroSeats()
  check('with codex\'s look the veranda seats codex instead', seats.includes('codex') && !seats.includes('soudan'))
  check('and the header pairs never draw soudan', !(await pairs()).includes('soudan'))
  await put('soudan', 'codex')
  await reload()
  check('the veranda label uses the chosen name', await page.evaluate(() => { heroDrawn = ''; renderHero(); const l = document.getElementById('hero').getAttribute('aria-label'); return l.includes('Codex') && !l.includes('そうだん') }))
  await call('/api/same-ai/codex', { method: 'DELETE' })
  check('taking codex out drops its name and look rows', db.prepare('SELECT (SELECT count(*) FROM same_ai_name) + (SELECT count(*) FROM same_ai_look) n').get().n === 0)
  await reload()
  seats = await heroSeats()
  check('ungrouped, both sit again', seats.includes('soudan') && seats.includes('codex'))
  check('lone keys keep their own name', await page.evaluate(() => sameName('codex') === whoName('codex') && sameFace('codex') === 'codex'))

  // relay review: when grouping leaves fewer than two figures, the header pair still draws without errors
  for (const r of ['codex', 'tsunagi', 'tetsudai', 'mimawari']) await call('/api/same-ai', { method: 'POST', body: JSON.stringify({ route: r, primary: 'soudan' }) })
  await reload()
  const lone = await page.evaluate(() => { sessionStorage.removeItem('idobataPair'); S.crestPair = null; crestDrawn = ''; const pair = drawPair(); renderCrest('chat'); return { pair, seats: [...document.querySelectorAll('#crest .seat')].map((e) => e.dataset.seat), label: document.getElementById('crest').getAttribute('aria-label') } })
  check('one group of five: the pair is just the shown one', lone.pair.join() === 'soudan')
  check('the header shows that one seat', lone.seats.join() === 'soudan' && lone.label.includes('そうだん'))
  for (const r of ['codex', 'tsunagi', 'tetsudai', 'mimawari']) await call('/api/same-ai/' + r, { method: 'DELETE' })
  await reload()
  // 3. before 0017 is applied
  await call('/api/same-ai', { method: 'POST', body: JSON.stringify({ route: 'soudan', primary: m }) })
  db.exec('DROP TABLE same_ai_name')
  const noTable = await call('/api/same-ai')
  check('without 0017 the groups still read (auto name)', noTable.ok && !('name_key' in noTable.r.groups[0]) && (await call('/api/threads')).ok)
  const p503 = await put(m, 'soudan')
  check('without 0017 choosing a name says the table is missing', !p503.ok && p503.msg.includes('0017'))
  check('without 0017 choosing a look still works', (await call('/api/same-ai/look', { method: 'PUT', body: JSON.stringify({ primary: m, look: 'soudan' }) })).ok)
  check('without 0017 taking a seat out still works', (await call('/api/same-ai/soudan', { method: 'DELETE' })).ok)
  check('no page errors', f.errors.length === 0 || (console.log(f.errors), false))
} finally { await browser.close() }
console.log(`${ok} ok / ${bad} fail`)
process.exit(bad ? 1 : 0)
