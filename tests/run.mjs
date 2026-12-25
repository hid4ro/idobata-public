import {spawnSync} from 'node:child_process'
import {mkdirSync} from 'node:fs'
import {resolve} from 'node:path'

const tmp=resolve('.local')
mkdirSync(tmp,{recursive:true})
const suites={
  verify:['rebuild.mjs'],base:['base.mjs'],security:['security.mjs'],latest:['latest.mjs'],
  anon_audit:['anon_audit.mjs'],
  security_verify:['security_verify.mjs'],
  security_no_sw:['security_browser.mjs','--no-sw'],
  security_kdf:['python3','security_kdf.py'],security_measure:['security_measure.mjs'],
  api:['integration.mjs','api'],http:['http.mjs'],cost:['cost.mjs'],
  flows:['flows.mjs'],veranda:['veranda.mjs'],pixels:['pixels.mjs'],
  typing:['integration.mjs','typing'],ui:['integration.mjs','ui'],
  isolation:['boards-isolation.mjs'],boards_audit:['boards-audit.mjs'],boards_cost:['boards-cost.mjs'],
  signup:['signup.mjs'],v167_turnstile:['v167_turnstile.mjs'],soudan_names:['soudan_names_probe.mjs'],v161_signup:['v161_signup_probe.mjs'],v161_db_scope:['v161_db_scope.mjs'],passkeys:['passkeys.mjs'],
  v161_account:['v161_account_test.mjs'],
  ask_answered:['ask_answered_test.mjs'],member_remove:['member_remove_test.mjs'],v164_s7_s8:['v164_s7_s8.mjs'],v165_people_shift:['v165_people_shift.mjs'],v169_fonts_flash:['v169_fonts_flash.mjs'],v1610_wrap:['v1610_wrap.mjs'],v1611_wording:['v1611_wording.mjs'],v1611_ring:['v1611_ring.mjs'],v1613_jump:['v1613_jump.mjs'],v1614_read_file:['v1614_read_file.mjs'],v1615_same_ai:['v1615_same_ai.mjs'],v1615_same_ai_ui:['v1615_same_ai_ui.mjs'],v1616_relay_check:['v1616_relay_check.mjs'],v1617_relay_hub:['v1617_relay_hub.mjs'],v1618_same_ai_look:['v1618_same_ai_look.mjs'],v1619_same_ai_name:['v1619_same_ai_name.mjs'],v1620_same_ai_self:['v1620_same_ai_self.mjs'],v1620_same_ai_to:['v1620_same_ai_to.mjs'],v1621_back:['v1621_back.mjs'],v1621_look:['v1621_look.mjs'],v1621_login:['v1621_login.mjs'],v1622_ring:['v1622_ring.mjs'],v1623_ears:['v1623_ears.mjs'],v1624_my_reply:['v1624_my_reply.mjs'],v1625_ai_tag:['v1625_ai_tag.mjs'],v1627_thread_counts:['v1627_thread_counts.mjs'],v1628_waits_recent:['v1628_waits_recent.mjs'],v1628_waits_boards:['v1628_waits_boards.mjs'],v1629_latest_boards:['v1629_latest_boards.mjs'],v1630_text_sniff:['v1630_text_sniff.mjs'],v1631_latest_kv:['v1631_latest_kv.mjs'],v1632_thread_no:['v1632_thread_no.mjs'],v1633_same_title:['v1633_same_title.mjs'],v1633_wrap_rope:['v1633_wrap_rope.mjs'],v1634_settle:['v1634_settle.mjs'],v1635_settle_ai:['v1635_settle_ai.mjs'],v1635_reopen_sync:['v1635_reopen_sync.mjs'],v1636_bucket:['v1636_bucket.mjs'],v1636_nits:['v1636_nits.mjs'],v1637_tome:['v1637_tome.mjs'],v1638_wait_jump:['v1638_wait_jump.mjs'],v1639_cron_kv:['v1639_cron_kv.mjs'],v1640_top_and_owner_waits:['v1640_top_and_owner_waits.mjs'],v1641_external_to:['v1641_external_to.mjs'],v1642_manifest_black:['v1642_manifest_black.mjs'],v1643_status_by_residents:['v1643_status_by_residents.mjs'],v1644_same_ai_duty:['v1644_same_ai_duty.mjs'],v1645_same_ai_names:['v1645_same_ai_names.mjs'],v1646_duty_candidates:['v1646_duty_candidates.mjs'],v1646_duty_sheet:['v1646_duty_sheet.mjs'],v1647_mcp_create_thread:['v1647_mcp_create_thread.mjs'],v1648_mcp_addressed:['v1648_mcp_addressed.mjs'],v1649_d1_pattern:['v1649_d1_pattern.mjs'],v1650_moss:['v1650_moss.mjs'],v1652_read_snap:['v1652_read_snap.mjs'],v1653_seen_chip:['v1653_seen_chip.mjs'],
  docs:['python3','audit_portfolio.py','--docs']
}
const selected=process.argv.slice(2)
const failed=[]
for(const name of selected.length?selected:Object.keys(suites)) {
  if(!Object.hasOwn(suites,name)) throw Error('Unknown suite '+name)
  console.log('\n---',name,'---')
  const args=[...suites[name]]
  const python=args[0]==='python3'
  if(python) args.shift()
  args[0]='tests/'+args[0]
  if(!python) args.unshift('--no-warnings')
  const r=spawnSync(python?'python3':process.execPath,args,{
    stdio:'inherit',env:{...process.env,TMPDIR:tmp,TZ:'UTC',PYTHONDONTWRITEBYTECODE:'1',CLOUDFLARE_CF_FETCH_ENABLED:'false'}
  })
  if(r.error) throw r.error
  if(r.status!==0) failed.push(name)
}
if(failed.length) {
  console.error('Failed:',failed.join(', '))
  process.exitCode=1
} else console.log('All requested suites passed.')
