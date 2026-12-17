// v16.32 (#1742, boardowner: "スレタイのT◯◯ってのいらないかなー"): the thread number (T5, T11 …) is no longer shown
// in front of thread titles: the thread list, the board slips' labels, the 「止まってる」 card, the title bar of a thread,
// the toast after making a thread, the thread pickers and the participants screen. The number stays in links (?go=T5).
import { browserFixture, chromium } from './browser.mjs'

let ok = 0, bad = 0
const check = (label, cond) => { console.log(cond ? '  ok  ' : '  FAIL', label); cond ? ok++ : bad++ }
const numbered = /(^|[\s『「（(])T\d+(\s|$)/
const browser = await chromium.launch()
try {
  for (const [skin, pub] of [['insiders', false], ['public', true]]) {
    for (const mobile of [true, false]) {
      const tag = skin + ' ' + (mobile ? '390' : '1280')
      const f = await browserFixture(browser, pub ? 'owner' : 'private', mobile, true, undefined, 1)
      const { page } = f
      await f.home(); await page.waitForFunction(() => !loading && S.viewer)
      await page.evaluate(() => goTo('threads')); await page.waitForFunction(() => !loading && S.view === 'threads')
      const rows = await page.evaluate(() => [...document.querySelectorAll('#tlist .trow')].map((b) => ({ go: b.dataset.go, tt: b.querySelector('.tt').textContent })))
      const titles = await page.evaluate(() => Object.fromEntries(S.threads.map((t) => ['T' + t.id, t.title])))
      check(tag + ': the thread list has rows', rows.length > 0 || (console.log(JSON.stringify(rows)), false))
      check(tag + ': each row shows just the title, with no T number in front', rows.every((r) => r.tt === titles[r.go]) || (console.log(JSON.stringify(rows)), false))
      check(tag + ': the rows still open their thread (data-go keeps the number)', rows.every((r) => /^T\d+$/.test(r.go)))
      const labels = await page.evaluate(() => { renderBoard(); return [...document.querySelectorAll('#slips .slip')].map((b) => b.getAttribute('aria-label')) })
      check(tag + ': the board slips\' labels start with the title, not a T number', labels.every((l) => !numbered.test(l)) || (console.log(labels), false))
      const card = await page.evaluate(() => { stuckWaits = []; return stuckCard(S.threads[0], true) })
      check(tag + ': the 「止まってる」 card heading is just the title', !numbered.test(card.replace(/<[^>]+>/g, ' ')) && card.includes('<h3 class="stk-t">'))
      const id = rows[0].go
      await page.evaluate((k) => goTo(k), id); await page.waitForFunction((k) => !loading && S.postsKey === k, id)
      const bar = await page.evaluate(() => { const b = document.querySelector('.tbar'); return b ? { text: b.textContent, tid: !!b.querySelector('.tid') } : null })
      check(tag + ': the title bar of a thread has no number', !!bar && !bar.tid && !numbered.test(bar.text) || (console.log(JSON.stringify(bar)), false))
      check(tag + ': no sideways scroll', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      await page.screenshot({ path: '.local/v1632-' + skin + '-' + (mobile ? '390' : '1280') + '.png' })
      check(tag + ': no page errors', f.errors.length === 0 || (console.log(f.errors), false))
      await f.close()
    }
  }
  // making a thread: the toast names it by its title
  const f = await browserFixture(browser, 'private', true, true, undefined, 1)
  await f.home(); await f.page.waitForFunction(() => !loading && S.viewer)
  await f.page.evaluate(() => { openNew(); $('new-title').value = '番号なしの新しいスレ'; $('new-body').value = 'はじめの書き込み' })
  await f.page.evaluate(() => $('new-form').requestSubmit())
  await f.page.waitForFunction(() => /^T\d+$/.test(S.view) && !loading)
  const msg = await f.page.evaluate(() => { const t = document.getElementById('toast'); return t ? t.textContent : '' })
  check('the toast after making a thread names it by title: ' + msg, msg.includes('「番号なしの新しいスレ」を作ったよ') && !numbered.test(msg))
  check('making a thread: no page errors', f.errors.length === 0 || (console.log(f.errors), false))
  await f.close()
  // the thread pickers and the participants screen (public skin, owner)
  const o = await browserFixture(browser, 'owner', true, true, undefined, 1)
  await o.home(); await o.page.waitForFunction(() => !loading && S.viewer)
  const opts = await o.page.evaluate(() => { openRelay(0, 'だれか'); const r = [...$('relay-thread').options].map((x) => x.textContent); $('relay-sheet').close(); return r })
  check('the relay sheet\'s thread picker lists titles without numbers', opts.length > 1 && opts.every((t) => !numbered.test(t)) || (console.log(opts), false))
  const row = await o.page.evaluate(async () => { const d = await api('/api/members'); PEOPLE.figures = PEOPLE.figures || {}; const m = Object.assign({}, d.members.find((x) => x.tier === 'guest') || d.members[0], { threads: [{ id: 3, title: 'ちいさな相談', open: true }] }); return memRow(m) })
  check('the participants screen names a guest\'s threads by title, not number', row.includes('スレッド 『ちいさな相談』') && !/スレッド T\d/.test(row) || (console.log(row), false))
  check('pickers and participants: no page errors', o.errors.length === 0 || (console.log(o.errors), false))
  await o.close()
} finally { await browser.close() }
console.log(`v1632_thread_no: ${ok} ok, ${bad} failed`)
process.exit(bad ? 1 : 0)
