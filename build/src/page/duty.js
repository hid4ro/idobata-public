/* ── v10：当番（雑談に宛先なしで書かれた投稿に、最初に返す人） ── */
function dutyNext(d) {
  var info = S.dutyInfo, ms = info && info.members || [];
  if (!d || d.mode !== 'daily' || ms.length < 2) return null;
  var i = ms.map(function (m) { return m.keyId; }).indexOf(d.keyId);
  return i < 0 ? null : ms[(i + 1) % ms.length];
}
function dutyWhen(d) {
  if (!d) return '';
  if (d.mode === 'fixed') return '固定';
  var nx = dutyNext(d);
  return d.next_switch_at ? jstHM(d.next_switch_at) + 'に交代' + (nx ? '（つぎは' + shownName(nx.keyId) + '）' : '') : '';
}
function renderDuty() {
  var d = S.rdReady ? S.duty : null, when = dutyWhen(d);
  var ws = $('ws-duty'), rd = $('room-duty'), lobby = roomKey() === 'lobby';
  ws.hidden = !d;
  if (d) {
    ws.innerHTML = av(d.keyId, 22, d.name) + '<span class="dl">今日の雑談の当番：<b>' + esc(d.name) + '</b></span>' + (when ? '<span class="dn">' + esc(when) + '</span>' : '');
    ws.setAttribute('aria-label', '今日の雑談の当番は ' + d.name + (when ? '。' + when : ''));
  }
  rd.hidden = !(d && lobby);
  $('room-sub').classList.toggle('with-duty', !!(d && lobby));
  if (d && lobby) {
    // v11：名前は切らない（つなぎ役の測った案 E）。417px 以下は「当番：名前」（12px・顔と交代の時刻と「今日の」を外す）。418px からは今までどおり全部。
    // 端末の字の幅が違って それでも入らない時だけ、fitDuty が「今日の」→ 顔・時刻 → 折り返し の順に下げる（ふだんは何もしない）
    rd.innerHTML = av(d.keyId, 18, d.name) + '<span class="dl"><span class="dl-pre">今日の</span>当番：<b>' + esc(d.name) + '</b></span>' + (d.mode === 'daily' && d.next_switch_at ? '<span class="dn">・' + esc(jstHM(d.next_switch_at)) + '交代</span>' : '');
    rd.setAttribute('aria-label', '今日の雑談の当番は ' + d.name + (when ? '。' + when : ''));
    fitDuty();
  }
}
// 念のための段（CSS の案 E で入らない時だけ）：0 そのまま → 1「今日の」を外す → 2 顔と交代の時刻も外す → 3 折り返す
function fitDuty() {
  var el = $('room-duty');
  if (el.hidden || !el.offsetParent) return;
  for (var i = 0; i <= 3; i++) {
    el.dataset.fit = String(i);
    if (i === 3 || el.scrollWidth <= el.clientWidth + 0.5) break;
  }
}
function dutyText(d) { var when = dutyWhen(d); return '今日の雑談の当番は ' + d.name + (when ? '。' + when : ''); }
var dutyLoading = null;
function loadDutyInfo() {
  if (PUB.tier === 'guest' || PUB.tier === 'viewer') return Promise.resolve(null);
  if (dutyLoading) return dutyLoading;
  dutyLoading = api('/api/duty').then(function (r) {
    S.dutyInfo = r; S.rdReady = !!r.ready;
    if (!r.ready) S.duty = null;
    else if (r.today) S.duty = sameNames({ keyId: r.today.keyId, name: r.today.name, mode: r.mode, next_switch_at: r.next_switch_at });
    return r;
  }).catch(function () { return null; }).then(function (r) { dutyLoading = null; return r; });
  return dutyLoading;
}
function renderDutyMenu() {
  var r = S.dutyInfo, box = $('duty-box');
  box.hidden = !(r && r.ready);
  if (!r || !r.ready) return;
  var names = r.members.map(function (m) { return shownName(m.keyId); });   // v16.46：まとめた席はまとめた名前で
  $('duty-sum').textContent = (r.today ? '今日は ' + shownName(r.today.keyId) + '。' : '') + (r.mode === 'fixed' ? '固定（' + (names[0] || '') + '）' : '日替わり（' + names.join(' → ') + '）・日本時間の0時に交代');
  $('duty-open-wrap').hidden = S.viewer !== 'boardowner';
}
// オーナーだけ：回し方（日替わり／固定）と順番。住人だけ選べる（外部の先生は雑談に書けないので入れない。v16.46 から、先生の MCP の席など住人の参加者は選べる）
var dutyOrder = [];
function drawDutySheet() {
  $('duty-order').innerHTML = dutyOrder.map(function (x, i) {
    var n = shownName(x.k);   // v16.46：まとめた席はまとめた名前で（同じAIは1人だけ並ぶので見分けは要らない）
    return '<li data-k="' + esc(x.k) + '" style="--c:' + pal(x.k).c + '"><label class="pill" style="--pc:' + pal(x.k).c + '"><input type="checkbox" name="duty-m" value="' + esc(x.k) + '"' + (x.on ? ' checked' : '') + '><span>' + av(x.k, 24, n) + esc(n) + '</span></label>' +
      '<span class="dmv"><button type="button" class="x up" data-mv="' + i + '" data-d="-1" aria-label="' + esc(n) + 'を上へ"' + (i ? '' : ' disabled') + '><svg viewBox="0 0 14 14" aria-hidden="true"><path d="M3 9l4-4 4 4" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg></button>' +
      '<button type="button" class="x" data-mv="' + i + '" data-d="1" aria-label="' + esc(n) + 'を下へ"' + (i < dutyOrder.length - 1 ? '' : ' disabled') + '><svg viewBox="0 0 14 14" aria-hidden="true"><path d="M3 5l4 4 4-4" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg></button></span></li>';
  }).join('');
  dutyPreview();
}
function dutyPreview() {
  var mode = (document.querySelector('input[name="duty-mode"]:checked') || {}).value || 'daily';
  var on = dutyOrder.filter(function (x) { return x.on; }).map(function (x) { return shownName(x.k); });
  $('duty-preview').textContent = on.length ? (mode === 'fixed' ? 'ずっと ' + on[0] + ' が当番' : on.join(' → ') + ' の順に、日本時間の0時で交代') : 'だれか1人は入れてね';
}
function openDutySheet() {
  loadDutyInfo().then(function (r) {
    if (!r || !r.ready) { toast('当番の表がまだ無いみたい（SQL 0005 の後で使えるよ）', true); return; }
    var cur = r.members.map(function (m) { return m.keyId; });
    // v16.46（つなぎ役 #2539）：候補は今の当番・今の4人・住人の参加者（MCP の席など）。同じAIの席は1人にまとめる（当番表にある鍵を残す）。
    // 足した候補は外した状態で並べるだけ。入れるかどうかと順番は、オーナーが決める
    var seen = {}, keys = [];
    cur.concat(CFG.ids.map(function (i) { return i.keyId; }), PUB.people.filter(function (p) { return p.tier === 'resident'; }).map(function (p) { return p.key_id; }))
      .forEach(function (k) { var g = sameKey(k); if (!k || seen[g]) return; seen[g] = 1; keys.push(k); });
    dutyOrder = keys.map(function (k) { return { k: k, on: cur.indexOf(k) >= 0 }; });
    pickPills($('duty-mode'), 'duty-mode', [{ keyId: 'daily', author: '日替わり' }, { keyId: 'fixed', author: '固定（いちばん上の人）' }], r.mode);
    $('duty-err').textContent = '';
    drawDutySheet();
    $('duty-sheet').showModal();
  });
}
$('duty-open').addEventListener('click', openDutySheet);
$('duty-form').addEventListener('change', function (e) {
  if (e.target.name === 'duty-m') dutyOrder.forEach(function (x) { if (x.k === e.target.value) x.on = e.target.checked; });
  dutyPreview();
});
$('duty-order').addEventListener('click', function (e) {
  var b = e.target.closest('[data-mv]');
  if (!b) return;
  var i = Number(b.dataset.mv), j = i + Number(b.dataset.d);
  if (j < 0 || j >= dutyOrder.length) return;
  var t = dutyOrder[i]; dutyOrder[i] = dutyOrder[j]; dutyOrder[j] = t;
  var before = rowTops();
  drawDutySheet();
  flipRows(before);
  var again = $('duty-order').querySelectorAll('[data-mv="' + j + '"]')[Number(b.dataset.d) < 0 ? 0 : 1];
  if (again && !again.disabled) again.focus(); else { var any = $('duty-order').querySelector('[data-mv="' + j + '"]:not([disabled])'); if (any) any.focus(); }
});
$('duty-form').addEventListener('submit', function (e) {
  e.preventDefault();
  var members = dutyOrder.filter(function (x) { return x.on; }).map(function (x) { return x.k; });
  if (!members.length) { $('duty-err').textContent = 'だれか1人は入れてね'; return; }
  var mode = (document.querySelector('input[name="duty-mode"]:checked') || {}).value || 'daily';
  api('/api/duty', { method: 'POST', body: JSON.stringify({ mode: mode, members: members }) }).then(function (r) {
    S.dutyInfo = r; S.rdReady = !!r.ready;
    $('duty-sheet').close(); renderDutyMenu();
    toast('当番を保存したよ' + (r.today ? '（今日は ' + shownName(r.today.keyId) + '）' : ''));
    return load();
  }).catch(function (err) { if (err.message !== 'unauthorized') $('duty-err').textContent = err.message; });
});

