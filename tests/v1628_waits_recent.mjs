// v16.28: the 7-day post scan behind the waits is kept per board and only the posts after the last one read are added.
// A warm worker (reads only the new posts) must answer exactly what a cold worker (reads the whole 7 days) answers,
// after new posts, replies, an old-dated post written straight to D1, and a post that falls out of the 7 days.
import { demo, fixture } from './local.mjs'
import { randomBytes } from 'node:crypto'
import assert from 'node:assert/strict'

let ok = 0, bad = 0
const check = (label, cond) => { console.log(cond ? '  ok  ' : '  FAIL', label); cond ? ok++ : bad++ }
const warm = await demo()
const { env, db, request, queries, close } = warm
try {
  const get = async (r, e) => {
    const res = await r('/api/waits', { headers: { 'x-board-key': e.BOARD_KEY } })
    const json = await res.json()
    assert.ok(res.ok, JSON.stringify(json))
    delete json.viewer
    return json
  }
  const post = async (body) => {
    const res = await request('/api/posts', { method: 'POST', headers: { 'x-board-key': env.BOARD_KEY, 'content-type': 'application/json' }, body: JSON.stringify(body) })
    const json = await res.json()
    assert.ok(res.ok, JSON.stringify(json))
    return json.post || json
  }
  const same = async (label) => {
    const cold = fixture(db, { pass: randomBytes(12).toString('hex') })
    const want = await get(cold.request, cold.env)
    const from = queries.length
    const got = await get(request, env)
    const scans = queries.slice(from).filter(q => new RegExp(POSTS + ' WHERE created_at > \\?').test(q.sql)).length
    check(label, JSON.stringify(got) === JSON.stringify(want) || (console.log(JSON.stringify(got).slice(0, 800), '\n', JSON.stringify(want).slice(0, 800)), false))
    return { got, scans, sql: queries.slice(from).map(q => q.sql) }
  }
  const POSTS = 'FROM (?:@posts|\\(SELECT \\* FROM posts WHERE board_id = \\d+\\))'   // the board filter is filled in before the SQL reaches D1
  const wait4 = () => new Promise(r => setTimeout(r, 30100))   // the built waits are kept for 30 seconds (v16.51: 4 → 30)

  const first = await same('first call (reads the whole 7 days): same as a cold worker')
  check('there are waits to compare', first.got.waits_total > 0)
  check('the first call scanned the 7 days once', first.scans === 1)

  await wait4()
  const again = await same('no new posts, after the 30-second memo: same')
  check('…and it did not scan the 7 days again', again.scans === 0 && again.sql.some(s => new RegExp(POSTS + ' WHERE id > \\? ORDER BY id').test(s)))

  // new posts: one addressed to someone, one ask in a thread, then a reply that answers the first
  const thread = db.prepare('SELECT id FROM threads WHERE status IS NOT \'done\' ORDER BY id LIMIT 1').get().id
  const p1 = await post({ body: '@つなぎ役 見てね', addressed_to: 'つなぎ役' })
  await post({ body: 'どうする？', thread_id: thread, kind: 'ask', options: ['A', 'B'] })
  const added = await same('after new addressed and ask posts: same')
  check('…read only the new posts', added.scans === 0)
  const p1id = p1.id ?? p1.post_id
  check('the new addressed post is waiting (waits_by_post #' + p1id + ')', Object.keys(added.got.waits_by_post || {}).includes(String(p1id)))

  // an old-dated post written straight to D1 (a new id, but outside the 7 days) and a post about to fall out of the 7 days
  db.prepare("INSERT INTO posts (board_id, author, author_key, body, addressed_to, created_at) SELECT board_id, 'つなぎ役', 'tsunagi', '古い日付', 'オーナー', '2020-01-01T00:00:00Z' FROM threads LIMIT 1").run()
  db.prepare("INSERT INTO posts (board_id, author, author_key, body, addressed_to, created_at) SELECT board_id, 'つなぎ役', 'tsunagi', 'もうすぐ8日目', 'オーナー', strftime('%Y-%m-%dT%H:%M:%SZ','now','-7 days','+3 seconds') FROM threads LIMIT 1").run()
  const [oldId, edgeId] = db.prepare('SELECT id FROM posts ORDER BY id DESC LIMIT 2').all().map(r => r.id).reverse()
  const edge = await same('after an old-dated post and one at the 7-day edge: same')
  const waiting = (r, id) => Object.keys(r.got.waits_by_post || {}).includes(String(id))
  check('the edge post is waiting for now, the old-dated one is not', waiting(edge, edgeId) && !waiting(edge, oldId))
  await wait4()
  const gone = await same('after the edge post left the 7 days: same')
  check('…without scanning the 7 days again, and the edge post is no longer waiting', gone.scans === 0 && !waiting(gone, edgeId))

  // a reply that answers the first addressed post
  await post({ body: '見たよ', reply_to_id: p1.id ?? p1.post_id, addressed_to: null })
  await same('after a reply: same')
} finally { close() }
console.log(`v1628_waits_recent: ${ok} ok, ${bad} failed`)
process.exit(bad ? 1 : 0)
