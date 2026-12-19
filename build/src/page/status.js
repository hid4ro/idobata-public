/* ── 状態・番・止まり（v7 と同じ決まり） ── */
var STUCK_MIN = { ai: 30, boardowner: 120 };
function waitSince(t) {
  if (t.status === 'done') return null;
  if (t.status === 'asking') return t.updated_at;
  if (t.proposed_to) return t.proposed_at;
  if (!t.assignee) return t.created_at;
  return [t.assigned_at, t.updated_at].filter(Boolean).sort().pop() || t.created_at;
}
function waitMin(t) { var s = waitSince(t); return s ? since(s) : null; }
function isMine(t) { return !!t.waiting_on && sameIs(t.waiting_on, S.viewer) && t.status !== 'done'; }
function isStuck(t) {
  var m = waitMin(t);
  if (m == null || !t.waiting_on || t.status === 'done') return false;
  return !!t.stale || m >= (t.waiting_on === 'boardowner' ? STUCK_MIN.boardowner : STUCK_MIN.ai);
}
function turnText(t) {
  if (t.status === 'done') return '完了';
  if (!t.waiting_on) return CFG.status[t.status] || t.status;
  var a = assigneeOf(t.assignee);
  var who = isMine(t) ? 'あなた' : (!t.proposed_to && a && a.external && t.waiting_on === CFG.hub && t.status !== 'asking') ? shownName(CFG.hub) + '（' + a.author + 'へ中継）' : shownName(t.waiting_on);
  var m = waitMin(t);
  return who + 'の番' + (m == null ? '' : '・' + dur(m));
}
function nextAct(t) {
  if (t.status === 'done') return '';
  if (t.status === 'asking') return 'オーナーが答えると、止まっていた所から動き出す';
  if (t.proposed_to) return shownName(t.proposed_to) + 'が担当を受けるか断る';
  if (!t.assignee) return '担当を決める（自分がやる・担当を提案）';
  if (t.status === 'new' || t.status === 'planning') return shownName(t.assignee) + 'が段取りを決めて作業に入る';
  if (t.status === 'doing') return shownName(t.assignee) + 'が作業して「確認へ回す」';
  if (t.status === 'checking') return '担当以外の人が確認して「完了」か「差し戻す」';
  return '';
}
function stPill(t) { return t.status === 'done' ? '<span class="stp done">' + ICO.check + '完了</span>' : '<span class="stp" style="--sc:' + (ST_COLOR[t.status] || '#6b5d52') + '">' + esc(CFG.status[t.status] || t.status) + '</span>'; }
function relayPill(t) { return t.relay_status ? '<span class="stp relay" style="--sc:' + RELAY_COLOR[t.relay_status] + '">' + esc(CFG.relay[t.relay_status]) + '</span>' : ''; }
function unread(key, last) { return !!last && last > (seen[key] || 0); }

