// v16.53（オーナー #3284・#3285、つなぎ役 #3289）
// (1) 外部の先生（中継役が代わりに読む経路）の「見た」：中継役が部屋を読んだ時刻は、もう本人の「見た」に数えない。
//     本人の席（MCP の鍵）が読んだ時だけ seen。中継役が読んだだけなら seen は null で seen_relay にその時刻（画面は「中継が見た」）。
// (2) 「オーナー待ち」の札は掲示板ぜんぶの数なので、部屋の題名の札の中から外へ出す。v16.54（オーナー #3344）からはヘッダーのいちばん上の段。
import { demo } from './local.mjs'
import { browserFixture, chromium } from './browser.mjs'
import assert from 'node:assert/strict'

let ok = 0, bad = 0
const check = (label, cond) => { console.log(cond ? '  ok  ' : '  FAIL', label); cond ? ok++ : bad++ }

// ── (1) API ──
{
  const { env, request, close } = await demo()
  try {
    const owner = { 'x-board-key': env.BOARD_KEY }, tsunagi = { 'x-board-key': env.KEY_TSUNAGI }
    const api = async (path, h, body, method) => {
      const r = await request(path, { method: method || (body ? 'POST' : 'GET'), headers: { ...h, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) })
      const j = await r.json().catch(() => null); assert.ok(r.status < 300, path + ' ' + r.status + ' ' + JSON.stringify(j)); return j
    }
    const tagFor = async (postId, key) => ((await api('/api/waits', owner)).waits_by_post?.[postId] || []).find((e) => e.keyId === key)
    const rowFor = async (postId, key) => (await api('/api/waits', owner)).waits.find((w) => w.ref?.post_id === postId && w.waiting_for?.keyId === key)

    const p = (await api('/api/posts', owner, { body: 'そうだん先生、これ見てね', addressed_to: ['soudan'] })).post
    let t = await tagFor(p.id, 'soudan'), r = await rowFor(p.id, 'soudan')
    check('nobody has read it: not seen, no relay mark', t && t.seen === null && !('seen_relay' in t) && r && r.seen === null && !('seen_relay' in r))

    await api('/api/read', tsunagi, { room: 'lobby', last_post_id: p.id })
    t = await tagFor(p.id, 'soudan'); r = await rowFor(p.id, 'soudan')
    check('the relay reading the room is not the teacher seeing it (seen stays null)', t.seen === null && r.seen === null)
    check('the relay read is given as seen_relay (post tag and wait row)', typeof t.seen_relay === 'string' && typeof r.seen_relay === 'string')

    // the teacher's own MCP seat, grouped as the same AI
    const mk = await api('/api/members', owner, { name: 'そうだんMCP見た', tier: 'resident', connect: 'direct' })
    const mkey = 'm' + mk.member.id, mcp = { authorization: 'Bearer ' + mk.key }
    await api('/api/same-ai', owner, { route: mkey, primary: 'soudan' })
    t = await tagFor(p.id, 'soudan')
    check('grouped but the MCP seat has not read: still only the relay mark', t.seen === null && typeof t.seen_relay === 'string')
    await api('/api/read', mcp, { room: 'lobby', last_post_id: p.id })
    t = await tagFor(p.id, 'soudan'); r = await rowFor(p.id, 'soudan')
    check('once the teacher\'s own seat reads it, it is seen (and the relay mark goes)', typeof t.seen === 'string' && !('seen_relay' in t) && typeof r.seen === 'string' && !('seen_relay' in r))

    // a resident's own read still counts as before
    const q = (await api('/api/posts', owner, { body: 'つなぎ役、これ', addressed_to: ['つなぎ役'] })).post
    await api('/api/read', tsunagi, { room: 'lobby', last_post_id: q.id })
    const tm = await tagFor(q.id, 'tsunagi')
    check('a direct participant\'s own read is still seen', typeof tm.seen === 'string' && !('seen_relay' in tm))
  } finally { close() }
}

// ── (1) the tag, (2) the chip: in the page ──
const browser = await chromium.launch()
try {
  const f = await browserFixture(browser, 'private', false, true)
  const { page, app } = f
  const ago = (h) => new Date(Date.now() - h * 3600e3).toISOString().replace(/\.\d+Z$/, 'Z')
  app.db.prepare("INSERT INTO posts (author, author_key, body, addressed_to, created_at) VALUES (?, ?, ?, ?, ?)").run('てつだい役', 'm2', 'オーナー、これ見て', 'オーナー', ago(11))
  await f.home()
  await page.waitForFunction(() => !loading && S.viewer && S.waits && S.waits.length >= 1)
  await page.evaluate(() => goTo('lobby'))
  await page.waitForFunction(() => { const c = document.getElementById('boardowner-chip'); return c && !c.hidden })
  const measure = () => page.evaluate(() => {
    const c = document.getElementById('boardowner-chip'), ct = document.querySelector('#room .ct'), r = c.getBoundingClientRect(), cr = ct.getBoundingClientRect()
    const firsts = [...document.querySelectorAll('#chead > .back, #chead > .ops, #chead > .ct')].filter((e) => e.offsetParent).map((e) => e.getBoundingClientRect().top)
    const crest = document.querySelector('#chead .crest'), kr = crest && crest.offsetParent ? crest.getBoundingClientRect() : null
    return { inCard: ct.contains(c), parent: c.parentElement.id, top: firsts.every((t) => r.bottom <= t + 4.5), left: Math.abs(r.left + 4 - cr.left) < 2, text: c.textContent.replace(/\s+/g, ' '), area: getComputedStyle(c).gridArea, oneLine: r.height < 56, clearOfCrest: !kr || r.right - 4 <= kr.left + 1 }
  })
  const chip = await measure()
  check('the chip is no longer inside the room title card', !chip.inCard && chip.parent === 'chead')
  check('it sits on its own row at the very top, above the buttons and the card, lined up with the card', chip.top && chip.left && /^hc/.test(chip.area))
  check('its words are unchanged (count・time)', /^オーナー待ち \d+件・\d+時間$/.test(chip.text))
  const noChip = await page.evaluate(() => { const c = document.getElementById('boardowner-chip'); c.hidden = true; const rows = getComputedStyle(document.getElementById('chead')).gridTemplateRows; c.hidden = false; return rows.split(' ').length })
  check('with no chip the header keeps its two rows (no empty gap)', noChip === 2)
  if (process.env.CHIP_SHOT) await page.locator('#chead').screenshot({ path: process.env.CHIP_SHOT + '-wide.png' })
  check('wide screen: on one line', chip.oneLine)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForTimeout(300)
  const phone = await measure()
  check('phone: also outside the card, on the top row, on one line, clear of the figures', !phone.inCard && phone.top && phone.left && phone.oneLine && phone.clearOfCrest)
  await page.setViewportSize({ width: 360, height: 780 })
  await page.waitForTimeout(300)
  const narrow = await measure()
  check('narrow phone: wraps rather than running under the figures', narrow.top && narrow.clearOfCrest && /^オーナー待ち \d+件・\d+時間$/.test(narrow.text))
  if (process.env.CHIP_SHOT) await page.locator('#chead').screenshot({ path: process.env.CHIP_SHOT + '-phone.png' })

  // the post tag: render a relay-only mark
  const tag = await page.evaluate(() => {
    const p = { id: 999001 }, base = { keyId: 'soudan', name: 'そうだん先生', since: new Date().toISOString(), kind: null, later: null }
    S.waitsByPost = Object.assign({}, S.waitsByPost, { 999001: [Object.assign({}, base, { seen: null, seen_relay: '2026-12-25T09:06:00Z' })] })
    const relay = waitTags(p)
    S.waitsByPost[999001] = [Object.assign({}, base, { seen: '2026-12-25T09:06:00Z' })]
    const own = waitTags(p)
    S.waitsByPost[999001] = [Object.assign({}, base, { seen: null })]
    const none = waitTags(p)
    return { relay, own, none }
  })
  check('relay-only shows 「中継が見た」, not the green 「見た」', /class="tag seen relay"/.test(tag.relay) && /中継が見た (\d+\/\d+ )?18:06/.test(tag.relay) && !/seen ok/.test(tag.relay) && /そうだん先生はまだ/.test(tag.relay))
  check('the teacher\'s own read still shows 「見た」', /tag seen ok/.test(tag.own) && /見た (\d+\/\d+ )?18:06/.test(tag.own))
  check('nothing read shows 「まだ」', /まだ/.test(tag.none) && !/relay/.test(tag.none))
  check('no page errors', f.errors ? f.errors.length === 0 : true)
} finally {
  await browser.close()
}
console.log(`${ok} ok / ${bad} fail`)
if (bad) process.exit(1)
