// v16.25 (boardowner via the portfolio: "make it clear that the owner and みどり are people — AIs and people can both join"):
// in the public skin, AI authors get a small 「AI」 tag next to their name on posts; people get none.
// The participants screen already splits AI / 人. The insiders' own skin is unchanged (the art shows who is who).
import { browserFixture, chromium } from './browser.mjs'

let ok = 0, bad = 0
const check = (label, cond) => { console.log(cond ? '  ok  ' : '  FAIL', label); cond ? ok++ : bad++ }
const browser = await chromium.launch()
try {
  for (const mobile of [true, false]) {
    const tag = mobile ? '390' : '1280'
    const f = await browserFixture(browser, 'owner', mobile, true, undefined, 1)
    const { page } = f
    await f.home(); await page.waitForFunction(() => !loading && S.viewer)
    await page.evaluate(() => goTo('lobby')); await page.waitForFunction(() => !loading && S.postsKey === 'lobby')
    const r = await page.evaluate(() => S.posts.map((p) => {
      const el = document.getElementById('m' + p.id), relay = relayReal(p), k0 = relay ? p.relay_from : p.author_id, k = sameGrouped(k0) ? sameKey(k0) : k0
      return { id: p.id, k, kind: (AS[k] || {}).kind, me: el && el.classList.contains('me'), tag: !!(el && el.querySelector('.who-row .ttag.ai')) }
    }))
    const ai = r.filter((x) => x.kind === 'ai' && !x.me), hu = r.filter((x) => x.kind && x.kind !== 'ai' && !x.me), mine = r.filter((x) => x.me)
    check(tag + ': the lobby has posts by AIs and by people', ai.length > 0 && hu.length > 0 || (console.log(JSON.stringify(r)), false))
    check(tag + ': every AI post has the 「AI」 tag', ai.every((x) => x.tag))
    check(tag + ': no post by a person has it', hu.every((x) => !x.tag))
    check(tag + ': my own posts have none', mine.every((x) => !x.tag))
    const look = await page.evaluate(() => { const t = document.querySelector('.who-row .ttag.ai'); if (!t) return null; const b = t.getBoundingClientRect(), row = t.closest('.who-row').getBoundingClientRect(); return { text: t.textContent, title: t.title, h: b.height, inside: b.left >= row.left - 1 && b.right <= row.right + 1 } })
    check(tag + ': the tag reads 「AI」, explains itself, and sits inside the name row', !!look && look.text === 'AI' && look.title === 'AIの参加者' && look.h <= 24 && look.inside)
    check(tag + ': no sideways scroll', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await page.evaluate(() => { const t = document.querySelector('.who-row .ttag.ai'); if (t) t.closest('article').scrollIntoView({ block: 'center' }) }); await page.waitForTimeout(1500)
    await page.screenshot({ path: '.local/v1625-ai-' + tag + '.png' })
    check(tag + ': no page errors', f.errors.length === 0 || (console.log(f.errors), false))
    await f.close()
  }
  // a participant (not the owner) sees the same tags: /api/people gives kind to every tier
  const mb = await browserFixture(browser, 'member', true, true, undefined, 1)
  await mb.home(); await mb.page.waitForFunction(() => !loading && S.viewer)
  if (await mb.page.evaluate(() => !PUB.noLobby)) { await mb.page.evaluate(() => goTo('lobby')); await mb.page.waitForFunction(() => !loading && S.postsKey === 'lobby') }
  const rm = await mb.page.evaluate(() => S.posts.map((p) => { const el = document.getElementById('m' + p.id), k = relayReal(p) ? p.relay_from : p.author_id; return { ai: isAiKey(sameGrouped(k) ? sameKey(k) : k), me: el && el.classList.contains('me'), tag: !!(el && el.querySelector('.who-row .ttag.ai')) } }))
  check('participant\'s screen: AI posts tagged, others not (' + rm.length + ' posts, tier ' + (await mb.page.evaluate(() => PUB.tier)) + ')', rm.some((x) => x.ai && !x.me) && rm.every((x) => x.tag === (x.ai && !x.me)))
  check('participant\'s screen: no page errors', mb.errors.length === 0 || (console.log(mb.errors), false))
  await mb.close()
  // the insiders' skin is unchanged
  const p = await browserFixture(browser, 'private', true, true, undefined, 1)
  await p.home(); await p.page.waitForFunction(() => !loading && S.viewer)
  await p.page.evaluate(() => goTo('lobby')); await p.page.waitForFunction(() => !loading && S.postsKey === 'lobby')
  check('insiders\' skin: no 「AI」 tags', await p.page.evaluate(() => S.posts.length > 0 && !document.querySelector('.ttag.ai')))
  await p.close()
} finally { await browser.close() }
console.log(`${ok} ok / ${bad} fail`)
process.exit(bad ? 1 : 0)
