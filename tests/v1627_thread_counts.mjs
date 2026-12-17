// v16.27: D1's free daily row reads ran out (2026-12-16 17:56 UTC). /api/threads counted every thread's posts on every call
// (THREAD_SELECT's correlated MAX(created_at) and COUNT). It now uses the same per-thread memo as MCP list_threads, and a thread
// that changed is counted only after the post it was counted up to. The answer must stay exactly what the old SQL gave.
import { demo } from './local.mjs'
import assert from 'node:assert/strict'

let ok = 0, bad = 0
const check = (label, cond) => { console.log(cond ? '  ok  ' : '  FAIL', label); cond ? ok++ : bad++ }
const { env, db, request, close } = await demo()
try {
  const owner = { 'x-board-key': env.BOARD_KEY }
  const api = async (path, body) => {
    const r = await request(path, { headers: { ...owner, 'content-type': 'application/json' }, ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}) })
    const json = await r.json()
    assert.ok(r.ok, JSON.stringify(json))
    return json
  }
  const board = db.prepare('SELECT board_id FROM threads ORDER BY id LIMIT 1').get().board_id
  const OLD = `SELECT t.id, (SELECT MAX(id) FROM posts p WHERE p.board_id = t.board_id AND p.thread_id = t.id) AS last_post_id,
    (SELECT MAX(created_at) FROM posts p WHERE p.board_id = t.board_id AND p.thread_id = t.id) AS last_post_at,
    (SELECT COUNT(*) FROM posts p WHERE p.board_id = t.board_id AND p.thread_id = t.id AND p.kind IS NOT 'assign' AND p.kind IS NOT 'status') AS post_count
    FROM threads t WHERE t.board_id = ? ORDER BY (t.status = 'done'), COALESCE(last_post_at, t.updated_at) DESC, t.id DESC LIMIT 200`
  const same = (label) => {
    return api('/api/threads').then(({ threads }) => {
      const old = db.prepare(OLD).all(board)
      const got = threads.map(t => ({ id: t.id, last_post_id: t.last_post_id ?? null, last_post_at: t.last_post_at ?? null, post_count: t.post_count }))
      const want = old.map(t => ({ id: t.id, last_post_id: t.last_post_id ?? null, last_post_at: t.last_post_at ?? null, post_count: t.post_count }))
      check(label, JSON.stringify(got) === JSON.stringify(want) || (console.log(JSON.stringify(got), '\n', JSON.stringify(want)), false))
      return threads
    })
  }
  const first = await same('first call: counts, last post and order match the old SQL')
  check('there are threads to compare', first.length >= 2)
  const [a, b] = first.map(t => t.id)
  await same('second call (from the memo) still matches')
  // a busy thread gets more posts, including assign / status posts that are not counted
  await api('/api/posts', { body: '足すよ1', thread_id: a })
  await api('/api/posts', { body: '足すよ2', thread_id: a })
  const top = db.prepare('SELECT MAX(id) n FROM posts').get().n
  db.prepare("INSERT INTO posts (board_id, author, author_key, thread_id, body, kind, created_at) VALUES (?, 'オーナー', 'boardowner', ?, '状態', 'status', '2099-01-01T00:00:00Z')").run(board, a)
  db.prepare("INSERT INTO posts (board_id, author, author_key, thread_id, body, kind) VALUES (?, 'オーナー', 'boardowner', ?, '担当', 'assign')").run(board, b)
  check('the extra posts went in', db.prepare('SELECT MAX(id) n FROM posts').get().n === top + 2)
  await same('after new posts (counted only from where it stopped): matches')
  await api('/api/posts', { body: 'もうひとつ', thread_id: b })
  const t2 = await same('after one more post in another thread: matches')
  check('the thread with the status post moved to the front by its time', t2[0].id === a || t2.find(t => t.id === a).status === 'done')
  // a thread with no posts yet
  const { thread } = await api('/api/threads', { title: '空のスレッド' })
  const t3 = await same('a new thread with no posts: matches')
  const empty = t3.find(t => t.id === thread.id)
  check('the empty thread has 0 posts and no last post', empty && empty.post_count === 0 && !empty.last_post_id && !empty.last_post_at)
} finally { await close?.() }
console.log(`v1627_thread_counts: ${ok} ok, ${bad} failed`)
process.exit(bad ? 1 : 0)
