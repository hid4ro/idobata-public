// v16.50（みまわり役 #3034「苔むす返事待ち」、つなぎ役 #3039・#3040）：対応待ちの札に、待った時間のぶんだけ苔が生える。
// 3時間でうっすら（moss1）、半日でもこもこ（moss2）、丸1日で小さいキノコ（moss3）。「あとで〜」の行には生やさない。まとめた行はいちばん古い待ちで決める。
// 苔は飾り（aria-hidden）で、読み上げの文はそのまま。「動きを止める」と prefers-reduced-motion ではキノコも揺れない。
import { browserFixture, chromium } from './browser.mjs'

let ok = 0, bad = 0
const check = (label, cond) => { console.log(cond ? '  ok  ' : '  FAIL', label); cond ? ok++ : bad++ }
const shot = process.env.MOSS_SHOT
const browser = await chromium.launch()
try {
  const f = await browserFixture(browser, 'private', false, true, undefined, Number(process.env.MOSS_SCALE) || 1)
  const { page, app } = f
  const db = app.db
  const ago = (h) => new Date(Date.now() - h * 3600e3).toISOString().replace(/\.\d+Z$/, 'Z')
  const ins = db.prepare("INSERT INTO posts (author, author_key, body, addressed_to, created_at) VALUES (?, ?, ?, ?, ?) RETURNING id")
  const ids = {}
  for (const [k, h] of [['fresh', 1], ['h4', 4], ['h13', 13], ['h30', 30]]) ids[k] = ins.get('てつだい役', 'm2', 'オーナー、これ見て（' + h + '時間前）', 'オーナー', ago(h)).id

  await f.home()
  await page.waitForFunction(() => !loading && S.viewer && S.waits && S.waits.length >= 4)
  await page.waitForSelector('.wrow[data-wait]')
  const rows = await page.evaluate((ids) => {
    const out = {}
    document.querySelectorAll('.wrow[data-wait]').forEach((b) => {
      const w = (typeof waitsShown !== 'undefined' ? waitsShown : null)
      const l = b.getAttribute('aria-label') || ''
      for (const [k, id] of Object.entries(ids)) if (l.includes('#' + id + ' ')) out[k] = { cls: b.className, moss: !!b.querySelector('.mossy'), kinoko: !!b.querySelector('.kinoko'), hidden: b.querySelector('.mossy') ? b.querySelector('.mossy').getAttribute('aria-hidden') : null, label: l }
    })
    return out
  }, ids)
  check('a 1-hour wait has no moss', rows.fresh && !/moss/.test(rows.fresh.cls) && !rows.fresh.moss)
  check('a 4-hour wait has a little moss (moss1)', rows.h4 && /\bmoss1\b/.test(rows.h4.cls) && rows.h4.moss && !rows.h4.kinoko)
  check('a 13-hour wait is mossy (moss2)', rows.h13 && /\bmoss2\b/.test(rows.h13.cls) && !rows.h13.kinoko)
  check('a 30-hour wait has a little mushroom (moss3)', rows.h30 && /\bmoss3\b/.test(rows.h30.cls) && rows.h30.kinoko)
  check('the moss is decoration only (aria-hidden), the spoken label is unchanged', rows.h30 && rows.h30.hidden === 'true' && /1日/.test(rows.h30.label) && !/苔|キノコ/.test(rows.h30.label))

  // the moss sits behind the text and does not catch the tap
  const look = await page.evaluate(() => {
    const b = document.querySelector('.wrow.moss3'), m = b.querySelector('.mossy'), k = b.querySelector('.kinoko')
    const cs = getComputedStyle(m), r = b.getBoundingClientRect(), mr = m.getBoundingClientRect()
    return { pe: cs.pointerEvents, z: cs.zIndex, inside: mr.left >= r.left - 0.5 && mr.right <= r.right + 0.5 && mr.bottom <= r.bottom + 0.5, anim: getComputedStyle(k).animationName, bg: getComputedStyle(m, '::before').backgroundImage.includes('radial-gradient') }
  })
  check('the moss does not take taps and stays inside the card', look.pe === 'none' && look.z === '-1' && look.inside && look.bg)
  check('the mushroom sways', look.anim === 'kinoko-sway')
  if (shot) await page.locator('.wlist').first().screenshot({ path: shot + '-day.png' })

  // pure rules, on rows made in the page: later rows get none, a group uses its oldest wait
  const rules = await page.evaluate(() => {
    const base = S.waits[0], mk = (h, extra) => Object.assign({}, base, { since: new Date(Date.now() - h * 3600e3).toISOString(), later: null }, extra || {})
    const later = mk(40, { later: new Date(Date.now() + 3600e3).toISOString() })
    const grp = { group: true, kind: 'duty', items: [mk(2), mk(26), mk(5)], waiter: base.waiter, waiting_for: base.waiting_for, since: mk(2).since, ref: base.ref, place: base.place, what: 'x' }
    return { later: mossLevel(later), grp: mossLevel(grp), bad: mossLevel(mk(0, { since: 'nope' })), edge3: mossLevel(mk(3.01)), under3: mossLevel(mk(2.99)), edge12: mossLevel(mk(12.01)), edge24: mossLevel(mk(24.01)) }
  })
  check('a wait put off with 「あとで〜」 grows no moss, however old', rules.later === 0)
  check('a grouped row uses its oldest wait (26 hours → mushroom)', rules.grp === 3)
  check('the steps are at 3, 12 and 24 hours', rules.under3 === 0 && rules.edge3 === 1 && rules.edge12 === 2 && rules.edge24 === 3 && rules.bad === 0)

  // night, and the two ways to stop motion
  await page.evaluate(() => document.documentElement.setAttribute('data-time', 'night'))
  const night = await page.evaluate(() => getComputedStyle(document.querySelector('.wrow.moss3')).getPropertyValue('--moss-a').trim())
  check('night uses darker moss', night === '#5d7f42')
  if (shot) await page.locator('.wlist').first().screenshot({ path: shot + '-night.png' })
  await page.evaluate(() => document.documentElement.setAttribute('data-fx', 'off'))
  check('「動きを止める」 stops the mushroom', await page.evaluate(() => getComputedStyle(document.querySelector('.kinoko')).animationName) === 'none')
  await page.evaluate(() => document.documentElement.removeAttribute('data-fx'))
  await page.emulateMedia({ reducedMotion: 'reduce' })
  check('prefers-reduced-motion stops it too (the moss stays)', await page.evaluate(() => getComputedStyle(document.querySelector('.kinoko')).animationName === 'none' && !!document.querySelector('.wrow.moss3 .mossy')))
  check('no page errors', f.errors ? f.errors.length === 0 : true)
} finally {
  await browser.close()
}
console.log(`${ok} ok / ${bad} fail`)
if (bad) process.exit(1)
