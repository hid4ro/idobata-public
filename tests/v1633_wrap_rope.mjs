// v16.33 (boardowner): "文字切れなんとかしておくれ　デザイン変えたりしてもいいから　全体的に" — the lines that ended in 「…」 on a phone
// (the lobby's sub line, the waits rows, the board slips, the thread list's sub line) now wrap to 2 lines (slip titles 3).
// #1767: the well's rope looked cut while the bucket dipped -> the rope reaches up under the roof at every point of the dip.
// #1768: the public skin's loading goes back to the v16.21 bubble; the insiders keep the well ring.
import { browserFixture, chromium } from './browser.mjs'

let ok = 0, bad = 0
const check = (label, cond) => { console.log(cond ? '  ok  ' : '  FAIL', label); cond ? ok++ : bad++ }
const cutNow = () => [...document.querySelectorAll('*')].filter((e) => {
  if (!e.offsetParent || e.closest('.status') || e.classList.contains('sr')) return false   // the status line hides 「に読んだよ」 on purpose (kept for screen readers)
  const c = getComputedStyle(e)
  const clamp = c.webkitLineClamp && c.webkitLineClamp !== 'none'
  return (c.textOverflow === 'ellipsis' && e.scrollWidth > e.clientWidth + 1) || (clamp && e.scrollHeight > e.clientHeight + 1)
}).map((e) => (e.className || e.tagName) + ' | ' + e.textContent.trim().slice(0, 30))
const browser = await chromium.launch()
try {
  for (const [role, skin] of [['private', 'insiders'], ['owner', 'public']]) {
    for (const w of [360, 390, 1280]) {
      const tag = skin + ' ' + w
      const f = await browserFixture(browser, role, w < 1000, true, undefined, 1)
      const { page } = f
      await page.setViewportSize({ width: w, height: 820 })
      await f.home(); await page.waitForFunction(() => !loading && S.viewer)
      // demo-like long words, as on the portfolio's P15 (boardowner's screenshots)
      await page.evaluate(() => { S.threads[0].title = 'AI の使用量の見直し'; S.threads[1] && (S.threads[1].title = 'ログイン画面の作り直し'); renderBoard() })
      check(tag + ': nothing on the home screen ends in 「…」', (await page.evaluate(cutNow)).length === 0 || (console.log(await page.evaluate(cutNow)), false))
      const wrow = await page.evaluate(() => { const s = document.querySelector('.wrow .wtext span:not(.ytag)'); return s ? { ws: getComputedStyle(s).whiteSpace, clamp: getComputedStyle(s).webkitLineClamp } : null })
      check(tag + ': a waits row\'s second line may wrap to 2 lines', !wrow || (wrow.ws === 'normal' && wrow.clamp === '2'))
      const yt = await page.evaluate(() => { const y = document.querySelector('.ytag'); if (!y) return true; const r = document.createRange(); r.selectNodeContents(y); return r.getBoundingClientRect().width <= y.clientWidth + 0.5 && r.getClientRects().length === 1 && getComputedStyle(y).whiteSpace === 'nowrap' && getComputedStyle(y).overflow === 'visible' })
      check(tag + ': the 「あなた待ち」 tag is never squeezed or folded', yt)
      await page.evaluate(() => goTo('threads')); await page.waitForFunction(() => !loading && S.view === 'threads')
      check(tag + ': nothing on the thread list ends in 「…」', (await page.evaluate(cutNow)).length === 0 || (console.log(await page.evaluate(cutNow)), false))
      check(tag + ': no sideways scroll', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      if (w === 360) await page.screenshot({ path: '.local/v1633-' + skin + '-360.png' })
      // loading
      const ld = await page.evaluate(() => { S.postsKey = null; renderFeed({}); const l = document.querySelector('#feedin .loading'); return { ring: l.classList.contains('ring'), bubble: !!l.querySelector('.ld-bub'), runs: l.querySelectorAll('.ld-run').length, text: l.querySelector('.ld-tx').textContent } })
      if (skin === 'public') check(tag + ': the public skin\'s loading is the v16.21 bubble again (#1768)', !ld.ring && ld.bubble && ld.runs === 0 && ld.text === '読み込み中')
      else check(tag + ': the insiders keep the well ring', ld.ring && !ld.bubble && ld.runs >= 2)
      check(tag + ': no page errors', f.errors.length === 0 || (console.log(f.errors), false))
      await f.close()
    }
  }
  // #1767: the rope, through the whole dip (0 → 26px → 0), always reaches the top edge of the clip (under the roof)
  for (const w of [390, 1280]) {
    const f = await browserFixture(browser, 'private', w < 1000, true, undefined, 1)
    const { page } = f
    await page.setViewportSize({ width: w, height: 820 })
    await f.home(); await page.waitForFunction(() => !loading && S.viewer)
    const gaps = await page.evaluate(async () => {
      const b = document.getElementById('wbucket'), clip = b.parentElement, rope = b.querySelector('.rope')
      b.classList.add('dip'); const a = b.getAnimations()[0]; a.pause()
      const out = []
      for (const t of [0, 0.2, 0.45, 0.5, 0.55, 0.8]) {
        a.currentTime = t * 1150
        const cr = clip.getBoundingClientRect(), inset = parseFloat(getComputedStyle(clip).clipPath.match(/inset\(([\d.]+)%/)[1]) / 100
        const clipTop = cr.top + cr.height * inset, r = rope.getBoundingClientRect(), bk = b.querySelector('.bk').getBoundingClientRect()
        out.push({ t, top: +(r.top - clipTop).toFixed(1), joins: r.bottom >= bk.top - 0.5 })
      }
      return out
    })
    check(w + ': through the dip, the rope starts above the roof\'s underside and reaches the bucket', gaps.every((g) => g.top <= 0 && g.joins) || (console.log(JSON.stringify(gaps)), false))
    check(w + ': no page errors', f.errors.length === 0 || (console.log(f.errors), false))
    await f.close()
  }
} finally { await browser.close() }
console.log(`v1633_wrap_rope: ${ok} ok, ${bad} failed`)
process.exit(bad ? 1 : 0)
