// v16.49（v16.48 の実地確認で MCP の create_thread が 500。ポートフォリオ係、2026-12-23）：
// 本番の D1 は LIKE・GLOB の型が長いと「LIKE or GLOB pattern too complex」で断る（日本語の題名はすぐ超える）。
// 手元の SQLite はこの上限が無いので、試験では通っていた。呼び直しの見張りの題名の比べを JS に移した。
// ここでは、(1) 型を ? で渡す LIKE・GLOB がソースに無いこと、(2) 本番で落ちた引数そのままで通ること、(3) 80 字近い題名の「（2）」も見張れることを確かめる。
import { demo } from './local.mjs'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

let ok = 0, bad = 0
const check = (m, c) => { if (c) { ok++; console.log('  ok  ', m) } else { bad++; console.log('  FAIL', m) } }

// (1) ソースの見回り：LIKE / GLOB の右側に、値を ? で渡したり || でつないだりしない（D1 の型の長さの上限に当たる）
const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'build')
const files = []
const walk = (d) => { for (const n of readdirSync(d)) { if (n === 'node_modules' || n === 'fontcache') continue; const p = join(d, n); if (statSync(p).isDirectory()) walk(p); else if (/\.(js|cjs|mjs)$/.test(n)) files.push(p) } }
walk(root)
const hits = files.flatMap((f) => readFileSync(f, 'utf8').split('\n').map((l, i) => [f, i + 1, l])).filter(([, , l]) => /\b(LIKE|GLOB)\s*(\?|'[^']*'\s*\|\||\w+\s*\|\|)/i.test(l))
check('no LIKE / GLOB takes a bound or built pattern (' + files.length + ' files)', hits.length === 0)
for (const [f, n, l] of hits) console.log('    ', f.slice(root.length + 1) + ':' + n, l.trim().slice(0, 120))

const { env, request, close } = await demo()
try {
  const owner = { 'x-board-key': env.BOARD_KEY }
  const call = async (path, h, body) => { const r = await request(path, { method: body ? 'POST' : 'GET', headers: { ...h, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) }); return { status: r.status, json: await r.json().catch(() => null) } }
  const api = async (path, h, body) => { const r = await call(path, h, body); assert.ok(r.status < 300, path + ' ' + r.status + ' ' + JSON.stringify(r.json)); return r.json }
  const tool = async (h, name, args) => (await call('/mcp', h, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })).json.result
  const m = await api('/api/members', owner, { name: 'そうだん先生MCP確認', tier: 'resident', connect: 'direct' })
  const kur = { authorization: 'Bearer ' + m.key }, key = 'm' + m.member.id

  // (2) 本番で 500 になった引数そのまま（担当は自分の席）
  const title = '【確認用】MCPの宛先と重複防止テスト（v16.48）'
  const args = { title, body: 'ポートフォリオ係の新しい部屋から、v16.48 の確認用に立てたよ♡ この最初の投稿は宛先つき。つなぎ役、待ちが立ったのを見たら済みの印か返信で閉じてね♡', addressed_to: ['tsunagi'], assignee: key }
  const r1 = await tool(kur, 'create_thread', args)
  const a1 = r1 && !r1.isError && r1.structuredContent
  check('the exact arguments that failed in production now make the thread', !!a1 && a1.thread.title === title && a1.thread.assignee === key && a1.post.addressed_to === 'つなぎ役')
  const waits = (await api('/api/waits', owner)).waits
  check('and the board waits for つなぎ役 on its first post', !!a1 && waits.some((w) => w.ref.post_id === a1.post.id && w.waiting_for.keyId === 'tsunagi'))
  const a2 = (await tool(kur, 'create_thread', args)).structuredContent
  check('calling again returns the same thread and its first post', a2.reused === true && a2.thread.id === a1.thread.id && a2.post && a2.post.id === a1.post.id)

  // (3) 80 字近い題名：「（2）」を足すと後ろが削られる。それでも同じ人の呼び直しは見張れる
  const long = '長い題名'.repeat(19) + 'おわり'   // 79 字
  await api('/api/threads', owner, { title: long })
  const l1 = (await tool(kur, 'create_thread', { title: long })).structuredContent
  check('a long title taken by someone else gets a trimmed （2）', !l1.reused && l1.thread.title.endsWith('（2）') && [...l1.thread.title].length <= 80 && l1.thread.title !== long)
  const l2 = (await tool(kur, 'create_thread', { title: long })).structuredContent
  check('and the same caller retrying gets that thread back', l2.reused === true && l2.thread.id === l1.thread.id)
} finally {
  await close()
}
console.log(`${ok} ok / ${bad} fail`)
if (bad) process.exit(1)
