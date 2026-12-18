// v16.39 (#1948, sub3926): the per-minute scheduled job's marker (sys:cron-marker) was written to KV almost every
// active minute, which used up most of KV's free 1,000 writes a day. It now passes from minute to minute in memory /
// Cache API and writes a KV copy at most once an hour. A fresh isolate with no memory still picks up the KV copy,
// and an old copy never sends twice: mail is guarded by posts.notified_at, push by the notify_prefs claim.
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { demo } from './local.mjs'

let ok = 0, bad = 0
const check = (label, cond) => { console.log(cond ? '  ok  ' : '  FAIL', label); cond ? ok++ : bad++ }

const realNow = Date.now
let skew = 0
Date.now = () => realNow() + skew

const { env, kv, request, worker, ctx, flush, close } = await demo()
const ops = { get: 0, put: 0 }
const get = env.FILES.get, put = env.FILES.put
env.FILES.get = async (k, ...rest) => { if (k.includes('cron-marker')) ops.get++; return get(k, ...rest) }
env.FILES.put = async (k, ...rest) => { if (k.includes('cron-marker')) ops.put++; return put(k, ...rest) }
let minute = 1
const cronWith = async (w) => { await w.default.scheduled({ scheduledTime: Date.UTC(2026, 11, 18, 1, minute++ % 60) }, env, ctx); await flush() }
const cron = async () => cronWith(await worker)
try {
  env.VAPID_PUBLIC_KEY = env.VAPID_PRIVATE_KEY = 'fixture'
  const owner = { 'x-board-key': env.BOARD_KEY, 'content-type': 'application/json' }
  const post = async (body) => (await (await request('/api/posts', { method: 'POST', headers: owner, body: JSON.stringify({ body }) })).json()).post.id

  await cron()
  check('the first run has no copy anywhere, so it reads KV once and writes the first copy', ops.get === 1 && ops.put === 1 && kv.has('sys:cron-marker'))
  const first = JSON.parse(kv.get('sys:cron-marker'))
  check('the KV copy carries when it was written (kv_at)', typeof first.kv_at === 'number' && Math.abs(first.kv_at - Date.now()) < 60000)

  ops.get = ops.put = 0
  for (let i = 0; i < 5; i++) { await post('CronKv' + i); skew += 60000; await cron() }
  check('5 active minutes (a post before each run) write nothing to KV', ops.put === 0)
  check('and read nothing from KV: the marker comes from memory', ops.get === 0)

  ops.get = ops.put = 0
  skew += 11 * 60000
  await cron()
  check('the 10-minute push re-check after a quiet spell still writes nothing to KV inside the hour', ops.put === 0)

  ops.get = ops.put = 0
  skew += 50 * 60000
  await post('CronKvHour')
  await cron()
  const hourly = JSON.parse(kv.get('sys:cron-marker'))
  check('an hour after the last copy, the next change writes one new copy', ops.put === 1 && hourly.kv_at > first.kv_at)
  // A fresh isolate that starts right after a copy was written: nothing changes, so it never saves.
  // It must still keep the copy it read in memory instead of reading KV every minute (relay review 3).
  {
    const root = join(dirname(fileURLToPath(import.meta.url)), '..')
    const quiet = await import('data:text/javascript;base64,' + Buffer.from(readFileSync(join(root, 'worker.js'), 'utf8')).toString('base64') + '#quiet-isolate')
    ops.get = ops.put = 0
    await cronWith(quiet)
    const once = ops.get
    await cronWith(quiet); await cronWith(quiet)
    check('a quiet fresh isolate reads the KV copy once, then keeps it in memory (no KV read the next 2 minutes, no write)', once === 1 && ops.get === 1 && ops.put === 0)
  }
  ops.get = ops.put = 0
  await post('CronKvAfter')
  await cron()
  check('the minute after that writes nothing again', ops.put === 0)

  // A fresh isolate: same Worker code, new module instance, so no memory.
  const root = join(dirname(fileURLToPath(import.meta.url)), '..')
  const code = readFileSync(join(root, 'worker.js'), 'utf8')
  const fresh = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64') + '#fresh-isolate')
  ops.get = ops.put = 0
  await cronWith(fresh)
  check('a fresh isolate with no memory reads the KV copy once', ops.get === 1)
  check('and, the copy being under an hour old, does not write it again', ops.put === 0)
  ops.get = 0
  await cronWith(fresh)
  check('its next minute reads from its own memory, not KV', ops.get === 0)
} finally {
  Date.now = realNow
  await close()
}
console.log(`v16.39 cron marker KV: ${ok} ok, ${bad} failed`)
if (bad) process.exit(1)
