// v16.15 (#1296 part 1), the page: a post from a grouped route shows the primary's name with a small route tag,
// and the owner's 参加者 sheet lists the groups, can swap the primary, remove a group and add one.
import { browserFixture, chromium } from './browser.mjs'

let ok = 0, bad = 0
const check = (label, cond) => { console.log(cond ? '  ok  ' : '  FAIL', label); cond ? ok++ : bad++ }
const browser = await chromium.launch()
try {
  const f = await browserFixture(browser, 'private', true)
  const { page, app } = f
  page.on('dialog', (d) => d.accept())
  // ChatGPT (m3) is the same AI as Claude (m2) in this fixture: group it, and give m3 a post in T1
  app.db.prepare("INSERT INTO same_ai (route_key, primary_key, created_by) VALUES ('m3', 'm2', 'boardowner')").run()
  const pid = app.db.prepare("INSERT INTO posts (author, body, author_key, thread_id) VALUES ('ChatGPT', '別の経路から', 'm3', 1) RETURNING id").get().id
  await f.home()
  await page.waitForFunction(() => !loading && S.viewer)
  check('the page knows the group', await page.evaluate(() => !!(S.sameAi && S.sameAi.m3 && S.sameAi.m3.primary === 'm2')))
  await page.evaluate(() => goTo('T1', {}))
  await page.waitForFunction((id) => !loading && !!document.getElementById('m' + id), pid)
  const msg = await page.evaluate((id) => {
    const el = document.getElementById('m' + id)
    const tag = el.querySelector('.ttag.route')
    return { text: el.textContent, tag: tag && tag.textContent, title: tag && tag.title }
  }, pid)
  check('the grouped post shows the primary name', msg.text.includes('Claude') && !/ChatGPT(?!から)/.test(msg.text.replace(msg.title || '', '')))
  check('the grouped post carries a small route tag', !!msg.tag && /MCP|直接/.test(msg.tag) && (msg.title || '').includes('ChatGPT'))

  // the owner's sheet
  await page.evaluate(() => openPeople())
  await page.waitForSelector('#people-same .sgrp')
  const sec = await page.evaluate(() => document.getElementById('people-same').textContent)
  check('the sheet lists the group with the primary first', /Claude.*表.*ChatGPT/.test(sec))
  await page.click('#people-same [data-ssw="m3"]')
  await page.waitForFunction(() => PEOPLE.same && PEOPLE.same.groups[0] && PEOPLE.same.groups[0].primary === 'm3')
  check('swap makes the route the primary', await page.evaluate(() => PEOPLE.same.groups[0].routes.join() === 'm2'))
  await page.click('#people-same [data-sdel="m2"]')
  await page.waitForFunction(() => PEOPLE.same && PEOPLE.same.groups.length === 0)
  check('remove empties the groups', app.db.prepare('SELECT COUNT(*) n FROM same_ai').get().n === 0)
  await page.selectOption('#same-route', 'm4'); await page.selectOption('#same-primary', 'm2')
  await page.click('#people-same [data-sadd]')
  await page.waitForFunction(() => PEOPLE.same && PEOPLE.same.groups.length === 1)
  check('add stores the chosen pair', JSON.stringify(app.db.prepare('SELECT route_key, primary_key FROM same_ai').all()) === JSON.stringify([{ route_key: 'm4', primary_key: 'm2' }]))
  await page.screenshot({ path: process.env.SHOT || '.local/tests/v1615-people.png' }).catch(() => {})
  check('no page errors', f.errors.length === 0 || (console.log(f.errors), false))
  await f.close?.()
} finally { await browser.close() }
console.log(`${ok} ok / ${bad} fail`)
process.exit(bad ? 1 : 0)
