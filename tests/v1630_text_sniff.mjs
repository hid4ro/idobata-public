// v16.30 (#1672): a text attachment longer than 4096 bytes was marked application/octet-stream when a Japanese
// character sat across the cut. The check read the first 4096 bytes minus 4 as UTF-8, and a 3-byte character
// could still be cut in the middle. Now the cut steps back to the start of the last whole character.
import { demo } from './local.mjs'
import assert from 'node:assert/strict'

let ok = 0, bad = 0
const check = (label, cond) => { console.log(cond ? '  ok  ' : '  FAIL', label); cond ? ok++ : bad++ }
const { env, request, close } = await demo()
try {
  const owner = { 'x-board-key': env.BOARD_KEY }
  const upload = async (name, bytes) => {
    const r = await request('/api/files', { method: 'POST', headers: { ...owner, 'content-type': 'application/octet-stream', 'x-file-name': name }, body: bytes })
    const json = await r.json()
    assert.equal(r.status, 201, JSON.stringify(json))
    return json.file.content_type
  }
  // Every place a 3-byte character (あ) and a 4-byte one (🍙) can fall across byte 4092 and byte 4096.
  for (const [ch, size] of [['あ', 3], ['🍙', 4]]) {
    for (let k = 0; k < size * 2; k++) {
      const buf = Buffer.from('a'.repeat(k) + ch.repeat(3000))
      check(`${size}-byte characters shifted by ${k}: text/plain`, await upload('t' + k + '.txt', buf) === 'text/plain')
    }
  }
  check('a .md file across the cut is text/markdown', await upload('m.md', Buffer.from('#' + 'い'.repeat(3000))) === 'text/markdown')
  check('a short Japanese text is text/plain', await upload('s.txt', Buffer.from('こんにちは')) === 'text/plain')
  // Broken UTF-8 well inside the first 4096 bytes is still not text.
  const broken = Buffer.concat([Buffer.from('a'.repeat(100)), Buffer.from([0xe3, 0x41]), Buffer.from('b'.repeat(6000))])
  check('broken UTF-8 near the start stays application/octet-stream', await upload('b.txt', broken) === 'application/octet-stream')
  // A lone lead byte right before the cut that is not followed by continuation bytes is broken too.
  const lone = Buffer.concat([Buffer.from('a'.repeat(4000)), Buffer.from([0xe3, 0x41, 0x41]), Buffer.from('b'.repeat(3000))])
  check('a broken character before the cut stays application/octet-stream', await upload('c.txt', lone) === 'application/octet-stream')
  check('a NUL byte stays application/octet-stream', await upload('n.txt', Buffer.concat([Buffer.from('abc'), Buffer.from([0]), Buffer.from('d'.repeat(5000))])) === 'application/octet-stream')
} finally { close?.() }
console.log(`v1630_text_sniff: ${ok} ok, ${bad} failed`)
process.exit(bad ? 1 : 0)
