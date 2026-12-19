/* ── 掲示板（ホーム）とスレッド一覧 ── */
function threadWaits(t) { return (S.waits || []).filter(function (w) { return w.place && w.place.thread_id === t.id; }).sort(function (a, b) { return Date.parse(a.since) - Date.parse(b.since); }); }
function compactWait(t) {
  var ws = threadWaits(t);
  if (!ws.length) return '';
  var w = ws[0], m = since(w.since), mine = ws.some(function (x) { return sameIs(x.waiting_for.keyId, S.viewer); });
  return '<span class="tw' + (mine ? ' mine' : '') + '">' + av(w.waiter.keyId, 20, w.waiter.name) + esc(w.waiter.name) + ICO.arr + av(w.waiting_for.keyId, 20, w.waiting_for.name) +
    esc(waitForText(w)) + ' ' + esc(w.short) + (m == null ? '' : '・' + dur(m)) + (ws.length > 1 ? '　ほか' + (ws.length - 1) + '件' : '') + '</span>';
}
function sortedOpen() {
  return S.threads.filter(function (t) { return t.status !== 'done'; }).sort(function (x, y) {
    return (isMine(y) - isMine(x)) || (isStuck(y) - isStuck(x)) || ((y.last_post_id || 0) - (x.last_post_id || 0));
  });
}
function renderBoard() {
  var open = sortedOpen();
  var stuck = open.filter(isStuck);
  $('bd-count').innerHTML = '<span class="sr">進行中の札 </span>' + open.length;
  $('bd-stuck').hidden = !stuck.length;
  $('bd-stuck').innerHTML = '<span>止まり ' + stuck.length + '</span>';
  $('bd-stuck').setAttribute('aria-label', '止まっているスレッド ' + stuck.length + '件。押すと、どこで止まっているかがひらくよ');
  var list = open.slice(0, 6);
  $('slips').innerHTML = list.length ? list.map(function (t) {
    var k = t.waiting_on || t.assignee, p = pal(t.assignee || t.waiting_on);
    var n = unread('T' + t.id, t.last_post_id);
    var ws = threadWaits(t).length;
    var aria = t.title + '（' + turnText(t) + (isStuck(t) ? '・止まってる' : '') + (ws ? '・対応待ち ' + ws + '件' : '') + (n ? '・新着あり' : '') + '）';
    return '<li><button type="button" class="slip" data-go="T' + t.id + '" style="--pin:' + p.pin + '" aria-label="' + esc(aria) + '"><i class="pin" aria-hidden="true"></i><span class="st" aria-hidden="true">' + esc(t.title) + '</span>' + GO +
      '<span class="ss' + (isStuck(t) ? ' stuck' : '') + '" aria-hidden="true">' + (k ? av(k, 22) : '') + (isStuck(t) ? '<span class="stk" data-stuck="' + t.id + '">止まってる</span>' : '') + '<span>' + esc(turnText(t)) + '</span></span>' +
      (n ? '<span class="badge" aria-hidden="true">新</span>' : '') + '</button></li>';
  }).join('') : '<li class="board-none">まだスレッドはないよ。「＋ 新しいスレッド」から作れるよ</li>';
}
function trow(t) {
  var a = assigneeOf(t.assignee), n = unread('T' + t.id, t.last_post_id);
  var key = t.assignee || t.waiting_on;
  return '<li><button type="button" class="trow" data-go="T' + t.id + '" style="--pin:' + pal(key).pin + '" aria-current="' + (roomKey() === 'T' + t.id) + '"><i class="pin" aria-hidden="true"></i>' +
    (a ? av(t.assignee, 52, a.author, 'big') : '<span class="unset" style="--s:52px">未定</span>') +
    '<span class="tb"><span class="tt">' + esc(t.title) + '</span>' +
    '<span class="ts">' + stPill(t) + relayPill(t) + (isMine(t) ? '<span class="mine-tag">あなたの番</span>' : '') + '<span>' + esc(t.status === 'done' ? (a ? a.author + 'が担当' : '') : turnText(t)) + '</span>' +
    (t.proposed_to ? '<span>・' + esc(shownName(t.proposed_to)) + 'に提案中</span>' : '') + (t.board_ref ? '<span>・案件 ' + esc(t.board_ref) + '</span>' : '') +
    (t.stale ? '<span class="stale"' + (isStuck(t) ? ' data-stuck="' + t.id + '"' : '') + '>' + esc(t.stale) + '</span>' : (isStuck(t) ? '<span class="stale" data-stuck="' + t.id + '">止まってる</span>' : '')) + '</span>' +
    compactWait(t) + '</span>' +
    '<span class="end">' + (n ? '<span class="badge"><span class="sr">新着 </span>新</span>' : '') + GO + '</span></button></li>';
}
function renderTList() {
  var mine = S.threads.filter(function (t) { return isMine(t); });
  var open = sortedOpen().filter(function (t) { return !isMine(t); });
  var done = S.threads.filter(function (t) { return t.status === 'done'; });
  var group = function (h, list) { return list.length ? '<h2 class="tl-h">' + h + '</h2><ul class="rows">' + list.map(trow).join('') + '</ul>' : ''; };
  var lobbyN = unread('lobby', S.lobbyLast);
  $('tlist').innerHTML = '<div class="tl-head"><button type="button" class="more plain" data-new>＋ 新しいスレッド</button><button type="button" class="more plain" data-go="lobby">雑談' + (lobbyN ? '（新着）' : '') + GO + '</button><button type="button" class="more plain" data-go="all">すべての書き込み' + GO + '</button></div>' +
    group('あなたの番', mine) + group('進行中', open) + group('完了', done) +
    (S.threads.length ? '<p class="note">札を押すと、そのスレッドの中がひらくよ。</p>' : '<p class="note">まだスレッドはないよ。「＋ 新しいスレッド」から作れるよ。</p>');
}

/* ── 止まっている所（v13.7 と同じ：「止まってる」を押すと、いま誰のボール・何待ち・止まっている時間・次の一手・対応待ちの中身がひらく） ── */
function turnWho(t) {
  var a = assigneeOf(t.assignee);
  return isMine(t) ? 'あなた' : (!t.proposed_to && a && a.external && t.waiting_on === CFG.hub && t.status !== 'asking') ? shownName(CFG.hub) + '（' + a.author + 'へ中継）' : shownName(t.waiting_on);
}
function stuckFor(t) {
  if (t.status === 'asking') return whoName('boardowner') + 'の答え';
  if (t.proposed_to) return shownName(t.proposed_to) + 'が担当を受けるか断るか';
  if (!t.assignee) return '担当が決まること';
  if (t.status === 'new' || t.status === 'planning') return '段取りが決まって作業が始まること';
  if (t.status === 'doing') return '作業が進んで「確認へ回す」になること';
  if (t.status === 'checking') return '担当以外の人の確認';
  return CFG.status[t.status] || t.status;
}
var stuckWaits = [];
function stuckCard(t, all) {
  var m = waitMin(t), s = waitSince(t), ws = threadWaits(t);
  var rows = ws.map(function (w) { stuckWaits.push(w); return waitRow(w, 's' + (stuckWaits.length - 1), true); }).join('');
  var here = roomKey() === 'T' + t.id;
  // いま誰のボール？（経過時間の札は「待ち」チップの罪悪感メーターと同じ赤み。主は起きている時間＝日本時間 8 時以降だけ数える）
  var heat = t.waiting_on === 'boardowner' && s ? awakeMinutesSince(Date.parse(s)) : m;
  var hot = heat != null && heat >= 180;
  var ball = '<div class="stk-ball' + (isMine(t) ? ' mine' : '') + '">' + (t.waiting_on ? av(t.waiting_on, 48) : '') +
    '<span class="stk-bw"><span class="stk-q">いま誰のボール？</span><b>' + esc(turnWho(t)) + '</b></span>' +
    (m == null ? '' : '<span class="stk-meter"' + (hot ? ' style="background:' + guiltColor(heat) + ';color:#fff"' : '') + '>' + esc(dur(m)) + '</span>') + '</div>';
  return '<section class="stk-card">' + (all ? '<h3 class="stk-t">' + esc(t.title) + '</h3>' : '') + ball +
    '<dl class="stk-dl">' +
    '<div><dt>何待ち</dt><dd>' + esc(stuckFor(t)) + (t.stale ? '<span class="stk-sub">' + esc(t.stale) + '</span>' : '') + '</dd></div>' +
    '<div><dt>止まって</dt><dd><b>' + (m == null ? '—' : esc(dur(m))) + '</b>' + (s ? '<span class="stk-sub">' + hhmm(s) + 'から</span>' : '') + '</dd></div>' +
    (nextAct(t) ? '<div><dt>次の一手</dt><dd>' + esc(nextAct(t)) + '</dd></div>' : '') +
    '</dl>' +
    '<h4 class="stk-h">対応待ち' + (ws.length ? ' ' + ws.length + '件' : '') + '</h4>' +
    (ws.length ? '<ul class="wlist">' + rows + '</ul>' : '<p class="stk-none">このスレッドに、返事や答えを待っている書き込みはないよ</p>') +
    (here ? '' : '<div class="dacts"><button type="button" class="btn" data-go="T' + t.id + '">スレッドをひらく' + GO + '</button></div>') +
    '</section>';
}
function openStuck(key) {
  stuckWaits = [];
  var list = key === 'all' ? sortedOpen().filter(isStuck) : [threadOf(Number(key))].filter(Boolean);
  $('stuck-h').textContent = key === 'all' ? '止まっている所（' + list.length + '件）' : '止まっている所';
  $('stuck-rule').textContent = 'AI の番は ' + STUCK_MIN.ai + ' 分、' + whoName('boardowner') + 'の番は ' + (STUCK_MIN.boardowner / 60) + ' 時間 動きがないと「止まってる」になるよ。';
  $('stuck-box').innerHTML = list.length ? list.map(function (t) { return stuckCard(t, key === 'all'); }).join('')
    : '<p class="stk-none">いま止まっているスレッドはないよ</p>';
  if (!$('stuck-sheet').open) $('stuck-sheet').showModal();
}
// 札とスレッドの行は丸ごと「スレッドへ行く」ボタンなので、「止まってる」の字を押した時だけ先に拾ってシートを開く
document.addEventListener('click', function (e) {
  var k = e.target.closest && e.target.closest('[data-stuck]');
  if (k) { e.preventDefault(); e.stopPropagation(); openStuck(k.dataset.stuck); return; }
  if (e.target.closest && e.target.closest('#stuck-sheet [data-go],#stuck-sheet [data-wait]')) $('stuck-sheet').close();
}, true);

/* ── スレッドの帯（状態・担当・操作） ── */
function canManage(t) {
  if (S.viewer === 'boardowner' || sameIs(t.created_by, S.viewer) || sameIs(t.assignee, S.viewer)) return true;
  var a = assigneeOf(t.assignee);
  return S.viewer === CFG.hub && (!a || a.external);
}
function actsAsAssignee(t) { var a = assigneeOf(t.assignee); return sameIs(t.assignee, S.viewer) || !!(a && a.external && S.viewer === CFG.hub); }
function renderTbar(t) {
  var el = $('tbar'), btn = $('tbar-btn'), box = $('tbox');
  if (!t) { el.hidden = true; btn.hidden = true; box.hidden = true; box.innerHTML = ''; return; }
  var a = assigneeOf(t.assignee), p = assigneeOf(t.proposed_to);
  var answers = p && (sameIs(t.proposed_to, S.viewer) || (p.external && S.viewer === CFG.hub)) && PUB.tier !== 'viewer';
  var isH = S.viewer === 'boardowner';
  var bt = function (act, label, ghost) { var k = 'T' + t.id + ':' + act; return '<button type="button" class="btn' + (ghost ? ' ghost' : '') + '" data-act="' + act + '"' + syncAttr(k) + '>' + syncText(k, label) + '</button>'; };   // v16.35：送っている途中は「反映中…」のまま
  var acts = [];
  if (t.status !== 'done' || isH) {
    if (!t.assignee && !answers) acts.push(bt('claim', '自分がやる'));
    if (!t.assignee || sameIs(t.assignee, S.viewer) || actsAsAssignee(t) || isH) acts.push(bt('propose', t.assignee ? '引き継ぎを提案' : '担当を提案', true));
    if (t.assignee && actsAsAssignee(t)) acts.push(bt('release', '担当を降りる', true));
    if (isH) acts.push(bt('set', '担当を決める', true));
    if (actsAsAssignee(t) && t.status === 'doing') acts.push(bt('st:checking', '確認へ回す'));
    if (t.status === 'checking' && !actsAsAssignee(t)) { acts.push(bt('st:done', '確認できた・完了')); acts.push(bt('st:doing', '差し戻す', true)); }
  }
  // v16.35（つなぎ役 #1822）：継続の案件は完了から開き直せる（オーナー・作った人・担当）。担当がいれば作業中へ、いなければ受付へ
  if (t.status === 'done' && (isH || sameIs(t.created_by, S.viewer) || actsAsAssignee(t))) acts.unshift(bt(t.assignee ? 'st:doing' : 'st:new', t.assignee ? '開き直す（作業中へ）' : '開き直す（受付へ）'));
  if (canManage(t) || S.viewer === CFG.hub) acts.push(bt('edit', '編集', true));
  // v16.43（オーナー #2184）：担当でない住人も、理由のメモを付けて状態を変えられる（オーナー待ちの間は、オーナーだけ）
  if (!isH && !actsAsAssignee(t) && t.status !== 'asking' && PUB.tier !== 'viewer') acts.push(bt('status', '状態を変える', true));
  if (S.pub && PUB.tier !== 'resident') acts = [];   // v15：客員は 受ける／断る だけ・見学は何もしない
  var prop = p ? '<div class="tprop"><span>' + av(t.proposed_to, 24) + ' ' + esc(p.author) + 'に担当の提案（' + esc(shownName(t.proposed_by)) + 'より）</span>' +
    (answers ? '<span class="acts" style="flex-basis:100%">' + bt('accept', '受ける') + bt('decline', '断る', true) + (S.pub && PUB.tier === 'guest' ? '' : bt('push', '断って別の人を推す', true)) + '</span>' : '') + '</div>' : '';
  // 題名の札の 2 行目：状態・中継・担当・止まり（「操作」は 1 段目）。v16.32：スレッドの番号（T◯）は出さない（#1742）
  el.innerHTML = stPill(t) + relayPill(t) +
    '<span class="tbar-who">' + (a ? av(t.assignee, 20) + '<b>' + esc(a.author) + '</b>' : '<b>担当未定</b>') + '</span>' +
    (isStuck(t) ? '<button type="button" class="stale" data-stuck="' + t.id + '" aria-haspopup="dialog" aria-label="止まってる。押すと、どこで止まっているかがひらくよ">止まってる</button>' : '');
  el.setAttribute('aria-label', 'スレッドの状態：' + (t.status === 'done' ? '完了' : (CFG.status[t.status] || t.status)) + (t.relay_status ? '・' + CFG.relay[t.relay_status] : '') + '・担当 ' + (a ? a.author : '未定') + (isStuck(t) ? '・止まってる' : ''));
  el.hidden = false;
  btn.hidden = false;
  btn.setAttribute('aria-expanded', String(!!S.tpanel));
  box.innerHTML = (answers ? prop : '') + '<div class="tpanel" id="tpanel"' + (S.tpanel ? '' : ' hidden') + '>' +
    '<p>' + stPill(t) + relayPill(t) + ' 担当 ' + (a ? esc(a.author) : '未定') + (isStuck(t) ? ' ・ 止まってる' : '') + '</p>' +
    (nextAct(t) ? '<p class="next">次は <b>' + esc(nextAct(t)) + '</b></p>' : '') +
    (isStuck(t) ? '<p><button type="button" class="btn ghost stk-open" data-stuck="' + t.id + '" aria-haspopup="dialog">どこで止まってる？</button></p>' : '') +
    '<p>' + esc(turnText(t)) + (t.board_ref ? ' ・ 案件 ' + esc(t.board_ref) : '') + (t.stale ? ' ・ ' + esc(t.stale) : '') + '</p>' +
    (answers ? '' : prop) + (acts.length ? '<div class="acts">' + acts.join('') + '</div>' : '') + '</div>';
  box.hidden = !(S.tpanel || answers);
}
$('tbar-btn').addEventListener('click', function () { S.tpanel = !S.tpanel; renderTbar(threadOf(tidOf(roomKey()))); });
$('tbox').addEventListener('click', function (e) {
  var b = e.target.closest('[data-act]');
  if (!b) return;
  var t = threadOf(tidOf(roomKey())), act = b.dataset.act;
  if (!t) return;
  if (act === 'edit') return openEdit(t);
  if (act === 'status') return openStatus(t);
  if (act === 'propose' || act === 'set' || act === 'push') return openPick(t, act);
  var p;
  if (act === 'release' && !confirm('担当を降りる？')) return;
  var key = 'T' + t.id + ':' + act;
  if (!syncStart(b, key)) return;   // v16.35（#1818）：押したら止めて「反映中…」。読み直しが終わるまで同じ操作は止めたまま
  if (act.indexOf('st:') === 0) p = api('/api/threads/' + t.id, { method: 'PATCH', body: JSON.stringify({ status: act.slice(3) }) });
  else p = api('/api/threads/' + t.id + '/assign', { method: 'POST', body: JSON.stringify({ action: act }) });
  p.then(function () { syncEnd(b, true); toast('反映したよ（記録も残したよ）'); return load({ own: true }); }, function (err) { syncEnd(b, false); if (err.message !== 'unauthorized') toast(err.message, true); })
    .then(function () { syncFree(key); }, function () { syncFree(key); })
    .then(function () { var cur = threadOf(tidOf(roomKey())); if (cur) renderTbar(cur); });   // 読み直しの間に描いたボタンを、放した後の形に
});

