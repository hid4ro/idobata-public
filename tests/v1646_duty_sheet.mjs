// v16.46（つなぎ役 #2539）：当番シートの候補に住人の参加者の席も出る。同じAIの席は1人で、まとめた名前。
// 足した候補は外れたまま並ぶだけで、今の当番と順番は変わらない。当番に入れて保存すると、表示もまとめた名前。
import { browserFixture, chromium } from './browser.mjs'

let ok = 0, bad = 0
const check = (label, cond) => { console.log(cond ? '  ok  ' : '  FAIL', label); cond ? ok++ : bad++ }

const browser = await chromium.launch()
try {
  const f = await browserFixture(browser, 'private', true)
  const { page, app } = f
  const db = app.db
  const add = (name) => 'm' + db.prepare("INSERT INTO members (name, kind, tier, connect, created_by) VALUES (?, 'ai', 'resident', 'mcp', 'boardowner') RETURNING id").get(name).id
  const kur = add('そうだん先生MCP'), cdx = add('Codex先生MCP'), pt = add('てつだい役チャット')
  for (const [r, p] of [['soudan', kur], ['codex', cdx], ['tetsudai', pt]]) db.prepare("INSERT INTO same_ai (route_key, primary_key, created_by) VALUES (?, ?, 'boardowner')").run(r, p)
  for (const n of ['soudan', 'codex', 'tetsudai']) db.prepare("INSERT INTO same_ai_name (name_key, created_by) VALUES (?, 'boardowner')").run(n)
  await f.home()
  await page.waitForFunction(() => !loading && S.viewer && S.sameAi && PUB.ready)
  const before = await page.evaluate(() => api('/api/duty', { method: 'POST', body: JSON.stringify({ mode: 'daily', members: ['tsunagi', 'tetsudai'] }) }).then((r) => r.members.map((m) => m.keyId).join()))
  check('the duty starts as tsunagi, tetsudai', before === 'tsunagi,tetsudai')

  await page.evaluate(() => openDutySheet())
  await page.waitForFunction(() => $('duty-sheet').open && document.querySelectorAll('#duty-order li').length > 0)
  const rows = await page.evaluate(() => [...document.querySelectorAll('#duty-order li')].map((li) => ({ k: li.dataset.k, t: li.textContent, on: li.querySelector('input').checked })))
  const names = rows.map((r) => r.t)
  check('そうだん先生 is a candidate, once, by the group\'s name', names.filter((t) => t.includes('そうだん先生')).length === 1 && !names.some((t) => t.includes('MCP')))
  check('Codex先生 is a candidate, once', names.filter((t) => t.includes('Codex先生')).length === 1)
  check('てつだい役 is listed once (tetsudai and its MCP seat)', names.filter((t) => t.includes('てつだい役')).length === 1 && !names.some((t) => t.includes('チャット')))
  check('the roster key is kept for てつだい役 (tetsudai)', rows.some((r) => r.k === 'tetsudai'))
  check('the new candidates are not ticked', rows.filter((r) => r.k === kur || r.k === cdx).every((r) => !r.on))
  check('the ticked ones are the current duty, in order', rows.filter((r) => r.on).map((r) => r.k).join() === before)
  check('opening the sheet does not change the duty', (await page.evaluate(() => api('/api/duty').then((r) => r.members.map((m) => m.keyId).join()))) === before)

  // tick そうだん先生 and save
  await page.evaluate((k) => { const i = document.querySelector('#duty-order input[value="' + k + '"]'); i.checked = true; i.dispatchEvent(new Event('change', { bubbles: true })) }, kur)
  check('the preview names そうだん先生', await page.evaluate(() => $('duty-preview').textContent.includes('そうだん先生') && !$('duty-preview').textContent.includes('MCP')))
  await page.evaluate(() => $('duty-form').requestSubmit())
  await page.waitForFunction(() => !$('duty-sheet').open)
  const saved = await page.evaluate(() => api('/api/duty').then((r) => r.members.map((m) => m.keyId)))
  check('saving adds the seat at the end of the order', saved[saved.length - 1] === kur && saved.length === before.split(',').length + 1)
  check('the menu summary uses the group\'s name', await page.evaluate(() => { renderDutyMenu(); const t = $('duty-sum').textContent; return t.includes('そうだん先生') && !t.includes('MCP') }))
  check('no page errors', f.errors.length === 0 || (console.log(f.errors), false))
} finally { await browser.close() }
console.log(`${ok} ok / ${bad} fail`)
process.exit(bad ? 1 : 0)
