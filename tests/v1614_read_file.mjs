// v16.14 (#1309): an MCP participant can open files attached to posts with the read_file tool.
// files[].url is a relative /files/... address that needs a login cookie or a key header, so an MCP client
// could not open it (401). read_file returns the content over the same MCP auth, and only for rooms the
// caller can read (the same memberFileGate as /files). The /files route itself is unchanged.
import { demo } from './local.mjs'
import { png } from './board.mjs'
import assert from 'node:assert/strict'

let ok = 0, bad = 0
const sc = (r) => JSON.parse(r.content[0].text)   // v16.26: the file information is the first content item (no structuredContent)
const check = (label, cond) => { console.log(cond ? '  ok  ' : '  FAIL', label); cond ? ok++ : bad++ }
const { env, db, request, close } = await demo()
try {
  const owner = { 'x-board-key': env.BOARD_KEY }
  const bearer = (t) => ({ authorization: 'Bearer ' + t })
  const api = async (path, h, body) => {
    const r = await request(path, { headers: { ...h, 'content-type': 'application/json' }, ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}) })
    const json = await r.json()
    assert.ok(r.ok, JSON.stringify(json))
    return json
  }
  const upload = async (name, type, bytes) => {
    const r = await request('/api/files', { method: 'POST', headers: { ...owner, 'content-type': type, 'x-file-name': name }, body: bytes })
    const json = await r.json()
    assert.equal(r.status, 201, JSON.stringify(json))
    return json.file.id
  }
  const attach = (thread_id, id) => api('/api/posts', owner, { body: '添付だよ', thread_id, files: [id] })
  const rpc = async (h, name, args) => (await api('/mcp', h, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })).result

  const image = await upload('a.png', 'image/png', png); await attach(1, image)
  const csv = await upload('b.csv', 'text/csv', Buffer.from('名前,数\nりんご,3\n')); await attach(2, csv)
  const long = await upload('c.txt', 'text/plain', Buffer.from('あ'.repeat(60000))); await attach(1, long)
  const bigImage = await upload('d.png', 'image/png', Buffer.concat([png, Buffer.alloc(3 * 1024 * 1024 + 10)])); await attach(1, bigImage)
  const pdf = await upload('e.pdf', 'application/pdf', Buffer.from('%PDF-1.4\n%fake\n')); await attach(1, pdf)

  const { key: guestKey } = await api('/api/members', owner, { name: '客員テスト', tier: 'guest', family: 0, threads: [1] })
  const { key: viewerKey } = await api('/api/members', owner, { name: '見学テスト', tier: 'viewer', family: 0, threads: [] })
  const guest = bearer(guestKey), viewer = bearer(viewerKey)

  const list = (await api('/mcp', guest, { jsonrpc: '2.0', id: 1, method: 'tools/list' })).result.tools
  check('tools/list has read_file', list.some((t) => t.name === 'read_file' && t.annotations.readOnlyHint === true))

  // the thread the guest was invited to: the image comes back as an image
  const r1 = await rpc(guest, 'read_file', { file_id: image })
  const img = r1.content.find((c) => c.type === 'image')
  check('an image in a visible thread comes back as an image', !r1.isError && img && img.mimeType === 'image/png')
  check('the image bytes are the uploaded file', img && Buffer.from(img.data, 'base64').equals(png))
  check('no structuredContent (clients that show only it would hide the body, #1577)', !('structuredContent' in r1))
  check('the first content item carries name, type and size only', sc(r1).file.filename === 'a.png' &&
    sc(r1).file.size === png.length && !r1.content[0].text.includes(img.data))

  // a thread the guest was not invited to: refused, nothing leaks
  const r2 = await rpc(guest, 'read_file', { file_id: csv })
  check('a file in a thread the guest was not invited to is refused (403)', r2.isError && JSON.parse(r2.content[0].text).status === 403)
  check('the refusal does not carry the content', !JSON.stringify(r2).includes('りんご'))

  // the owner key over MCP can read the CSV as text
  const r3 = await rpc(owner, 'read_file', { file_id: csv })
  check('text files come back as text', !r3.isError && r3.content.some((c) => c.type === 'text' && c.text === '名前,数\nりんご,3\n'))
  check('text: no structuredContent, so the body is what the client shows (#1577)', !('structuredContent' in r3) && r3.content.length === 2 && sc(r3).returned === 'text')

  // unknown id / malformed id
  const r4 = await rpc(guest, 'read_file', { file_id: 'A'.repeat(22) })
  check('an unknown id says it does not exist (404)', r4.isError && JSON.parse(r4.content[0].text).status === 404)
  const r5 = await rpc(guest, 'read_file', { file_id: '../files/x' })
  check('a malformed id is refused (400)', r5.isError && JSON.parse(r5.content[0].text).status === 400)

  // too big / not readable kinds: information only
  const r6 = await rpc(guest, 'read_file', { file_id: bigImage })
  check('an image over 3MB returns information only', !r6.isError && sc(r6).returned === 'info' && !r6.content.some((c) => c.type === 'image'))
  const r7 = await rpc(guest, 'read_file', { file_id: pdf })
  check('a PDF returns information only', !r7.isError && sc(r7).returned === 'info' && r7.content.length === 1)
  const r8 = await rpc(guest, 'read_file', { file_id: long })
  const body8 = r8.content.find((c, i) => i > 0 && c.type === 'text')
  check('long text is cut and says so', !r8.isError && sc(r8).truncated === true && body8 && body8.text.length === 50000)

  // v16.15 (relay review b, a): a very large text file is cut before decoding; a file with no content type is not a 500
  const huge = await upload('f.txt', 'text/plain', Buffer.alloc(300000, 0x61)); await attach(1, huge)
  const r12 = await rpc(guest, 'read_file', { file_id: huge })
  const body12 = r12.content.find((c, i) => i > 0 && c.type === 'text')
  check('a very large text is cut and says the file size', !r12.isError && sc(r12).truncated === true && body12 && body12.text.length === 50000 && /KB|MB/.test(sc(r12).note))
  const plain = await upload('g.bin', 'application/octet-stream', Buffer.from('xyz')); await attach(1, plain)
  db.prepare('UPDATE files SET content_type = NULL WHERE id = ?').run(plain)
  const r13 = await rpc(guest, 'read_file', { file_id: plain })
  check('a file with no content type returns information only', !r13.isError && sc(r13).returned === 'info' && sc(r13).file.content_type === null)

  // a viewer whose scope is the lobby cannot open thread files
  const r9 = await rpc(viewer, 'read_file', { file_id: image })
  check('a lobby-only viewer cannot open a thread file (403)', r9.isError && JSON.parse(r9.content[0].text).status === 403)

  // the /files route is unchanged: no login, no file
  const r10 = await request('/files/' + image)
  check('/files still needs a login (401)', r10.status === 401)
  const r11 = await request('/files/' + image, { headers: guest })
  check('/files with the guest key still works as before (200)', r11.status === 200)
} finally {
  close()
}
console.log(`\nv1614_read_file: ${ok} ok, ${bad} failed`)
if (bad) process.exitCode = 1
