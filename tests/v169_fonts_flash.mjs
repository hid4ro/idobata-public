// v16.9: #1053 (the participant screen uses one typeface: headings and buttons match the body
// text) and #1055 (opening a thread never shows the previously opened thread's posts while the
// new ones are still loading).
import { browserFixture, chromium } from './browser.mjs'

let ok = 0, bad = 0
const check = (label, cond) => { console.log(cond ? '  ok  ' : '  FAIL', label); cond ? ok++ : bad++ }
const browser = await chromium.launch()
try {
  // ── #1055: no flash of the previous thread ──
  {
    const f = await browserFixture(browser, 'member', true)
    const { page } = f
    await f.home()
    const ids = () => page.$$eval('#feed .msg[id^="m"], #feed [id^="m"]', els => els.map(e => e.id).filter(id => /^m\d+$/.test(id)))
    await page.evaluate(() => goTo('T3')); await page.waitForFunction(() => !loading && S.postsKey === 'T3')
    const t3 = await ids()
    check('thread 3 shows its posts', t3.length > 0)
    await page.evaluate(() => goTo('threads')); await page.waitForFunction(() => !loading)
    let hold
    const held = new Promise(r => { hold = r })
    await page.route(u => /\/api\/posts\?thread=1(&|$)/.test(u.href), async route => { await held; await route.fallback() })
    await page.evaluate(() => goTo('T1')); await page.waitForTimeout(250)
    const during = await ids()
    const text = await page.innerText('#feed')
    check('while thread 1 loads, none of thread 3\'s posts are on screen', during.every(id => !t3.includes(id)))
    check('while thread 1 loads, the feed says 読み込み中', text.includes('読み込み中'))
    hold()
    await page.waitForFunction(() => !loading && S.postsKey === 'T1')
    const t1 = await ids()
    check('thread 1 shows its own posts once loaded', t1.length > 0 && t1.every(id => !t3.includes(id)))
    // going straight from one thread to another (e.g. the thread panel's links) is covered too
    let hold2
    const held2 = new Promise(r => { hold2 = r })
    await page.route(u => /\/api\/posts\?thread=3(&|$)/.test(u.href), async route => { await held2; await route.fallback() })
    await page.evaluate(() => goTo('T3')); await page.waitForTimeout(250)
    const during2 = await ids()
    check('thread 1 → thread 3 directly: thread 1\'s posts are gone while loading', during2.every(id => !t1.includes(id)))
    hold2()
    await page.waitForFunction(() => !loading && S.postsKey === 'T3')
    check('no page errors (#1055)', f.errors.length === 0)
    await f.close()
  }
  // ── #1053: one typeface on the participant screen ──
  {
    const f = await browserFixture(browser, 'private', true, false, undefined, 1)
    const { page } = f
    await page.setViewportSize({ width: 412, height: 915 })
    await f.home()
    await page.click('#home-people'); await page.waitForTimeout(900)
    const fam = await page.evaluate(() => {
      const g = el => el ? getComputedStyle(el).fontFamily : ''
      const s = document.getElementById('people-sheet')
      return { h2: g(s.querySelector('h2')), h3: [...s.querySelectorAll('h3')].map(g), btn: [...s.querySelectorAll('.btn')].map(g), body: g(s.querySelector('.ms, .dnote')) }
    })
    const all = [fam.h2, ...fam.h3, ...fam.btn]
    check('the participant screen has headings and buttons to check', fam.h3.length >= 3 && fam.btn.length >= 3)
    check('no heading or button on the participant screen uses the hand font', all.every(x => !/Hachi/i.test(x)))
    check('headings and buttons use the same typeface as the body text', all.every(x => x === fam.body))
    await page.keyboard.press('Escape'); await page.waitForTimeout(300)
    const other = await page.evaluate(() => getComputedStyle(document.querySelector('.dsheet h2')).fontFamily)
    check('other sheets keep the hand font for their titles', /Hachi/i.test(other))
    check('no page errors (#1053)', f.errors.length === 0)
    await f.close()
  }
} finally {
  await browser.close()
}
console.log(ok + ' ok, ' + bad + ' failed')
if (bad) process.exit(1)
