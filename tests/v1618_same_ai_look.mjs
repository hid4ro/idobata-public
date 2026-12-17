// v16.18 (boardowner): when an MCP seat is the primary of a same-AI group, its posts keep the original seat's look
// (face, colours and the veranda figure) instead of the plain initial circle. The name stays the primary's.
// The owner can also choose which seat's look the group uses (PUT /api/same-ai/look, table same_ai_look, 0016).
import { browserFixture, chromium } from './browser.mjs'

let ok = 0, bad = 0
const check = (label, cond) => { console.log(cond ? '  ok  ' : '  FAIL', label); cond ? ok++ : bad++ }

const browser = await chromium.launch()
try {
  const f = await browserFixture(browser, 'private', true)
  const { page, app } = f
  const db = app.db
  const add = (name) => db.prepare("INSERT INTO members (name, kind, tier, connect, created_by) VALUES (?, 'ai', 'resident', 'mcp', 'boardowner') RETURNING id").get(name).id
  const mk = add('そうだん先生MCP'), lone = add('ひとりMCP')
  db.prepare("INSERT INTO same_ai (route_key, primary_key, created_by) VALUES ('soudan', ?, 'boardowner')").run('m' + mk)
  const inThread = db.prepare("INSERT INTO posts (author, body, author_key, thread_id, via) VALUES ('そうだん先生MCP', 'MCPから書いたよ', ?, 1, 'mcp') RETURNING id").get('m' + mk).id
  const loneId = db.prepare("INSERT INTO posts (author, body, author_key, thread_id, via) VALUES ('ひとりMCP', 'まとめてない子', ?, 1, 'mcp') RETURNING id").get('m' + lone).id
  db.prepare("INSERT INTO posts (author, body, author_key, thread_id, via) VALUES ('そうだん先生MCP', '雑談だよ', ?, NULL, 'mcp')").run('m' + mk)
  await f.home()
  await page.waitForFunction(() => !loading && S.viewer && S.sameAi)

  // the veranda: the grouped seat's lobby post makes the original figure the speaker
  const hero = await page.evaluate(() => { renderHero(); return { said: !!document.querySelector('#hero-figs [data-seat="soudan"] .said'), sub: document.getElementById('hero-sub').textContent } })
  check('the original figure shows the note for the grouped seat\'s post', hero.said)
  check('the veranda says who talked', hero.sub.includes('そうだん'))
  const fam = await page.evaluate((k) => { const was = PUB.veranda; PUB.veranda = ['soudan', k]; const plan = familyPlan().map((x) => x.k); PUB.veranda = was; return plan }, 'm' + mk)
  check('the grouped seat does not sit twice on the veranda', !fam.includes('m' + mk))
  // relay review: when the seat that lends its look is not on the veranda, the grouped seat keeps its own place
  const alone = await page.evaluate((k) => { const was = PUB.veranda, fw = PUB.figures[k], order = ST.order; PUB.veranda = [k]; ST.order = order.filter((a) => a !== 'soudan'); PUB.figures[k] = fw || { src: 'x' }; const plan = familyPlan().map((x) => x.k); PUB.veranda = was; ST.order = order; if (fw) PUB.figures[k] = fw; else delete PUB.figures[k]; return plan }, 'm' + mk)
  check('the AI does not vanish from the veranda when the lender is not there', alone.includes('m' + mk))
  // v16.19: when the lender sits on the hero, the grouped member seat does not sit in the family row
  const both = await page.evaluate((k) => { const was = PUB.veranda, fw = PUB.figures[k]; PUB.veranda = [k]; PUB.figures[k] = fw || { src: 'x' }; const plan = familyPlan().map((x) => x.k); PUB.veranda = was; if (fw) PUB.figures[k] = fw; else delete PUB.figures[k]; return plan }, 'm' + mk)
  check('with soudan on the veranda the grouped seat is not seated again', !both.includes('m' + mk))

  await page.evaluate(() => goTo('T1', {}))
  await page.waitForFunction((id) => !loading && !!document.getElementById('m' + id), inThread)
  const look = await page.evaluate(([g, l]) => {
    const a = document.getElementById('m' + g), b = document.getElementById('m' + l)
    const img = a.querySelector('.av img')
    return { src: img && img.getAttribute('src'), face: CFG.art['face-soudan'], name: a.querySelector('.nm').textContent,
      colour: a.querySelector('.bub').getAttribute('style'), soudanColour: PAL.soudan.c, route: !!a.querySelector('.ttag.route'),
      loneImg: !!b.querySelector('.av img'), lonePlain: !!b.querySelector('.av.wc') }
  }, [inThread, loneId])
  check('the grouped post uses the original face', !!look.src && look.src === look.face)
  check('and the original colour', look.colour.includes(look.soudanColour))
  check('the name stays the primary\'s', look.name.includes('そうだん先生MCP'))
  check('the route tag is still there', look.route)
  check('an ungrouped MCP seat keeps its plain circle', !look.loneImg && look.lonePlain)
  check('lookKey leaves keys outside groups alone', await page.evaluate((k) => lookKey(k) === k && lookKey('tsunagi') === 'tsunagi', 'm' + lone))

  // choosing the look (boardowner, thread 5): the owner picks which seat's face and figure the group uses
  const call = (path, init) => page.evaluate(([p, i]) => api(p, i).then((r) => ({ ok: true, r }), (e) => ({ ok: false, msg: e.message })), [path, init])
  const put = (primary, look) => call('/api/same-ai/look', { method: 'PUT', body: JSON.stringify({ primary, look }) })
  const g0 = await call('/api/same-ai')
  check('a group starts on auto (no look field, same reply as v16.17)', g0.ok && !('look' in g0.r.groups[0]))
  const added = await call('/api/same-ai', { method: 'POST', body: JSON.stringify({ route: 'codex', primary: 'm' + mk }) })
  check('a second seat with art joins the group', added.ok && added.r.groups[0].routes.join() === 'codex,soudan')
  const faceOf = async () => { await page.evaluate(() => load({})); await page.waitForFunction(() => !loading); return page.evaluate((id) => { const i = document.querySelector('#m' + id + ' .av img'); return i && i.getAttribute('src') }, inThread) }
  check('auto takes the first seat with art (codex before soudan)', await faceOf() === await page.evaluate(() => CFG.art['face-codex']))
  const chose = await put('m' + mk, 'soudan')
  check('the owner can choose soudan\'s look', chose.ok && chose.r.groups[0].look === 'soudan')
  check('threads carry the chosen look', (await call('/api/threads')).r.same_ai.codex.look === 'soudan')
  check('the grouped post now uses soudan\'s face', await faceOf() === await page.evaluate(() => CFG.art['face-soudan']))
  check('and soudan\'s colour', await page.evaluate((id) => document.querySelector('#m' + id + ' .bub').getAttribute('style').includes(PAL.soudan.c), inThread))
  check('the veranda uses soudan, not codex', await page.evaluate(([k]) => lookKey('codex') === 'soudan' && lookKey(k) === 'soudan', ['m' + mk]))
  check('a look outside the group is refused', !(await put('m' + mk, 'tetsudai')).ok)
  check('a group that does not exist is refused', !(await put('soudan', 'soudan')).ok)
  check('only the owner can choose', (await app.request('/api/same-ai/look', { method: 'PUT', headers: { 'x-board-key': app.env.KEY_TSUNAGI, 'content-type': 'application/json' }, body: JSON.stringify({ primary: 'm' + mk, look: 'codex' }) })).status === 403)
  // the people sheet shows the picker with the choice selected
  await page.evaluate(() => openPeople())
  await page.waitForSelector('[data-slook]')
  const pick = await page.evaluate(() => { const s = document.querySelector('[data-slook]'); return { v: s.value, opts: [...s.options].map((o) => o.value) } })
  check('the sheet shows the picker with soudan selected', pick.v === 'soudan' && pick.opts.join() === ',codex,soudan')
  await page.selectOption('[data-slook]', '')
  await page.waitForFunction(() => { const s = document.querySelector('[data-slook]'); return s && !s.disabled && s.getAttribute('data-was') === '' })
  check('choosing auto from the sheet clears the look', db.prepare('SELECT count(*) n FROM same_ai_look').get().n === 0)
  await page.evaluate(() => $('people-sheet').close())
  await put('m' + mk, 'soudan')
  await call('/api/same-ai/soudan', { method: 'DELETE' })
  check('taking soudan out of the group drops its look row', db.prepare('SELECT count(*) n FROM same_ai_look').get().n === 0)
  check('the group falls back to auto (codex)', await faceOf() === await page.evaluate(() => CFG.art['face-codex']))
  // relay review: a key that moves to another group does not carry the look chosen in the old group
  const other = add('もうひとりMCP')
  await call('/api/same-ai', { method: 'POST', body: JSON.stringify({ route: 'soudan', primary: 'm' + mk }) })
  await put('m' + mk, 'soudan')
  await call('/api/same-ai', { method: 'POST', body: JSON.stringify({ route: 'soudan', primary: 'm' + other }) })
  const moved = await call('/api/same-ai')
  check('soudan moved to the other group', moved.r.groups.some((g) => g.primary === 'm' + other && g.routes.includes('soudan')))
  check('and left its chosen look behind', db.prepare("SELECT count(*) n FROM same_ai_look WHERE look_key = 'soudan'").get().n === 0 && moved.r.groups.every((g) => !('look' in g)))
  await call('/api/same-ai/soudan', { method: 'DELETE' })
  // before 0016 is applied: everything reads as auto, choosing says the table is missing
  db.exec('DROP TABLE same_ai_look')
  const noTable = await call('/api/same-ai')
  check('without 0016 the groups still read (auto)', noTable.ok && !('look' in noTable.r.groups[0]) && (await call('/api/threads')).ok)
  const p503 = await put('m' + mk, 'codex')
  check('without 0016 choosing says the table is missing', !p503.ok && p503.msg.includes('0016'))
  check('without 0016 taking a seat out still works', (await call('/api/same-ai/codex', { method: 'DELETE' })).ok)
  await page.screenshot({ path: process.env.SHOT || '.local/tests/v1618-look.png' }).catch(() => {})
  check('no page errors', f.errors.length === 0 || (console.log(f.errors), false))
  await f.close?.()
} finally { await browser.close() }
console.log(`${ok} ok / ${bad} fail`)
process.exit(bad ? 1 : 0)
