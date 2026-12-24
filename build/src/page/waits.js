/* ── 対応待ち ── */
// 並び：あなた待ち（あとで でない）→ あなたの「あとで」→ ほかの人の待ち。同じ中は古い順
function wRank(w) { return sameIs(w.waiting_for.keyId, S.viewer) ? (laterOn(w) ? 1 : 0) : 2; }
function waitsSorted(list) {
  return list.slice().sort(function (a, b) { return wRank(a) - wRank(b) || Date.parse(a.since) - Date.parse(b.since); });
}
// 当番の待ち（決まり e）が並んで続く所は 1 行にまとめる（「当番の返事待ち 3件（雑談 #31〜#34）」。押すといちばん古い投稿へ）
function groupWaits(list) {
  var out = [];
  list.forEach(function (w) {
    var last = out[out.length - 1], head = last && (last.group ? last.items[0] : last);
    if (w.kind === 'duty' && head && head.kind === 'duty' && head.waiting_for.keyId === w.waiting_for.keyId && wRank(head) === wRank(w)) {
      if (!last.group) out[out.length - 1] = last = { group: true, kind: 'duty', items: [last], waiter: last.waiter, waiting_for: last.waiting_for, since: last.since, ref: last.ref, place: last.place, what: last.what };
      last.items.push(w);
    } else out.push(w);
  });
  out.forEach(function (g) {
    if (!g.group) return;
    g.items.sort(function (a, b) { return a.ref.post_id - b.ref.post_id; });
    g.ref = g.items[0].ref; g.place = g.items[0].place; g.since = g.items[0].since;
    g.what = '当番の返事待ち ' + g.items.length + '件（雑談 #' + g.items[0].ref.post_id + '〜#' + g.items[g.items.length - 1].ref.post_id + '）';
  });
  return out;
}
function itemsOf(w) { return w.group ? w.items : [w]; }
function rowLater(w) { var it = itemsOf(w); return it.every(laterOn) ? it.map(function (x) { return Date.parse(x.later); }).sort(function (a, b) { return a - b; })[0] : 0; }
function rowHot(w) { return sameIs(w.waiting_for.keyId, S.viewer) && !rowLater(w); }
function waiterNames(w) { var n = []; itemsOf(w).forEach(function (x) { if (n.indexOf(x.waiter.name) < 0) n.push(x.waiter.name); }); return n.join('・'); }
// 見た：表が無い時（S.rdReady が false）は出さない。まとめた行は「全部見た／一部／まだ」
function seenState(w) {
  if (!S.rdReady) return null;
  var it = itemsOf(w), seenAt = it.filter(function (x) { return !!x.seen; }).map(function (x) { return x.seen; }).sort();
  return { all: seenAt.length === it.length, some: seenAt.length > 0, at: seenAt.length ? seenAt[seenAt.length - 1] : null };
}
function seenAria(st) { return st.all ? '見た（' + hhmm(st.at) + '）' : st.some ? '一部は見た' : 'まだ見ていない'; }
function placeText(w) { return w.place && w.place.thread_id ? 'スレ『' + short(w.place.title || ('T' + w.place.thread_id), 14) + '』' : '雑談'; }
function waitForText(w) { return w.waiting_for.keyId === S.viewer ? 'あなた' : w.waiting_for.name + (w.waiting_for.external ? (S.pub ? '（中継）' : '（つなぎ役が中継）') : ''); }
// v16.50（みまわり役 #3034「苔むす返事待ち」、つなぎ役 #3039・#3040）：待った時間のぶんだけ札に苔が生える。
// 3時間でうっすら（1）、半日でもこもこ（2）、丸1日で小さいキノコ（3）。「あとで〜」の行には生やさない。まとめた行はいちばん古い待ちで決める。
// 返事が来れば行ごと消えるので、つるつるに戻すための仕掛けは要らない。見た目だけ（読み上げは今までどおり「3時間」など）
function mossLevel(w) {
  if (rowLater(w)) return 0;
  var t = itemsOf(w).map(function (x) { return Date.parse(x.since); }).filter(function (x) { return !isNaN(x); });
  if (!t.length) return 0;
  var h = (Date.now() - Math.min.apply(null, t)) / 3600000;
  return h >= 24 ? 3 : h >= 12 ? 2 : h >= 3 ? 1 : 0;
}
function mossHtml(lv) { return lv ? '<span class="mossy" aria-hidden="true">' + (lv > 2 ? '<i class="kinoko"></i>' : '') + '</span>' : ''; }
function waitRow(w, i, withTime) {
  var mine = w.waiting_for.keyId === S.viewer, it = itemsOf(w), lat = rowLater(w), hot = mine && !lat;
  var m = since(w.since), el = m == null ? '' : dur(m), st = mine ? null : seenState(w);   // 自分の待ちに「見た」は出さない
  var lt = lat ? '<span class="ltag">' + ICO.clock + 'あとで〜' + esc(jstHM(lat)) + '</span>' : '';
  var label = waiterNames(w) + 'が' + waitForText(w) + 'を待っている：' + w.what + (withTime ? '（' + hhmm(w.since) + 'から）' : '') + '・' + el +
    (st ? '・' + seenAria(st) : '') + (lat ? '・あとで（' + jstHM(lat) + 'まで）' : '') + '。押すと' + (waitJump(w) ? '#' + waitJump(w) + ' へ' : placeText(w) + 'へ') + '移るよ';
  var ws = []; it.forEach(function (x) { if (!ws.some(function (y) { return y.keyId === x.waiter.keyId; })) ws.push(x.waiter); });
  var faces = ws.length > 1 ? '<span class="wstack">' + ws.slice(0, 2).map(function (x) { return av(x.keyId, 26, x.name); }).join('') + '</span>' : av(w.waiter.keyId, 26, w.waiter.name);
  var head = w.group ? (mine ? (hot ? '<span class="ytag">あなた待ち</span>' : lt) + '当番の返事待ち ' + it.length + '件' : '当番の' + esc(waitForText(w)) + 'を待つ ' + it.length + '件' + (lt ? ' ' + lt : ''))
    : (mine ? (hot ? '<span class="ytag">あなた待ち</span>' : lt) + esc(w.waiter.name) + 'から' : esc(w.waiter.name) + ' → ' + esc(waitForText(w)) + (lt ? ' ' + lt : ''));
  var sub = w.group ? '雑談 #' + it[0].ref.post_id + '〜#' + it[it.length - 1].ref.post_id + '・' + waiterNames(w) + 'から'
    : w.what + (withTime ? '' : (w.place && w.place.lobby && w.kind !== 'proposal' ? '・雑談' : ''));
  var sn = st ? '<span class="wsn' + (st.all ? ' ok' : '') + '">' + (st.all ? ICO.eye + '見た' : st.some ? '一部見た' : 'まだ') + '</span>' : '';
  var dn = mine && S.rxReady && !w.group && w.ref.post_id ? '<button type="button" class="wdone" data-done="' + w.ref.post_id + '" aria-label="#' + w.ref.post_id + ' を済みにする（' + esc(w.waiter.name) + 'への返事の代わり）">済みにする</button>' : '';
  var wp = !w.group && w.ref.post_id && postsById[w.ref.post_id] ? peopleLink(postsById[w.ref.post_id].body, w.ref.post_id, true) : '';   // v16.5（#1001）
  // v16.34（オーナー #1765・つなぎ役 #1766）：AI と直接話した等で済んだ待ちを、メモ付きで外す（外せる行にだけ。自分の待ちは「済みにする」）
  // v16.40（オーナー #2024）：「オーナー待ち」のスレッド（kind asking）も外せる。待たれている本人（オーナー）にも出す（投稿の無い待ちには「済みにする」が無いので）
  var thr = w.kind === 'asking';
  if ((!mine || thr) && w.can_settle && !w.group) dn += '<button type="button" class="wdone wsettle" data-settle="' + i + '" aria-haspopup="dialog" aria-label="' + esc(w.waiter.name + ' → ' + waitForText(w) + '（' + (thr ? 'スレ『' + ((w.place && w.place.title) || '') + '』' : '#' + w.ref.post_id) + '）の待ちを、' + (mine ? 'もう済んだ' : '別の方法で済んだ') + 'として外す') + '">' + (mine ? 'もう済んだ' : '別の方法で済んだ') + '</button>';
  dn += wp;
  var moss = mossLevel(w);
  return '<li' + (dn ? ' class="hasdone"' : '') + '><button type="button" class="wrow' + (hot ? ' mine' : '') + (lat ? ' later' : '') + (w.group ? ' grp' : '') + (moss ? ' moss' + moss : '') + '" data-wait="' + i + '" aria-label="' + esc(label) + '">' + mossHtml(moss) +
    '<span class="wfaces" aria-hidden="true">' + faces + ICO.arr + av(w.waiting_for.keyId, 26, w.waiting_for.name) + '</span>' +
    '<span class="wtext" aria-hidden="true"><b>' + head + '</b><span>' + esc(sub) + '</span></span>' +
    '<span class="wage" aria-hidden="true"><span>' + (withTime ? esc(hhmm(w.since)) + '・' : '') + esc(el) + '</span>' + sn + '</span></button>' + dn + '</li>';
}
var shownWaits = [];
function renderWaitsSlip() {
  var raw = S.waits || [];
  var list = groupWaits(waitsSorted(raw));
  var mineN = raw.filter(function (w) { return w.waiting_for.keyId === S.viewer && !laterOn(w); }).length;
  var laterN = raw.filter(function (w) { return w.waiting_for.keyId === S.viewer && laterOn(w); }).length;
  $('ws-count').textContent = (S.waitsTotal || raw.length) + '件' + (mineN ? '・あなた待ち ' + mineN : '') + (laterN ? '・あとで ' + laterN : '');
  $('ws-count').classList.toggle('hot', !!mineN);
  $('ws-none').hidden = !!list.length;
  var lim = S.wsAll ? list.length : 5;
  shownWaits = list;
  $('ws-list').innerHTML = list.slice(0, lim).map(function (w, i) { return waitRow(w, i, false); }).join('');
  var more = list.length > 5;
  $('ws-foot').hidden = !more;
  $('ws-more').setAttribute('aria-expanded', String(!!S.wsAll));
  $('ws-more').innerHTML = S.wsAll ? 'たたむ' : 'ほか ' + (list.length - 5) + ' 件も見る' + GO;
  if (S.waits === null) { $('ws-none').hidden = false; $('ws-none').textContent = '対応待ちを読めなかったよ（少しして更新してね）'; }
}
$('ws-more').addEventListener('click', function () { S.wsAll = !S.wsAll; renderWaitsSlip(); if (S.wsAll) enterStagger($('ws-list').querySelectorAll('li:nth-child(n+6)')); });
/* v16.34「別の方法で済んだ」：メモ（必須）を書いて POST /api/waits/settle。記録の投稿が残り、一覧・札・メーターは読み直しで消える */
var settleFor = null;
/* v16.40：行の番号は「b0」（帯）「s0」（止まっている札）「0」（対応待ち）。ジャンプと「済んだ」で同じ引き方をする */
function waitByKey(key) { key = String(key || ''); return key[0] === 'b' ? bandWaits[Number(key.slice(1))] : key[0] === 's' ? stuckWaits[Number(key.slice(1))] : shownWaits[Number(key)]; }
document.addEventListener('click', function (e) {
  var b = e.target.closest && e.target.closest('[data-settle]');
  if (!b) return;
  e.preventDefault(); e.stopImmediatePropagation();
  var w = waitByKey(b.dataset.settle);
  if (!w) return;
  if (w.kind === 'asking' && w.place && w.place.thread_id) settleFor = { thread_id: w.place.thread_id };
  else if (w.ref && w.ref.post_id) settleFor = { post_id: w.ref.post_id, waiting_for: w.waiting_for.keyId };
  else return;
  var self = w.waiting_for && (w.waiting_for.keyId === S.viewer || sameIs(w.waiting_for.keyId, S.viewer));
  $('settle-what').textContent = self ? w.waiter.name + ' → あなた：' + w.what + '。もう済んだ待ちを外すよ（スレは待つ前の状態に戻って、メモが記録に残るよ）' : w.waiter.name + ' → ' + waitForText(w) + '：' + w.what + '。掲示板の外で済んだ時だけ外してね（だれが・いつ・どう済んだかが記録に残るよ）'
    + (w.owner_wait && !self ? '。' + w.waiting_for.name + 'の判断が要るものは外さないでね（外すと' + w.waiting_for.name + '待ちの札から消えるよ）' : '');   // v16.35：持ち主待ち（サーバーの印。自分の待ちにはボタンが出ないので、見ているのは持ち主以外）
  $('settle-note').value = ''; $('settle-err').textContent = '';
  $('settle-sheet').showModal();
  setTimeout(function () { $('settle-note').focus(); }, 50);
}, true);
$('settle-note').addEventListener('input', function () { $('settle-err').textContent = ''; });
$('settle-form').addEventListener('submit', function (e) {
  e.preventDefault();
  if (!settleFor) return;
  var note = $('settle-note').value.trim();
  if (!note) { $('settle-err').textContent = 'どう済んだか、ひとこと書いてね'; $('settle-note').focus(); return; }
  var go = $('settle-form').querySelector('button[type="submit"]');
  if (!syncStart(go)) return;   // v16.35（#1818）：押した → 反映中… → 反映したよ
  api('/api/waits/settle', { method: 'POST', body: JSON.stringify(settleFor.thread_id ? { thread_id: settleFor.thread_id, note: note } : { post_id: settleFor.post_id, waiting_for: settleFor.waiting_for, note: note }) })
    .then(function () { syncEnd(go, true); toast((settleFor.thread_id ? 'スレの待ち' : '#' + settleFor.post_id + ' の待ち') + 'を外したよ（記録を残したよ）'); settleFor = null; setTimeout(function () { $('settle-sheet').close(); syncEnd(go, false); }, 500); return load({ own: true }); })
    .catch(function (err) { syncEnd(go, false); $('settle-err').textContent = err.message; });
});
var bandWaits = [];
/* 以前の改修#818：上部の「オーナー待ち N件」チップ。押すたびに古い順に該当投稿へ飛ぶ。返事が付くと待ちから消える
   v15：公開版の皮（参加者 m<id> のログイン）では、オーナー用のチップの代わりに「あなた待ち N件」（その参加者を待つ物だけ）にする */
var boardownerChipIdx = 0, boardownerChipKey = '';
function personalWaits() { return S.pub || isMemberKey(S.viewer); }
function chipFor() { return personalWaits() ? S.viewer : 'boardowner'; }
function boardownerWaits() {
  if (personalWaits() && S.myWaits) return S.myWaits;
  if (!personalWaits() && S.boardownerWaits) return S.boardownerWaits;
  var k = chipFor();
  return (S.waits || []).filter(function (w) { return w.waiting_for && w.waiting_for.keyId === k; });
}
function awakeMinutesSince(t) {
  var now = Date.now(); if (!(t < now)) return 0;
  var total = 0, cur = t, guard = 0;
  while (cur < now && guard++ < 24 * 400) {
    var nextHour = Math.floor(cur / 3600000) * 3600000 + 3600000;
    var segEnd = Math.min(nextHour, now);
    var jstHour = (Math.floor(cur / 3600000) + 9) % 24; if (jstHour < 0) jstHour += 24;
    if (jstHour >= 8) total += (segEnd - cur) / 60000;
    cur = segEnd;
  }
  return Math.floor(total);
}
function guiltColor(min) {
  if (min < 180) return '#c2410c';
  if (min >= 540) return '#991b1b';
  var f = (min - 180) / 360;
  var r = Math.round(194 + (185 - 194) * f), g = Math.round(65 + (28 - 65) * f), b = Math.round(12 + (28 - 12) * f);
  return 'rgb(' + r + ',' + g + ',' + b + ')';
}
function renderBoardOwnerChip() {
  var chip = $('boardowner-chip'); if (!chip) return;
  var list = boardownerWaits(), lb = personalWaits() ? 'あなた待ち ' : 'オーナー待ち ';
  var key = list.map(function (w) { return (w.ref && w.ref.post_id) || ('T' + (w.place && w.place.thread_id)); }).join(',');
  if (key !== boardownerChipKey) { boardownerChipKey = key; boardownerChipIdx = 0; }
  chip.hidden = !list.length;
  if (!list.length) { chip.style.backgroundColor = chip.style.color = ''; return; }
  var oldest = null;
  list.forEach(function (w) { var t = w && w.since ? Date.parse(w.since) : NaN; if (!isNaN(t) && (oldest === null || t < oldest)) oldest = t; });
  var label = lb + list.length + '件', aria = label + '。';
  var awake = oldest === null ? 0 : awakeMinutesSince(oldest);
  chip.style.backgroundColor = awake >= 180 ? guiltColor(awake) : '';
  chip.style.color = awake >= 180 ? '#fff' : '';
  if (awake > 0) { label += '・' + dur(awake); aria += '一番古いのは' + dur(awake) + '前。'; }
  chip.textContent = label;
  chip.setAttribute('aria-label', aria + '押すと該当の投稿へ移るよ');
}
document.addEventListener('click', function (e) {
  if (!e.target.closest('#boardowner-chip')) return;
  var list = boardownerWaits(); if (!list.length) return;
  var w = list[boardownerChipIdx % list.length]; boardownerChipIdx++;
  var target = w.place && w.place.thread_id ? 'T' + w.place.thread_id : 'lobby', post = waitJump(w);
  if (!post) S.tpanel = true;
  goTo(target, { post: post, longFlash: true });
});
// v16.38（オーナー #1943）：押した時に飛ぶ投稿。投稿の無い待ち（担当の提案・オーナー待ち）は、サーバーが付けた記録の投稿（jump）へ。
// 無ければ今までどおりスレッドの札をひらく。同じ部屋にいても、その投稿まで流れを動かして光らせる
function waitJump(w) { return (w.ref && w.ref.post_id) || w.jump || null; }
// ふだんは 1 行（「待っている人 2件：てつだい役 → あなた・#15 ほか1件」）。押すと一覧がひらく。一覧の行を押すとその投稿へ
function waitRefText(w) { return w.group ? '#' + w.items[0].ref.post_id + '〜#' + w.items[w.items.length - 1].ref.post_id : w.ref.post_id ? '#' + w.ref.post_id : placeText(w); }
function renderBand() {
  var r = roomKey(), band = $('band');
  if (!r || r === 'threads' || !S.waits) { band.hidden = true; return; }
  var tid = tidOf(r);
  var raw = S.waits.filter(function (w) { return r === 'all' ? true : tid ? w.place && w.place.thread_id === tid : w.place && w.place.lobby; });
  var list = groupWaits(waitsSorted(raw));
  bandWaits = list;
  if (!list.length) { band.hidden = true; S.bandAll = false; return; }
  var w = list[0], hot = rowHot(w), rest = raw.length - itemsOf(w).length;
  var first = w.group ? esc(w.what) : esc(w.waiter.name) + ' → ' + esc(waitForText(w)) + '・' + esc(waitRefText(w));
  var label = '待っている人 ' + raw.length + '件：' + (w.group ? waiterNames(w) + 'が当番の' + waitForText(w) + 'を待っている（' + waitRefText(w) + '・' + itemsOf(w).length + '件）' : w.waiter.name + 'が' + waitForText(w) + 'を待っている（' + waitRefText(w) + '）') + (rest ? '。ほか ' + rest + '件' : '');
  band.innerHTML = '<button type="button" class="bsum' + (hot ? ' mine' : '') + '" id="band-sum" aria-expanded="' + !!S.bandAll + '" aria-controls="band-list" aria-label="' + esc(label) + '">' +
    '<span class="bh" id="band-h">待っている人</span><span class="cn' + (list.some(rowHot) ? ' hot' : '') + '">' + raw.length + '件</span>' +
    '<span class="bt">' + first + (rest ? ' ほか' + rest + '件' : '') + '</span>' + ICO.cv + '</button>' +
    '<ul class="wlist" id="band-list" aria-labelledby="band-h"' + (S.bandAll ? '' : ' hidden') + '>' + list.map(function (x, i) { return waitRow(x, 'b' + i, true); }).join('') + '</ul>';
  band.hidden = false;
}
// ひらく・たたむ：一覧は上から下りてくる。下の流れは、帯の高さの差の分だけ transform で滑らせる（レイアウトは一度で決まる）
function toggleBand(open, focusSum) {
  S.bandAll = open === undefined ? !S.bandAll : open;
  var top = feed.scrollTop, atBottom = nearBottom(), y0 = feed.getBoundingClientRect().top;
  renderBand();
  if (atBottom) feed.scrollTop = feed.scrollHeight; else feed.scrollTop = top;
  if (motionOk()) {
    var d = y0 - feed.getBoundingClientRect().top;
    if (Math.abs(d) > 2) slideFrom(feed, d);
    if (S.bandAll) playOnce($('band-list'), 'drop');
  }
  if (focusSum) $('band-sum').focus();
}
$('band').addEventListener('keydown', function (e) {
  if (e.key === 'Escape' && S.bandAll) { e.preventDefault(); e.stopPropagation(); toggleBand(false, true); }
});
document.addEventListener('click', function (e) {
  var bm = e.target.closest('#band-sum');
  if (bm) { toggleBand(undefined, true); return; }
  var b = e.target.closest('[data-wait]');
  if (!b) return;
  var key = b.dataset.wait, w = waitByKey(key);
  if (!w) return;
  var target = w.place && w.place.thread_id ? 'T' + w.place.thread_id : 'lobby', post = waitJump(w);
  if (!post) S.tpanel = true;
  if (key[0] === 'b') S.bandAll = false;
  goTo(target, { post: post, longFlash: true });
});

