// v16.31 (option A, sub3762): board 1's latest marker in KV is no longer written on every post. Posts and thread changes
// only update this isolate's memo and the Cache API. Every 2 minutes the scheduled job compares D1 with KV and writes
// only when they differ. This keeps the KV writes (1,000 a day on the free plan, shared with attachments) to at most
// one every 2 minutes. Boards 2+ no longer use KV at all, so their marker can no longer stay behind.
import { demo } from './local.mjs'
import { setup } from './boards-fixture.mjs'

let ok = 0, bad = 0
const check = (label, cond) => { console.log(cond ? '  ok  ' : '  FAIL', label); cond ? ok++ : bad++ }

// Board 1 alone.
{
  const { env, db, kv, request, worker, ctx, flush, close } = await demo()
  const puts = []
  const put = env.FILES.put
  env.FILES.put = async (k, ...rest) => { if (k.includes('latest-marker')) puts.push(k); return put(k, ...rest) }
  const cron = async (minute) => { await (await worker).default.scheduled({ scheduledTime: Date.UTC(2026, 11, 14, 1, minute) }, env, ctx); await flush() }
  try {
    const owner = { 'x-board-key': env.BOARD_KEY, 'content-type': 'application/json' }
    const latest = async () => (await (await request('/api/latest')).json())
    const post = async (body) => (await (await request('/api/posts', { method: 'POST', headers: owner, body: JSON.stringify({ body }) })).json()).post.id
    const marker = () => JSON.parse(kv.get('sys:latest-marker') ?? 'null')

    const first = await latest()
    check('KV has no marker yet, so the first latest seeds it from D1 (one write)', puts.length === 1 && marker().latest_id === first.latest_id)
    puts.length = 0
    const ids = []
    for (let i = 0; i < 5; i++) ids.push(await post('KVBatch' + i))
    await flush()
    check('5 posts in a row write nothing to KV', puts.length === 0)
    check('the latest on the same isolate shows the newest post #' + ids.at(-1) + ' at once', (await latest()).latest_id === ids.at(-1))
    check('KV still holds the older number until the scheduled job', marker().latest_id === first.latest_id)
    await cron(3)
    check('an odd minute does not touch the KV marker', puts.length === 0 && marker().latest_id === first.latest_id)
    await cron(4)
    check('an even minute writes the newest number once', puts.length === 1 && marker().latest_id === ids.at(-1))
    await cron(6)
    check('the next even minute with nothing new writes nothing', puts.length === 1)

    // A post written straight into D1 (not through the Worker) is picked up by the next even minute.
    const direct = db.prepare("INSERT INTO posts (board_id, author, author_key, body) VALUES (1, 'つなぎ役', 'tsunagi', 'DirectSQL') RETURNING id").get().id
    await cron(8)
    check('a post written straight into D1 (#' + direct + ') reaches KV at the next even minute', puts.length === 2 && marker().latest_id === direct)

    // A thread change alone also reaches KV (its time is part of the marker).
    const before = marker().threads_updated_at
    const t = await (await request('/api/threads', { method: 'POST', headers: owner, body: JSON.stringify({ title: 'KV のスレ' }) })).json()
    await flush()
    check('creating a thread writes nothing to KV', puts.length === 2)
    await cron(10)
    check('the even minute after a thread change writes its time', puts.length === 3 && marker().threads_updated_at && marker().threads_updated_at !== before && t.ok !== false)

    // A broken marker is replaced by the even-minute job.
    kv.set('sys:latest-marker', '{"latest_id":"x"}')
    await cron(12)
    check('a broken marker is rewritten from D1', puts.length === 4 && marker().latest_id === direct)
  } finally { close?.() }
}

// Board 2 and later do not use KV. They answer from D1 (with the 12 s cache cleared on every post), so a marker can never stay behind.
{
  const f = await setup()
  const { kv, db } = f
  try {
    const h2 = await f.ownerFor('LatestKvBoardTwo')
    const board2 = db.prepare("SELECT id FROM boards WHERE owner_kind = 'account' ORDER BY id DESC LIMIT 1").get().id
    const latest2 = async () => (await (await f.call('/api/latest', h2)).json()).latest_id
    check('board ' + board2 + ' with no posts answers 0', !(await latest2()))
    const p2 = (await f.api('/api/posts', h2, { body: 'BoardTwoKv' })).post.id
    check('right after a board ' + board2 + ' post, its latest is #' + p2 + ' (the cache was cleared)', (await latest2()) === p2)
    const p3 = (await f.api('/api/posts', h2, { body: 'BoardTwoKvAgain' })).post.id
    check('a second post (#' + p3 + ') shows at once too', (await latest2()) === p3)
    await f.cron()
    check('board ' + board2 + ' never writes a KV marker, not even from the scheduled job', ![...kv.keys()].some(k => k.startsWith('b' + board2 + ':') && k.includes('latest-marker')))
    check('board 1\'s marker does not take board ' + board2 + '\'s number', JSON.parse(kv.get('sys:latest-marker') ?? '{"latest_id":0}').latest_id !== p3)
  } finally { f.close?.() }
}
console.log(`v1631_latest_kv: ${ok} ok, ${bad} failed`)
process.exit(bad ? 1 : 0)
