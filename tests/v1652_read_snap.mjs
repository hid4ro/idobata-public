// v16.52（2026-12-25、D1 無料枠の1日読み取り上限を超えた件。つなぎ役 #3239・#3241）：読み取りの写し（KV の sys:read-snap）。
// 新しい isolate（メモが空）は、スレッドの数え直し（全スレの投稿）と待ちの7日分を D1 から読み直していた。
// workers.dev では Cache API が効かないので、定時処理が1時間に1回（17分）、2つのメモを KV に写し、新しい isolate はそれを種にして
// 写しより後ろの投稿だけを読む。ここでは同じ表の上に worker を読み込み直して「新しい isolate」を作り、
// (1) 写しは17分の定時処理だけが、変わった時だけ書く、(2) 写しがあれば重い読みが消える、(3) 答えは写し無しと同じ、
// (4) 写しより後の投稿は数え足される、(5) 壊れた写しは無視して今までどおり読む、を確かめる。
import { demo, fixture } from './local.mjs'

let ok = 0, bad = 0
const check = (m, c) => { if (c) { ok++; console.log('  ok  ', m) } else { bad++; console.log('  FAIL', m) } }

const app = await demo()
const { db } = app
const kv = new Map()   // 全 isolate で共有する KV（FILES）
let kvPuts = 0
try {
  const ago = (h) => new Date(Date.now() - h * 3600e3).toISOString().replace(/\.\d+Z$/, 'Z')
  db.exec("INSERT INTO threads(id,title,status,created_by,created_at,updated_at) VALUES (31,'数えるスレA','doing','boardowner','" + ago(50) + "','" + ago(1) + "'),(32,'数えるスレB','new','boardowner','" + ago(50) + "','" + ago(2) + "')")
  const ins = db.prepare("INSERT INTO posts (author, author_key, body, thread_id, addressed_to, kind, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
  for (let i = 0; i < 60; i++) ins.run('てつだい役', 'm2', 'A ' + i, 31, i % 10 === 0 ? 'オーナー' : null, i % 15 === 0 ? 'status' : null, ago(40 - i * 0.5))
  for (let i = 0; i < 25; i++) ins.run('つなぎ役', 'm3', 'B ' + i, 32, null, null, ago(30 - i))

  const isolate = () => {   // 同じ表・同じ KV、新しい worker（メモは空）
    const a = fixture(db, {})
    a.env.FILES = { async get(k) { return kv.get(k) ?? null }, async put(k, v) { kvPuts++; kv.set(k, v) }, async getWithMetadata(k) { return { value: kv.get(k) ?? null, metadata: null } }, async delete(k) { kv.delete(k) } }
    return a
  }
  const cronAt = async (a, minute) => { await (await a.worker).default.scheduled({ scheduledTime: Date.UTC(2026, 11, 25, 3, minute) }, a.env, a.ctx); await a.flush() }
  const own = (a) => ({ 'x-board-key': a.env.BOARD_KEY })
  const get = async (a, path) => (await (await a.request(path, { headers: own(a) })).json())
  const P = '(?:@posts|\\(SELECT \\* FROM posts WHERE board_id = \\d+\\)|posts)'
  const heavy = (a) => ({
    fullCount: a.queries.filter((q) => /json_each\(\?\) j CROSS JOIN posts p/.test(q.sql) && JSON.parse(q.params[0]).some((x) => x[2] === 0)).length,
    count: a.queries.filter((q) => /json_each\(\?\) j CROSS JOIN posts p/.test(q.sql)).length,
    week: a.queries.filter((q) => new RegExp('FROM ' + P + ' WHERE created_at > \\? ORDER BY id LIMIT 5001').test(q.sql)).length,
    tail: a.queries.filter((q) => new RegExp('FROM ' + P + ' WHERE id > \\? ORDER BY id LIMIT 5001').test(q.sql)).length,
  })
  const strip = (j) => JSON.stringify(j, (k, v) => (k === 'generated_at' || k === 'now' ? undefined : v))

  // 写しが無い：今までどおり全部読む。写しは要求の道では書かない
  const a1 = isolate()
  const t1 = await get(a1, '/api/threads'), w1 = await get(a1, '/api/waits')
  check('without a snapshot a fresh isolate counts every thread and reads the 7 days', heavy(a1).fullCount >= 1 && heavy(a1).week >= 1)
  check('requests never write the snapshot', !kv.has('sys:read-snap'))

  // 定時処理：17分以外では書かない。17分に1回書き、変わらなければ次は書かない
  const c0 = isolate()
  await cronAt(c0, 16)
  check('the scheduled job does not write it outside minute 17', !kv.has('sys:read-snap'))
  await cronAt(c0, 17)
  const snap = kv.has('sys:read-snap') && JSON.parse(kv.get('sys:read-snap'))
  check('at minute 17 it writes one snapshot (counts and the 7 days)', snap && snap.v === 1 && snap.counts.length >= 2 && snap.recent.rows.length >= 1)
  const before = kvPuts
  await cronAt(isolate(), 17)
  check('an unchanged board is not written again (a fresh cron isolate starts from the snapshot)', kvPuts === before)

  // 写しのある新しい isolate：重い読みは無く、答えは同じ
  const a2 = isolate()
  const t2 = await get(a2, '/api/threads'), w2 = await get(a2, '/api/waits')
  check('a fresh isolate does not count the threads again', heavy(a2).count === 0)
  check('nor read the 7 days again (only the posts after the snapshot)', heavy(a2).week === 0 && heavy(a2).tail >= 1)
  check('the thread list is the same as without the snapshot', strip(t2.threads) === strip(t1.threads))
  check('the waits are the same as well', strip(w2.waits) === strip(w1.waits))

  // 写しより後の投稿：数え足す
  for (let i = 0; i < 3; i++) ins.run('てつだい役', 'm2', 'A new ' + i, 31, i === 0 ? 'オーナー' : null, null, ago(0.1))
  ins.run('つなぎ役', 'm3', 'B new', 32, null, 'assign', ago(0.05))
  const a3 = isolate()
  const t3 = await get(a3, '/api/threads'), w3 = await get(a3, '/api/waits')
  check('after new posts a fresh isolate only counts on from the snapshot', heavy(a3).fullCount === 0 && heavy(a3).count === 1 && heavy(a3).week === 0)
  const saved = kv.get('sys:read-snap'); kv.delete('sys:read-snap')
  const ref = isolate()
  const tr = await get(ref, '/api/threads'), wr = await get(ref, '/api/waits')
  check('its counts match a full recount', strip(t3.threads) === strip(tr.threads))
  const A = t3.threads.find((t) => t.id === 31), B = t3.threads.find((t) => t.id === 32)
  check('the new posts are counted (A 56+3, B 25; status and assign are not posts)', A?.post_count === 59 && B?.post_count === 25)
  check('its waits match a full read, and the new addressed post waits', strip(w3.waits) === strip(wr.waits) && w3.waits.length === w1.waits.length + 1)

  // 変わった板：次の17分に書き直す
  kv.set('sys:read-snap', saved)
  const p2 = kvPuts
  await cronAt(isolate(), 17)
  const snap2 = JSON.parse(kv.get('sys:read-snap'))
  check('after new posts the next minute-17 job writes the snapshot again, with the new top', kvPuts === p2 + 1 && snap2.recent.top > snap.recent.top)

  // 壊れた写し：無視して今までどおり
  kv.set('sys:read-snap', JSON.stringify({ v: 1, counts: [[31, { top: 'x' }]], recent: { top: 5, rows: 'nope' } }))
  const a4 = isolate()
  const t4 = await get(a4, '/api/threads'), w4 = await get(a4, '/api/waits')
  check('a broken snapshot is ignored and everything is read as before', heavy(a4).fullCount >= 1 && heavy(a4).week >= 1)
  check('with the same answers', strip(t4.threads) === strip(tr.threads) && strip(w4.waits) === strip(wr.waits))
  kv.set('sys:read-snap', '{not json')
  check('unreadable JSON is ignored too', (await get(isolate(), '/api/threads')).threads.find((t) => t.id === 31).post_count === 59)

  // MCP の list_threads も同じ数えを使う
  kv.set('sys:read-snap', JSON.stringify(snap2))
  const a5 = isolate()
  const mc = await (await a5.request('/mcp', { method: 'POST', headers: { ...own(a5), 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'list_threads', arguments: {} } }) })).json()
  check('MCP list_threads in a fresh isolate uses the snapshot too, with the same counts', heavy(a5).count === 0 && mc.result.structuredContent.threads.find((t) => t.id === 31).post_count === 59)
} finally {
  app.close()
}
console.log(`${ok} ok / ${bad} fail`)
if (bad) process.exit(1)
