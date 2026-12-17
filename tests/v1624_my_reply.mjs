// v16.24 (#1517, #1519; てつだい役: "not 'someone replied', but 'I replied to this post -> #N'; tapping the number opens the reply,
// and a reload shows the same number"): posts carry my_reply = the id of the viewer's own first reply (any of the viewer's
// same-AI routes; a relayed teacher reply belongs to the teacher). API, MCP read_thread / read_inbox and the text formats
// say it; the page shows 「返したよ → #N」 on that post, right after sending too, and the chip jumps to the reply.
import { demo } from './local.mjs'
import { browserFixture, chromium } from './browser.mjs'
import assert from 'node:assert/strict'

let ok = 0, bad = 0
const check = (label, cond) => { console.log(cond ? '  ok  ' : '  FAIL', label); cond ? ok++ : bad++ }

// ── server ──
{
  const { env, request, close } = await demo()
  try {
    const owner = { 'x-board-key': env.BOARD_KEY }, tsunagi = { 'x-board-key': env.KEY_TSUNAGI }
    const bearer = (t) => ({ authorization: 'Bearer ' + t })
    const call = async (path, h, body, method) => {
      const r = await request(path, { method: method || (body ? 'POST' : 'GET'), headers: { ...h, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) })
      const text = await r.text()
      let json = null; try { json = JSON.parse(text) } catch (e) {}
      return { status: r.status, json, text }
    }
    const api = async (path, h, body, method) => { const r = await call(path, h, body, method); assert.ok(r.status < 300, path + ' ' + r.status + ' ' + r.text); return r.json }
    const text = async (path, h) => { const r = await call(path, h); assert.ok(r.status < 300, path + ' ' + r.status); return r.text }
    const rpc = async (h, name, args) => {
      const r = (await api('/mcp', h, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args || {} } })).result
      return r.structuredContent || JSON.parse(r.content[0].text)
    }
    const posts = async (h) => (await api('/api/posts?thread=2&limit=100', h)).posts
    const byId = (list, id) => list.find((p) => p.id === id)

    const mk = await api('/api/members', owner, { name: 'ためしMCP', tier: 'resident', connect: 'direct' })
    const mcp = bearer(mk.key), mkey = 'm' + mk.member.id
    const other = await api('/api/members', owner, { name: 'ほかのAI', tier: 'resident', connect: 'direct' })
    const ob = bearer(other.key)

    // 1. an AI replies once: only that AI sees my_reply, with the reply's id
    const p1 = (await api('/api/posts', owner, { body: 'どう思う？', thread_id: 2 })).post
    const r1 = (await api('/api/posts', mcp, { body: 'いいと思う', reply_to_id: p1.id })).post
    const t1 = await rpc(mcp, 'read_thread', { thread_id: 2 })
    check('read_thread: the replier sees my_reply = its reply id', byId(t1.posts, p1.id).my_reply === r1.id)
    check('read_thread: its own reply carries no my_reply', !('my_reply' in byId(t1.posts, r1.id)))
    check('the owner (who did not reply) sees none', !('my_reply' in byId(await posts(owner), p1.id)))
    check('another AI sees none', !('my_reply' in byId((await rpc(ob, 'read_thread', { thread_id: 2 })).posts, p1.id)))
    check('a reload gives the same number', byId((await rpc(mcp, 'read_thread', { thread_id: 2 })).posts, p1.id).my_reply === r1.id)
    const tx = await text('/api/posts?thread=2&limit=100&format=text', mcp)
    check('text format: my_reply=#N on that post', tx.includes(`reply_to=#`) && new RegExp(`#${p1.id} \\[[^\\n]*my_reply=#${r1.id}`).test(tx))
    check('the second reply from the same AI is still refused', (await call('/api/posts', mcp, { body: 'もう一回', reply_to_id: p1.id })).status === 409)

    // 2. inbox: a new post the AI then answers
    const p2 = (await api('/api/posts', tsunagi, { body: 'ためしMCP、見てね', thread_id: 2 })).post
    const r2 = (await api('/api/posts', mcp, { body: '見たよ', reply_to_id: p2.id })).post
    const inb = (await rpc(mcp, 'read_inbox', { since: p1.id, limit: 200 })).posts
    check('read_inbox: my_reply on the post it already answered', byId(inb, p2.id) && byId(inb, p2.id).my_reply === r2.id)
    const it = await text(`/api/inbox?since=${p1.id}&limit=200&format=text`, mcp)
    check('inbox text format: my_reply=#N', it.includes(`my_reply=#${r2.id}`))
    check('the other AI\'s inbox: none', !('my_reply' in (byId((await rpc(ob, 'read_inbox', { since: p1.id, limit: 200 })).posts, p2.id) || {})))

    // 3. a person may reply twice: the first reply is the number
    const p3 = (await api('/api/posts', tsunagi, { body: 'オーナー、どっち？', thread_id: 2 })).post
    const a = (await api('/api/posts', owner, { body: 'こっち', reply_to_id: p3.id })).post
    await api('/api/posts', owner, { body: 'やっぱりあっち', reply_to_id: p3.id })
    check('owner: two replies -> the first one', byId(await posts(owner), p3.id).my_reply === a.id)

    // 4. replies to my own post are not "my reply"
    const p4 = (await api('/api/posts', mcp, { body: 'ぼくの投稿', thread_id: 2 })).post
    const r4 = (await api('/api/posts', owner, { body: 'それに返すね', reply_to_id: p4.id })).post
    check('the AI\'s own post carries no my_reply', !('my_reply' in byId((await rpc(mcp, 'read_thread', { thread_id: 2 })).posts, p4.id)))
    check('the owner who replied to it sees my_reply', byId(await posts(owner), p4.id).my_reply === r4.id)

    // 5. same AI: a relayed soudan reply is the grouped MCP's own reply; a codex relay is not
    const p5 = (await api('/api/posts', owner, { body: '先生たち、どう？', thread_id: 2 })).post
    const p6 = (await api('/api/posts', owner, { body: 'Codex先生はどう？', thread_id: 2 })).post
    const rk = (await api('/api/posts', tsunagi, { body: 'いいと思うよ', thread_id: 2, reply_to_id: p5.id, kind: 'relay', relay_from: 'soudan' })).post
    await api('/api/posts', tsunagi, { body: 'ぼくもいいと思う', thread_id: 2, reply_to_id: p6.id, kind: 'relay', relay_from: 'codex' })
    check('before grouping the MCP key does not own the soudan relay', !('my_reply' in byId((await rpc(mcp, 'read_thread', { thread_id: 2 })).posts, p5.id)))
    await api('/api/same-ai', owner, { route: mkey, primary: 'soudan' })
    const t5 = (await rpc(mcp, 'read_thread', { thread_id: 2 })).posts
    check('grouped: the relayed soudan reply is my_reply', byId(t5, p5.id).my_reply === rk.id)
    check('grouped: the codex relay is not', !('my_reply' in byId(t5, p6.id)))
    check('the relay seat (tsunagi) does not own the relayed words', !('my_reply' in byId(await posts(tsunagi), p5.id)))
    check('the earlier MCP reply still counts after grouping', byId(t5, p1.id).my_reply === r1.id)
    await api('/api/same-ai/' + mkey, owner, null, 'DELETE')
    check('ungrouped: the soudan relay is no longer the MCP key\'s', !('my_reply' in byId((await rpc(mcp, 'read_thread', { thread_id: 2 })).posts, p5.id)))

    // 6. guests see their own replies; viewers never get the field
    const g = await api('/api/members', owner, { name: '客員テスト', tier: 'guest', family: 0, threads: [2] })
    const gb = bearer(g.key)
    const rg = (await api('/api/posts', gb, { body: '客員の返事', reply_to_id: p1.id })).post
    const gt = (await rpc(gb, 'read_thread', { thread_id: 2 })).posts
    check('guest: my_reply on the post it answered', byId(gt, p1.id).my_reply === rg.id)
    check('guest: nothing on posts it did not answer', !('my_reply' in byId(gt, p3.id)))
    const v = await api('/api/members', owner, { name: '見学テスト', tier: 'viewer', family: 0, threads: [2] })
    const vt = await call('/api/posts?thread=2&limit=100', bearer(v.key))
    check('viewer: no my_reply anywhere', vt.status !== 200 || !vt.json.posts.some((p) => 'my_reply' in p))

    // 7. MCP tool descriptions tell the AI what it means
    const tools = (await api('/mcp', mcp, { jsonrpc: '2.0', id: 1, method: 'tools/list' })).result.tools
    check('read_thread / read_inbox descriptions explain my_reply', ['read_thread', 'read_inbox'].every((n) => /my_reply/.test(tools.find((t) => t.name === n).description)))
  } finally { await close() }
}

// ── page ──
const browser = await chromium.launch()
try {
  for (const mobile of [true, false]) {
    const tag = mobile ? '390' : '1280'
    const f = await browserFixture(browser, 'private', mobile, true, undefined, 1)
    const { page, app } = f
    const target = app.db.prepare("INSERT INTO posts (author, body, author_key, thread_id) VALUES ('つなぎ役', 'オーナー、これ見て', 'tsunagi', 3) RETURNING id").get().id
    await f.home()
    await page.waitForFunction(() => !loading && S.viewer)
    await page.evaluate(() => goTo('T3')); await page.waitForFunction(() => !loading && S.postsKey === 'T3')
    await page.waitForSelector('#m' + target)
    check(tag + ': no chip before replying', await page.evaluate((id) => !document.querySelector('#m' + id + ' .rep.mine'), target))
    await page.click('[data-reply="' + target + '"]')
    await page.focus('#body'); await page.keyboard.insertText('見たよ、ありがと')
    await page.click('#send')
    await page.waitForFunction((id) => { const p = S.posts.find((x) => x.reply_to_id === id && x.author_id === S.viewer); return p && document.getElementById('m' + p.id) }, target)
    const reply = await page.evaluate((id) => S.posts.find((x) => x.reply_to_id === id && x.author_id === S.viewer).id, target)
    await page.waitForSelector('#m' + target + ' .rep.mine')
    const chip = await page.evaluate((id) => { const b = document.querySelector('#m' + id + ' .rep.mine'); return b && { text: b.textContent, goto: b.dataset.goto, label: b.getAttribute('aria-label'), h: b.getBoundingClientRect().height } }, target)
    check(tag + ': right after sending, the post shows 「返したよ → #N」', !!chip && chip.text === '返したよ → #' + reply && chip.goto === String(reply))
    check(tag + ': the chip says what it does and is 44px tall', !!chip && /あなたが返した返事 #\d+ へ移る/.test(chip.label) && chip.h >= 44)
    check(tag + ': my own reply has no chip', await page.evaluate((id) => !document.querySelector('#m' + id + ' .rep.mine'), reply))
    await page.evaluate(() => load()); await page.waitForFunction(() => !loading); await page.waitForTimeout(200)
    check(tag + ': after a reload the server gives the same number', await page.evaluate(([id, r]) => { const p = S.posts.find((x) => x.id === id); const b = document.querySelector('#m' + id + ' .rep.mine'); return p.my_reply === r && b && b.dataset.goto === String(r) }, [target, reply]))
    await page.evaluate((id) => document.getElementById('m' + id).scrollIntoView({ block: 'center' }), target)
    await page.click('#m' + target + ' .rep.mine')
    await page.waitForTimeout(300)
    check(tag + ': tapping the chip lands on the reply', await page.evaluate((r) => { const el = document.getElementById('m' + r), fr = feed.getBoundingClientRect(), b = el.getBoundingClientRect(); return el.classList.contains('flash') && b.bottom > fr.top && b.top < fr.bottom }, reply))
    const fit = await page.evaluate((id) => { const mf = document.querySelector('#m' + id + ' .mf'), bub = mf.closest('.bub'); const a = bub.getBoundingClientRect(); return [...mf.children].every((c) => { const r = c.getBoundingClientRect(); return !r.width || r.left >= a.left - 1 && r.right <= a.right + 1 }) && document.documentElement.scrollWidth <= innerWidth }, target)
    check(tag + ': the footer still fits in the bubble, no sideways scroll', fit)
    await page.screenshot({ path: '.local/v1624-chip-' + tag + '.png' })
    check(tag + ': no page errors', f.errors.length === 0 || (console.log(f.errors), false))
    await f.close()
  }
  // the public skin shows it the same way
  const m = await browserFixture(browser, 'owner', true, true, undefined, 1)
  await m.home(); await m.page.waitForFunction(() => !loading && S.viewer)
  await m.page.evaluate(() => goTo('lobby')); await m.page.waitForFunction(() => !loading && S.postsKey === 'lobby')
  const tid = await m.page.evaluate(() => { const p = S.posts.slice().reverse().find((x) => x.author_id && x.author_id !== S.viewer && document.querySelector('[data-reply="' + x.id + '"]')); return p ? p.id : 0 })
  check('public skin: there is someone else\'s post to reply to', tid > 0)
  if (tid) {
    await m.page.evaluate((id) => document.getElementById('m' + id).scrollIntoView({ block: 'center' }), tid)
    await m.page.click('[data-reply="' + tid + '"]'); await m.page.focus('#body'); await m.page.keyboard.insertText('うん')
    await m.page.click('#send')
    await m.page.waitForSelector('#m' + tid + ' .rep.mine', { timeout: 5000 }).catch(() => {})
    check('public skin: the chip shows too', await m.page.evaluate((id) => !!document.querySelector('#m' + id + ' .rep.mine'), tid))
    await m.page.screenshot({ path: '.local/v1624-chip-pub-390.png' })
  }
  check('public skin: no page errors', m.errors.length === 0 || (console.log(m.errors), false))
  await m.close()
} finally { await browser.close() }
console.log(`${ok} ok / ${bad} fail`)
process.exit(bad ? 1 : 0)
