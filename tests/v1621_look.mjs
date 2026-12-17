// v16.21 (boardowner #1452, #1453): no empty strip between the room bar and the sheet (posts run up to the sheet's edge and
// fade there), and a cute loading animation (a hopping speech bubble with blinking eyes) instead of plain text.
import { browserFixture, chromium } from './browser.mjs'

let ok = 0, bad = 0
const check = (label, cond) => { console.log(cond ? '  ok  ' : '  FAIL', label); cond ? ok++ : bad++ }

const browser = await chromium.launch()
try {
  for (const mobile of [true, false]) {
    const tag = mobile ? 'phone' : 'desktop'
    const f = await browserFixture(browser, 'private', mobile, true, undefined, 1)
    const { page } = f
    await f.home()
    await page.waitForFunction(() => !loading && S.viewer)
    await page.evaluate(() => goTo('T1', {})); await page.waitForFunction(() => !loading)
    const geo = await page.evaluate(() => {
      const r = (e) => e.getBoundingClientRect()
      const sh = document.querySelector('#room .sheet'), cs = getComputedStyle(sh), fd = $('feed'), fs = getComputedStyle(fd)
      const band = $('band'), first = band.hidden ? fd : band
      return { pad: cs.paddingTop, firstGap: Math.round(r(first).top - r(sh).top), mask: fs.maskImage || fs.webkitMaskImage, bandShown: !band.hidden }
    })
    check(tag + ': the sheet has no top padding strip', geo.pad === '0px')
    check(tag + ': the first block starts at the sheet edge (feed) or a small margin (band)', geo.bandShown ? geo.firstGap <= 14 : geo.firstGap === 0)
    check(tag + ': the feed fades at its top edge', /gradient/.test(geo.mask || ''))
    // v16.22: hide the band and measure in the same task (a render in between could show it again; flaky under load)
    check(tag + ': with no band the feed touches the sheet edge', await page.evaluate(() => {
      $('band').hidden = true; Array.prototype.forEach.call(document.querySelectorAll('#room .sheet>.tbox'), function (t) { t.hidden = true })
      return Math.round($('feed').getBoundingClientRect().top - document.querySelector('#room .sheet').getBoundingClientRect().top) === 0
    }))

    // loading
    const ld = await page.evaluate(() => {
      window.__lc = loadingCast; loadingCast = function () { return [] }   // v16.22: the bubble is the fallback when nobody can circle the well
      S.postsKey = null; renderFeed({})
      const l = document.querySelector('#feedin .loading')
      return l && { role: l.getAttribute('role'), text: l.textContent.trim(), hop: getComputedStyle(l.querySelector('.ld-bub')).animationName, blink: getComputedStyle(l.querySelector('.ld-bub .ey')).animationName, tetsudai: l.querySelectorAll('.ld-tetsudai i').length, hidden: l.querySelector('.ld-pic').getAttribute('aria-hidden') }
    })
    check(tag + ': loading shows the bubble with a status role and text', ld && ld.role === 'status' && ld.text === '読み込み中' && ld.hidden === 'true')
    check(tag + ': the bubble hops, blinks and the tetsudai bounce', ld && ld.hop === 'ldHop' && ld.blink === 'ldBlink' && ld.tetsudai === 3)
    await page.evaluate(() => { localStorage.setItem('idobataFx', 'off'); applyFx() })
    check(tag + ': with motion off it stands still', await page.evaluate(() => getComputedStyle(document.querySelector('#feedin .loading .ld-bub')).animationName === 'none'))
    await page.evaluate(() => { loadingCast = window.__lc; localStorage.setItem('idobataFx', 'on'); applyFx(); load({ fresh: true }) })
    await page.waitForFunction(() => !loading && !document.querySelector('#feedin .loading'))
    check(tag + ': the posts replace it once loaded', await page.evaluate(() => document.querySelectorAll('#feedin .msg').length > 0))
    check(tag + ': no page errors', f.errors.length === 0 || (console.log(f.errors), false))
  }
} finally { await browser.close() }
console.log(`${ok} ok / ${bad} fail`)
process.exit(bad ? 1 : 0)
