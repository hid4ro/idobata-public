// Capture actual inputs in first-read order, including the script itself.
// Generate a candidate manifest only on explicit request. No Worker is written.
const fs = require('node:fs')
const path = require('node:path')
const { createHash } = require('node:crypto')
const read = fs.readFileSync
const seen = new Set()
fs.readFileSync = (file, ...args) => {
  if (path.dirname(file).startsWith(__dirname) && !seen.has(file)) {
    seen.add(file)
    const digest = createHash('sha256').update(read(file)).digest('hex')
    process.stdout.write(digest + '  build/' + path.relative(__dirname, file).split(path.sep).join('/') + '\n')
  }
  return read(file, ...args)
}
fs.writeFileSync = () => {}
console.log = () => {}
require('./build.js')
const parts = JSON.parse(read(path.join(__dirname, 'server-parts.json'), 'utf8'))
const files = [...seen].map(file => path.relative(__dirname, file).split(path.sep).join('/'))
const server = files.filter(file => file.startsWith('server/') || file === 'waits.js')
require('node:assert/strict').deepEqual(server, [...parts.head, ...parts.waits, ...parts.end, ...parts.shared])

const page = JSON.parse(read(path.join(__dirname, 'page-parts.json'), 'utf8'))
const screen = files.filter(file => file.startsWith('src/') && !/^src\/(login\.|offline\.|consent\.)/.test(file))
require('node:assert/strict').deepEqual(screen, [
  ...page.css, 'src/public.css', ...page.body, ...page.page, 'src/guides.js', ...page.public, 'src/handfont.js', ...page.account
])
