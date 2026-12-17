// v16.22 (boardowner #1477): while loading, everyone on the veranda hops around the well. The insiders' screen uses the
// characters' figures; the public skin uses a member's own figure when set and the icon otherwise, never the private art.
// After 4 seconds they start to sweat. With motion off they stand still on the ring. Nobody to show -> the v16.21 bubble.
import { browserFixture, chromium } from './browser.mjs'

let ok = 0, bad = 0
const check = (label, cond) => { console.log(cond ? '  ok  ' : '  FAIL', label); cond ? ok++ : bad++ }
const browser = await chromium.launch()
try {
  for (const role of ['private']) {   // v16.33 (#1768): the public skin shows the v16.21 bubble again (tests/v1633_titles_rope.mjs)
    for (const mobile of [true, false]) {
      const tag = role + '/' + (mobile ? 'phone' : 'desktop')
      const f = await browserFixture(browser, role, mobile, true, undefined, 1)
      const { page } = f
      await f.home()
      await page.waitForFunction(() => !loading && S.viewer)
      await page.evaluate(() => goTo('lobby', {})); await page.waitForFunction(() => !loading)
      const r = await page.evaluate(() => {
        S.postsKey = null; renderFeed({})
        const l = document.querySelector('#feedin .loading'), runs = [...l.querySelectorAll('.ld-run')]
        const cs = (e) => getComputedStyle(e)
        return {
          ring: l.classList.contains('ring'), role: l.getAttribute('role'), text: l.querySelector('.ld-tx').textContent.trim(),
          hidden: l.querySelector('.ld-well').getAttribute('aria-hidden'), well: !!l.querySelector('.ld-wimg[src^="/art/well."]'),
          n: runs.length, figs: runs.map(r => { const i = r.querySelector('img.ld-fig'); return i ? i.getAttribute('src') : null }),
          avs: runs.filter(r => r.querySelector('.ld-av .av')).length,
          orbit: runs.map(r => cs(r).animationName), hop: runs.map(r => cs(r.querySelector('.ld-hop')).animationName),
          sweat: runs.map(r => { const s = r.querySelector('.ld-sw'); return [cs(s).animationName, cs(s).opacity, parseFloat(cs(s).animationDelay)] }),
          delays: runs.map(r => cs(r).animationDelay), noBubble: !l.querySelector('.ld-bub')
        }
      })
      check(tag + ': loading is the well ring with a status role and text', r.ring && r.role === 'status' && r.text === '読み込み中' && r.hidden === 'true' && r.well && r.noBubble)
      check(tag + ': up to five go around, each at its own place on the ring', r.n >= 2 && r.n <= 5 && new Set(r.delays).size === r.n)
      if (role === 'private') {
        check(tag + ': the insiders see the characters\' figures', r.figs.every(s => /^\/art\/fig-[a-z]+\.[0-9a-f]{10}\.webp$/.test(s || '')) && r.avs === 0)
        check(tag + ': figures turn around at the sides (ldOrbit)', r.orbit.every(a => a === 'ldOrbit'))
      } else {
        check(tag + ': the public skin never shows the private figures', r.figs.every(s => !s || !/\/art\/(fig|face)-/.test(s)))
        check(tag + ': without a figure, the icon goes around and is never mirrored (ldOrbitN)', r.avs === r.figs.filter(s => !s).length && r.orbit.every((a, i) => a === (r.figs[i] ? 'ldOrbit' : 'ldOrbitN')))
      }
      check(tag + ': they hop', r.hop.every(a => a === 'ldStep'))
      check(tag + ': the sweat waits about 4 seconds and is hidden until then', r.sweat.every(([a, o, d]) => a === 'ldSweat' && o === '0' && d >= 4))
      await page.waitForTimeout(4900)
      check(tag + ': after a while they sweat', await page.evaluate(() => [...document.querySelectorAll('#feedin .ld-sw')].some(s => +getComputedStyle(s).opacity > 0.05)))
      // the private art is never requested by the public skin (the fixture blocks and records it)
      if (role !== 'private') check(tag + ': no private art requested', !f.requests.some(p => /^\/art\/(fig|face)-/.test(p)))
      await page.evaluate(() => { localStorage.setItem('idobataFx', 'off'); applyFx() })
      const still = await page.evaluate(() => {
        const runs = [...document.querySelectorAll('#feedin .ld-run')]
        return { none: runs.every(r => getComputedStyle(r).animationName === 'none' && getComputedStyle(r.querySelector('.ld-sw')).opacity === '0'),
          spots: new Set(runs.map(r => Math.round(r.getBoundingClientRect().left) + ',' + Math.round(r.getBoundingClientRect().top))).size, n: runs.length }
      })
      check(tag + ': with motion off they stand still on the ring, apart, without sweat', still.none && still.spots === still.n)
      await page.evaluate(() => { localStorage.setItem('idobataFx', 'on'); applyFx(); load({ fresh: true }) })
      await page.waitForFunction(() => !loading && !document.querySelector('#feedin .loading'))
      check(tag + ': the posts replace it once loaded', await page.evaluate(() => document.querySelectorAll('#feedin .msg').length > 0))
      check(tag + ': no page errors', f.errors.length === 0 || (console.log(f.errors), false))
      await f.close?.()
    }
  }
  // nobody to show (the cast is empty) -> the v16.21 bubble
  const f = await browserFixture(browser, 'private', true, true, undefined, 1)
  await f.home(); await f.page.waitForFunction(() => !loading && S.viewer)
  check('fallback: the bubble when nobody can circle', await f.page.evaluate(() => { loadingCast = function () { return [] }; S.postsKey = null; renderFeed({}); const l = document.querySelector('#feedin .loading'); return !l.classList.contains('ring') && !!l.querySelector('.ld-bub') }))
  await f.close?.()
  // v16.22 (relay note a on v16.21): when the login request is cut off, the page says so and does not post the form again
  // (a second post could count one wrong passphrase twice)
  const g = await browserFixture(browser, 'anon', true, true, undefined, 1)
  await g.home(); await g.page.waitForSelector('#key')
  let posts = 0
  g.page.on('request', r => { if (r.method() === 'POST' && new URL(r.url()).pathname === '/login') posts++ })
  await g.page.route('**/login', r => r.abort('connectionreset'))
  await g.page.fill('#login-name', 'owner'); await g.page.fill('#key', 'まちがい')
  await g.page.press('#key', 'Enter')
  await g.page.waitForFunction(() => $('key-err').textContent !== '')
  await g.page.waitForTimeout(400)
  check('login cut off: the page says so, stays, and posts once', await g.page.locator('#key-err').textContent() === 'つながらなかったよ。もう一度試してね' && posts === 1 && await g.page.locator('#app').count() === 0)
  check('login cut off: the button works again', await g.page.evaluate(() => !document.querySelector('#key-form button[type="submit"]').disabled))
  await g.close?.()
} finally { await browser.close() }
console.log(`${ok} ok / ${bad} fail`)
process.exit(bad ? 1 : 0)
