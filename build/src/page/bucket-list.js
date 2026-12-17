/* ── v16.37（オーナー #1877、つなぎ役 #1878・#1889、みまわり役 #1886）：井戸の桶から開く「自分宛て一覧」 ──
   桶の数（GET /api/bucket の items）から、あなた宛て／新着ぜんぶの一覧を開く。桶を押すと、桶がかたむいて一覧がこぼれ出る。
   本文は、開いた時に見えている分だけ GET /api/posts?ids= で読む（桶の数を出すだけの時は読まない）。
   既読：その端末で1件ずつ覚える（localStorage idobataAck）。サーバーの既読（部屋ごとの番号・戻さない）は、
   部屋の古い方から途切れずに読んだ所までだけ進める（飛ばした古い投稿を既読にしない）。
   既読にすると数秒「取り消す」が出て、その間はまだサーバーへ送らない（取り消せば何も送っていない）。返信・反応はその場で。元の部屋へ飛ぶ道も残す */
var BK_PAGE = 20, BK_UNDO_MS = 6000;
var bkAck = {}, bkDrawnFor = null, bkPosts = {}, bkTab = 'me', bkShown = BK_PAGE, bkPending = null, bkReplyFor = null, bkDraft = {}, bkOpenTxt = {}, bkLoading = {}, bkRxQ = {};
try { bkAck = JSON.parse(localStorage.getItem('idobataAck') || '{}') || {}; } catch (e) { bkAck = {}; }
function bkAcked(id) { return !!(bkAck && bkAck[id]); }
function bkMark(room) { var b = S.bucket || {}; return Math.max((b.marks || {})[room] || 0, seen[room] || 0, seen.all || 0); }
// 覚えた既読は、部屋の既読がそこを越えたら要らないので消す（多くても 400 件）
function bkSaveAck() {
  Object.keys(bkAck).forEach(function (id) { if (Number(id) <= bkMark(bkAck[id])) delete bkAck[id]; });
  var ids = Object.keys(bkAck).map(Number).sort(function (a, b) { return b - a; });
  ids.slice(400).forEach(function (id) { delete bkAck[id]; });
  try { localStorage.setItem('idobataAck', JSON.stringify(bkAck)); } catch (e) {}
}
// まだ読んでいない桶の中身（新しい順）。tab 'me'＝あなた宛てだけ
function bkItems(tab) {
  var b = S.bucket;
  if (!b || !b.items) return [];
  return b.items.filter(function (it) { return it[0] > bkMark(it[1]) && !bkAcked(it[0]) && (tab !== 'me' || it[2]); })
    .sort(function (x, y) { return y[0] - x[0]; });
}
function bkItemOf(id) { var b = S.bucket; return b && b.items ? b.items.filter(function (it) { return it[0] === id; })[0] || null : null; }
function bkRoomName(room) {
  if (room === 'lobby') return '雑談';
  var t = threadOf(Number(room.slice(1)));
  return t ? 'スレ『' + short(t.title, 16) + '』' : 'スレッド';
}
function bkReadOnly() { return PUB.tier === 'viewer'; }

/* ── 開く・閉じる ── */
var bkSheet = $('bk-sheet'), bkList = $('bk-list');
function bkOpen() {
  if (bkSheet.open) return;
  bkTab = bkItems('me').length ? 'me' : 'all';
  bkShown = BK_PAGE; bkReplyFor = null;
  bkDraw();
  bkSheet.showModal();
  bkPour();
  bkFetch();
  undoSync();
}
bkSheet.addEventListener('close', function () { bkReplyFor = null; undoSync(); });
$('wcount').addEventListener('click', function () { bkOpen(); });
// 桶がかたむいて、一覧が井戸の方からこぼれ出る（動きを止める設定では、ふつうに開くだけ）
function bkPour() {
  playOnce(bucketEl, 'pour');
  if (!motionOk()) return;
  var w = $('well').getBoundingClientRect();
  if (!w.width) return;
  var wx = w.left + w.width * 0.47, wy = w.top + w.height * 0.55;
  Array.prototype.slice.call(bkList.children, 0, 8).forEach(function (li, i) {
    var r = li.getBoundingClientRect();
    var dx = wx - (r.left + r.width / 2), dy = wy - (r.top + 20);
    fxAnim(li, [{ transform: 'translate(' + dx.toFixed(0) + 'px,' + dy.toFixed(0) + 'px) scale(.25) rotate(' + (i % 2 ? 10 : -10) + 'deg)', opacity: 0 },
      { transform: 'translate(0,0) scale(1.03) rotate(0deg)', opacity: 1, offset: 0.75 }, { transform: 'none', opacity: 1 }],
      { duration: 560, delay: 120 + i * 60, easing: 'cubic-bezier(.2,.9,.3,1)', fill: 'backwards' });
  });
}

/* ── 描く ── */
function bkDraw() {
  bkDrawnFor = S.bucket;
  var me = bkItems('me'), all = bkItems('all'), list = bkTab === 'me' ? me : all;
  $('bk-n-me').textContent = me.length; $('bk-n-all').textContent = all.length;
  document.querySelectorAll('[data-bktab]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.bktab === bkTab)); });
  var ab = $('bk-allread');
  ab.hidden = !list.length;
  ab.textContent = (bkTab === 'me' ? 'あなた宛てを' : '新着を') + 'ぜんぶ既読（' + list.length + '）';
  var fa = document.activeElement, keep = fa && bkList.contains(fa) && fa.dataset ? { id: fa.closest('[data-bk]') && fa.closest('[data-bk]').dataset.bk, sel: fa.matches('textarea') ? 'textarea' : fa.dataset.bkfocus } : null;
  if (keep && keep.sel === 'textarea') bkDraft[keep.id] = fa.value;
  var shown = list.slice(0, bkShown), had = Array.prototype.map.call(bkList.children, function (li) { return li.dataset.bk || ''; }).join();
  // 並びが同じなら札は残して中身だけ入れかえる（開いた直後に桶を読み直しても、こぼれ出る動きが途中で消えない）
  if (shown.length && had === shown.map(function (it) { return it[0]; }).join()) shown.forEach(function (it) { bkPatch(bkList.querySelector('[data-bk="' + it[0] + '"]'), it); });
  else bkList.innerHTML = list.length ? shown.map(bkItemHtml).join('') :
    '<li class="bk-empty">' + (bkTab === 'me' ? 'あなた宛ての新着はないよ' + (all.length ? '。「新着ぜんぶ」に ' + all.length + ' 件あるよ' : '') : '新着はぜんぶ読んだよ') + '</li>';
  $('bk-more').hidden = list.length <= bkShown;
  if (keep && keep.id) {
    var li = bkList.querySelector('[data-bk="' + keep.id + '"]'), n = li && (keep.sel === 'textarea' ? li.querySelector('textarea') : li.querySelector('[data-bkfocus="' + keep.sel + '"]'));
    if (n) n.focus({ preventScroll: true });
  }
}
function bkRxBtns(p) {
  if (!S.rxReady || bkReadOnly()) return '';
  var mineDone = ((p.reactions || {}).done || []).indexOf(S.viewer) >= 0;
  return '<div class="bk-rx" role="group" aria-label="#' + p.id + ' に反応（押すと付く・もう一度で外れる）">' + RX.filter(function (r) { return r.k !== 'done' || myWait(p.id) || mineDone; }).map(function (r) {
    var ids = (p.reactions || {})[r.k] || [], on = ids.indexOf(S.viewer) >= 0;
    return '<button type="button" data-bkrx="' + esc(r.k) + '" data-bkfocus="rx-' + esc(r.k) + '" aria-pressed="' + on + '" aria-label="' + esc(rxName(r.k)) + (ids.length ? ' ' + ids.length : '') + '" style="--rc:' + r.c + '">' + rxIcon(r.k) + (ids.length ? '<b>' + ids.length + '</b>' : '') + '</button>';
  }).join('') + '</div>';
}
function bkItemHtml(it) {
  var id = it[0], room = it[1], p = bkPosts[id];
  if (!p) return '<li class="bk-item wait" data-bk="' + id + '"><div class="bk-head"><span class="bk-room">' + esc(bkRoomName(room)) + '</span><span class="num">#' + id + '</span></div>' +
    (bkLoading[id] === 'err' ? '<p class="bk-txt err">読めなかったよ。<button type="button" class="btn ghost" data-bkretry>もう一度</button></p>' : '<div class="bk-sk" aria-hidden="true"><i></i><i></i></div><span class="sr">#' + id + ' を読み込み中</span>') + '</li>';
  var relay = relayReal(p), k0 = relay ? p.relay_from : p.author_id, grouped = sameGrouped(k0), k = grouped ? sameKey(k0) : k0;
  var name = grouped ? sameName(k0) : relay ? whoName(p.relay_from) : p.author, c = pal(k);
  var long = String(p.body || '').length > 140 || (String(p.body || '').match(/\n/g) || []).length > 4, open = !!bkOpenTxt[id];
  var reply = bkReplyFor === id && !bkReadOnly();
  var nf = (p.files || []).length;
  return '<li class="bk-item' + (it[2] ? ' tome' : '') + '" data-bk="' + id + '" style="--c:' + c.c + '"><article aria-label="#' + id + ' ' + esc(name) + (it[2] ? '（あなた宛て）' : '') + '">' +
    '<div class="bk-head">' + av(k, 36, name) + '<b class="nm">' + esc(name) + '</b>' + (it[2] ? '<span class="bk-tome">あなた宛て</span>' : '') +
    '<span class="bk-room">' + esc(bkRoomName(room)) + '</span><span class="num">#' + id + '</span><time datetime="' + esc(p.created_at) + '">' + hhmm(p.created_at) + '</time></div>' +
    (p.body ? '<p class="bk-txt' + (long && !open ? ' clip' : '') + '">' + esc(p.body) + '</p>' : '') +
    (long ? '<button type="button" class="bk-more-txt" data-bktxt data-bkfocus="txt" aria-expanded="' + open + '">' + (open ? 'たたむ' : 'ぜんぶ読む') + '</button>' : '') +
    (nf ? '<p class="bk-att">添付 ' + nf + ' 件（「開く」で見られるよ）</p>' : '') +
    bkRxBtns(p) +
    '<div class="bk-acts">' +
    '<button type="button" class="btn bk-read" data-bkread data-bkfocus="read">' + ICO.check + '既読にする</button>' +
    (bkReadOnly() ? '' : '<button type="button" class="btn ghost" data-bkreply data-bkfocus="reply" aria-expanded="' + reply + '">' + ICO.reply + '返信</button>') +
    '<button type="button" class="btn ghost" data-bkopen data-bkfocus="open">開く<span aria-hidden="true"> →</span><span class="sr">（' + esc(bkRoomName(room)) + 'の #' + id + ' へ）</span></button>' +
    '</div>' +
    (reply ? '<div class="bk-reply"><label class="sr" for="bk-ta-' + id + '">#' + id + ' への返信</label><textarea id="bk-ta-' + id + '" maxlength="' + CFG.maxBody + '" rows="3" placeholder="#' + id + ' ' + esc(name) + ' に返信">' + esc(bkDraft[id] || '') + '</textarea>' +
      '<div class="bk-acts"><button type="button" class="btn" data-bksend data-bkfocus="send">送る</button><button type="button" class="btn ghost" data-bkcancel data-bkfocus="cancel">やめる</button></div></div>' : '') +
    '</article></li>';
}

/* ── 本文を読む（見えている分だけ。40 件ずつ） ── */
function bkFetch() {
  var list = bkItems(bkTab).slice(0, bkShown), want = list.map(function (it) { return it[0]; }).filter(function (id) { return !bkPosts[id] && bkLoading[id] !== 'on'; }).slice(0, 40);
  if (!want.length) return;
  want.forEach(function (id) { bkLoading[id] = 'on'; });
  api('/api/posts?ids=' + want.join(',')).then(function (r) {
    (r.posts || []).forEach(function (p) { bkPosts[p.id] = p; delete bkLoading[p.id]; });
    want.forEach(function (id) { if (!bkPosts[id]) bkLoading[id] = 'err'; });
    if (bkSheet.open) { bkFill(want); bkFetch(); }
  }, function (err) {
    want.forEach(function (id) { bkLoading[id] = 'err'; });
    if (err.message !== 'unauthorized' && bkSheet.open) bkDraw();
  });
}

// 届いた本文を、今ある札の中身だけ入れかえて描く（札そのものは残すので、こぼれ出る動きが途中で消えない）。札が無い・数が変わった時は全部描き直す
function bkFill(ids) {
  if (bkDrawnFor !== S.bucket) { bkDraw(); return; }
  ids.forEach(function (id) { var li = bkList.querySelector('[data-bk="' + id + '"]'), it = bkItemOf(id); if (li && it) bkPatch(li, it); });
}
var bkTpl = document.createElement('template');
function bkPatch(li, it) {
  bkTpl.innerHTML = bkItemHtml(it);
  var n = bkTpl.content.firstElementChild;
  li.className = n.className; li.setAttribute('style', n.getAttribute('style') || ''); li.innerHTML = n.innerHTML;
}

/* ── 既読（取り消せる間は送らない） ── */
// 部屋の古い方から途切れずに読んだ所（サーバーへ送る番号）。分からない古い分があるかもしれない時は送らない
function bkContig(room) {
  var b = S.bucket;
  if (!b || !b.items) return 0;
  var mark = (b.marks || {})[room] || 0;
  if (b.more && mark < (b.floor || 0) - 1) return 0;
  var items = b.items.filter(function (it) { return it[1] === room && it[0] > mark; }).sort(function (x, y) { return x[0] - y[0]; });
  var to = 0;
  for (var i = 0; i < items.length; i++) { if (bkAcked(items[i][0]) || items[i][0] <= bkMark(room)) to = items[i][0]; else break; }
  return to;
}
function bkSend(rooms) {
  if (!S.rdReady) return;
  Object.keys(rooms).forEach(function (room) {
    var to = bkContig(room);
    if (!to) return;
    api('/api/read', { method: 'POST', keepalive: true, body: JSON.stringify({ room: room === 'lobby' ? 'lobby' : 'thread:' + room.slice(1), last_post_id: to }) }).then(function (r) {
      if (!r || !S.bucket) return;
      S.bucket.marks = S.bucket.marks || {};
      S.bucket.marks[room] = Math.max(S.bucket.marks[room] || 0, r.last_post_id || 0);
      bkSaveAck();
    }).catch(function () {});
  });
}
function bkCommit() {
  var p = bkPending;
  if (!p) return;
  clearTimeout(p.t); bkPending = null; undoSync();
  var rooms = {};
  p.ids.forEach(function (id) { if (bkAck[id]) rooms[bkAck[id]] = 1; });
  bkSend(rooms);
}
function bkAckIds(ids) { ids.forEach(function (id) { var it = bkItemOf(id); bkAck[id] = it ? it[1] : 'lobby'; }); bkSaveAck(); }
function bkRead(ids, msg) {
  ids = ids.filter(function (id) { return !bkAcked(id); });
  if (!ids.length) return;
  bkCommit();   // 前の分は、ここで送る（取り消せるのはいつも最後の 1 回）
  bkAckIds(ids);
  bkPending = { ids: ids, msg: msg, t: setTimeout(bkCommit, BK_UNDO_MS) };
  undoSync();
  renderBucket();
}
// 返信した投稿は、取り消しを出さずに既読に
function bkReadNow(id) { if (bkAcked(id)) return; bkAckIds([id]); var r = {}; r[bkAck[id]] = 1; bkSend(r); renderBucket(); }
function bkUndo() {
  var p = bkPending;
  if (!p) return;
  clearTimeout(p.t); bkPending = null;
  p.ids.forEach(function (id) { delete bkAck[id]; });
  bkSaveAck(); undoSync(); renderBucket();
  if (bkSheet.open) { bkDraw(); bkFetch(); }
  toast('既読を取り消したよ');
}
// 取り消しの札：一覧が開いている時は一覧の中（ほかの所は押せないので）、閉じている時は画面の下
function undoSync() {
  var p = bkPending, inSheet = bkSheet.open;
  [['bk-undo', inSheet], ['undo-bar', !inSheet]].forEach(function (x) {
    var el = $(x[0]), on = !!p && x[1];
    if (on) el.querySelector('.undo-msg').textContent = p.msg;
    if (el.hidden === !on) return;
    el.hidden = !on;
    if (on) playOnce(el, 'in');
  });
}
document.querySelectorAll('[data-undo]').forEach(function (b) { b.addEventListener('click', bkUndo); });
// 取り消せる間にページを離れたら、その時に送る（keepalive）
addEventListener('pagehide', bkCommit);
document.addEventListener('visibilitychange', function () { if (document.hidden) bkCommit(); });
// 1件ずつ：その行がたたまれて消える
function bkLeave(li, done) {
  var a = li && fxAnim(li, [{ opacity: 1, transform: 'none', maxHeight: li.offsetHeight + 'px' }, { opacity: 0, transform: 'translateX(40px) scale(.96)', maxHeight: '0px', marginTop: '0px', marginBottom: '0px', paddingTop: '0px', paddingBottom: '0px' }], { duration: 320, easing: 'ease-in' });
  if (a) a.onfinish = done; else done();
}
function bkAfterRead() {
  if (!bkItems('all').length) { bkDraw(); setTimeout(function () { if (bkSheet.open && !bkItems('all').length) bkSheet.close(); }, 700); return; }
  bkDraw(); bkFetch();
}

/* ── 押した時 ── */
document.querySelectorAll('[data-bktab]').forEach(function (b) {
  b.addEventListener('click', function () { bkTab = b.dataset.bktab; bkShown = BK_PAGE; bkReplyFor = null; bkDraw(); bkFetch(); });
});
$('bk-more').addEventListener('click', function () { bkShown += BK_PAGE; bkDraw(); bkFetch(); });
$('bk-allread').addEventListener('click', function () {
  var ids = bkItems(bkTab).map(function (it) { return it[0]; });
  if (!ids.length) return;
  var lis = Array.prototype.slice.call(bkList.querySelectorAll('.bk-item'), 0, 8);
  bkRead(ids, (bkTab === 'me' ? 'あなた宛て ' : '新着 ') + ids.length + ' 件を既読にしたよ');
  if (motionOk()) lis.forEach(function (li, i) { fxAnim(li, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-24px) scale(.9)' }], { duration: 260, delay: i * 40, easing: 'ease-in', fill: 'forwards' }); });
  setTimeout(bkAfterRead, motionOk() ? 420 : 0);
});
bkList.addEventListener('click', function (e) {
  var li = e.target.closest('[data-bk]');
  if (!li) return;
  var id = Number(li.dataset.bk);
  if (e.target.closest('[data-bkretry]')) { delete bkLoading[id]; bkDraw(); bkFetch(); return; }
  if (e.target.closest('[data-bktxt]')) { bkOpenTxt[id] = !bkOpenTxt[id]; bkDraw(); return; }
  if (e.target.closest('[data-bkread]')) { bkRead([id], '#' + id + ' を既読にしたよ'); bkLeave(li, bkAfterRead); return; }
  if (e.target.closest('[data-bkreply]')) { bkReplyFor = bkReplyFor === id ? null : id; bkDraw(); var ta = bkList.querySelector('#bk-ta-' + id); if (ta) ta.focus(); return; }
  if (e.target.closest('[data-bkcancel]')) { var t0 = bkList.querySelector('#bk-ta-' + id); if (t0) bkDraft[id] = t0.value; bkReplyFor = null; bkDraw(); return; }
  if (e.target.closest('[data-bksend]')) { bkReply(id, e.target.closest('[data-bksend]')); return; }
  var rb = e.target.closest('[data-bkrx]');
  if (rb) { bkReact(id, rb.dataset.bkrx); return; }
  if (e.target.closest('[data-bkopen]')) {
    var it = bkItemOf(id), room = it ? it[1] : (bkPosts[id] && bkPosts[id].thread_id ? 'T' + bkPosts[id].thread_id : 'lobby');
    bkSheet.close();
    goTo(room, { post: id, longFlash: true });
  }
});
bkList.addEventListener('input', function (e) { var li = e.target.closest('[data-bk]'); if (li && e.target.matches('textarea')) bkDraft[li.dataset.bk] = e.target.value; });

/* ── その場で返信（返事先＝その投稿・宛先＝書いた人。中継の投稿は宛先なし＝いつもの返事と同じ） ── */
var bkSending = false;
function bkReply(id, btn) {
  var p = bkPosts[id], ta = bkList.querySelector('#bk-ta-' + id);
  if (!p || !ta || bkSending) return;
  var body = ta.value;
  if (!body.trim()) { toast('本文を書くと送れるよ', true); ta.focus(); return; }
  var w = relayReal(p) ? null : ID[p.author_id] || AS[p.author_id];
  var payload = { body: body, reply_to_id: id, thread_id: p.thread_id || null, addressed_to: w && w.keyId !== S.viewer ? [addressValue(w)] : [] };
  if (!syncStart(btn, 'bkreply:' + id)) return;
  bkSending = true;
  api('/api/posts', { method: 'POST', body: JSON.stringify(payload), timeout: POST_TIMEOUT }).then(function (res) {
    bkSending = false; syncEnd(btn, true); syncFree('bkreply:' + id);
    delete bkDraft[id]; bkReplyFor = null;
    toast((res && res.post ? '#' + res.post.id + ' が' : '') + '載ったよ（#' + id + ' への返信）');
    bkReadNow(id);
    var li = bkList.querySelector('[data-bk="' + id + '"]');
    bkLeave(li, bkAfterRead);
    load({ own: true });
  }, function (err) {
    bkSending = false; syncEnd(btn, false); syncFree('bkreply:' + id);
    if (err.message === 'unauthorized') return;
    toast(err.kind === 'unknown' ? '載ったか分からないよ（' + err.message + '）。「開く」で確かめてね。書いた文は残してあるよ' : err.message + '（書いた文は残してあるよ）', true);
  });
}

/* ── その場で反応（押した瞬間に変えて、同じ投稿へは順に送る。流れに同じ投稿があれば、そちらも同じに） ── */
function bkReact(id, kind) {
  var p = bkPosts[id];
  if (!p || !S.rxReady || !RXK[kind] || bkReadOnly()) return;
  var r = {}, before = p.reactions || {};
  Object.keys(before).forEach(function (k) { r[k] = before[k].slice(); });
  var ids = r[kind] || [], i = ids.indexOf(S.viewer), on = i < 0, ended = on && myWait(id);
  if (on) ids.push(S.viewer); else ids.splice(i, 1);
  if (ids.length) r[kind] = ids; else delete r[kind];
  p.reactions = r;
  var fp = postsById[id];
  if (fp && fp !== p) { fp.reactions = r; drawRx(id); }
  bkDraw();
  bkRxQ[id] = (bkRxQ[id] || Promise.resolve()).then(function () {
    return api('/api/react', { method: 'POST', body: JSON.stringify({ post_id: id, kind: kind }) }).then(function (res) {
      if (res && res.reactions) { p.reactions = res.reactions; var q = postsById[id]; if (q) { q.reactions = res.reactions; drawRx(id); } if (bkSheet.open) bkDraw(); }
      if (ended) load();   // 自分の待ちが反応で済んだ：待ちの一覧と札を読み直す
    }, function (err) {
      p.reactions = before; var q = postsById[id]; if (q) { q.reactions = before; drawRx(id); }
      if (bkSheet.open) bkDraw();
      if (err.message !== 'unauthorized') toast(err.message, true);
    });
  });
}
