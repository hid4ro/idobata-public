// Use the pinned local package, NODE_PATH, or an existing offline npx cache.
const { join } = require('node:path')
const { homedir } = require('node:os')
const { readdirSync, existsSync } = require('node:fs')
const version = require('../package.json').devDependencies.miniflare
const cache = join(homedir(), '.npm', '_npx')
const packages = ['miniflare']
if (existsSync(cache)) {
  for (const dir of readdirSync(cache).sort()) packages.push(join(cache, dir, 'node_modules', 'miniflare'))
}
const pkg = packages.find(name => {
  try { return require(name + '/package.json').version === version } catch { return false }
})
if (!pkg) throw Error('Local tests require miniflare@' + version)
module.exports = require(pkg)
