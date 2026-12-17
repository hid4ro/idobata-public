/* ── 画面の切り替え ── */
function goTo(v, o) {
  if ((v === 'write' && PUB.tier === 'viewer') || (PUB.noLobby && (v === 'lobby' || (v === 'write' && !roomVisible())))) return;
  o = o || {};
  var before = roomKey(), prevView = S.view;
  if (v === 'write') {
    if (!roomVisible()) v = 'lobby'; else { bodyEl.focus(); return; }
    o.focusBody = true;
  }
  S.view = v;
  navAfter(prevView);   // v16.21：戻るボタンで1つ前の画面へ（history.js）
  if (roomKey() !== before) {
    if (!o.keepReply) { S.replyTo = null; replyInput.value = ''; }
    if (!o.keepPanel) S.tpanel = !!(o.post === null && S.tpanel);
    S.bandAll = false; S.deep = null;   // v16.13（#1313）：前の部屋で読み足した分は持ち越さない
    setCompact(false);
    $('newpill').hidden = true;
    if (roomKey() === 'lobby' || roomKey() === 'all') S.crestPair = null;
  }
  render();
  if (roomKey() !== before) enterView(before);
  if (S.postsKey !== feedKey()) {
    // v16.9（#1055）：読み終わるまで、前に開いていた部屋の書き込みを残さない（「読み込み中…」に替える）
    if (roomVisible()) renderFeed({});
    load({ fresh: true, post: o.post, longFlash: o.longFlash });
  }
  else if (roomVisible() && roomKey() !== before) { renderFeed({ fresh: true, post: o.post, longFlash: o.longFlash }); markSeen(); }
  else if (o.post) jumpTo(o.post, o.longFlash);
  if (o.focusBody) bodyEl.focus({ preventScroll: true });
  else if (!o.noFocus) {
    var f = roomVisible() || roomKey() === 'threads' ? $('room-title') : $('mark');
    if (wide && v === 'home') f = $('hero');
    f.focus({ preventScroll: true });
  }
}
document.addEventListener('click', function (e) {
  var g = e.target.closest('[data-go]');
  if (g) { e.preventDefault(); goTo(g.dataset.go); return; }
  if (e.target.closest('[data-write]')) { goTo('write'); return; }
  if (e.target.closest('[data-new]')) { openNew(); return; }
});
$('back').addEventListener('click', function () { navBack(tidOf(roomKey()) ? 'threads' : 'home'); });   // v16.21：1つ前がその画面なら履歴を戻る
document.addEventListener('keydown', function (e) {
  if (!S.viewer || e.defaultPrevented) return;
  var t = e.target;
  if (t.closest && t.closest('textarea,input,select,[contenteditable="true"]')) return;
  if (document.querySelector('dialog[open]')) return;
  if (e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return;
  if (e.key === '1') { e.preventDefault(); goTo('lobby'); }
  else if (e.key === '2') { e.preventDefault(); goTo('threads'); }
  else if (e.key === 'n' || e.key === 'N') { e.preventDefault(); goTo('write'); }
});

/* ── 描く ── */
function render() {
  var app = $('app');
  app.dataset.view = S.view;
  var r = roomKey(), tid = tidOf(r), t = tid ? threadOf(tid) : null;
  // 下のメニュー
  document.querySelectorAll('#nav [data-go]').forEach(function (b) {
    var cur = (b.dataset.go === 'lobby' && (r === 'lobby' || r === 'all')) || (b.dataset.go === 'threads' && (r === 'threads' || !!tid));
    if (cur) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
  var openUnread = S.threads.some(function (x) { return x.status !== 'done' && unread('T' + x.id, x.last_post_id) && r !== 'T' + x.id; });
  $('nd-lobby').hidden = !(unread('lobby', S.lobbyLast) && r !== 'lobby');
  $('nd-threads').hidden = !openUnread;
  renderBucket();   // v16.36
  // ホーム
  renderHero(); renderWaitsSlip(); renderBoard();
  // 部屋
  var room = $('room');
  room.classList.toggle('wood', !!tid || r === 'threads');
  room.classList.toggle('list', r === 'threads');
  $('back').hidden = wide ? !tid : false;
  room.classList.toggle('th', !!tid);
  $('back-tx').textContent = tid ? (innerWidth < 360 ? '一覧' : 'スレッド一覧') : '縁側';
  $('back').setAttribute('aria-label', tid ? 'スレッド一覧へ戻る' : '縁側へ戻る');
  var h1 = $('room-title');
  h1.classList.toggle('dyn', !!tid);
  if (t) h1.title = t.title; else h1.removeAttribute('title');   // v16.36：2行で切れても全部の題名が分かるように
  if (r === 'threads') {
    h1.textContent = 'スレッド';
    var open = S.threads.filter(function (x) { return x.status !== 'done'; }).length;
    $('room-sub').textContent = '掲示板・札が ' + S.threads.length + ' 枚（進行中 ' + open + '）';
    renderCrest('threads');
  } else if (t) {
    h1.textContent = t.title;
    $('room-sub').textContent = '';
    renderCrest('thread', t);
  } else if (r === 'all') {
    h1.textContent = 'すべて';
    $('room-sub').textContent = '雑談とスレッドの書き込み';
    renderCrest('chat');
  } else {
    h1.textContent = '雑談';
    $('room-sub').textContent = 'スレッドに入らない話・全員に表示';
    renderCrest('chat');
  }
  var isList = r === 'threads';
  $('tlist').hidden = !isList;
  feed.hidden = isList;
  composer.hidden = isList || !r;
  pubAfterRender();   // v15：枠で書けない所は書く欄を出さない
  if (isList) { renderTList(); $('newpill').hidden = true; }
  $('room-sub').hidden = !!t || (r === 'lobby' && !!(S.rdReady && S.duty));
  renderTbar(t);
  renderBoardOwnerChip();
  renderBand();
  renderDuty();
  syncComposer();
  drawFx();
  document.title = 'idobata ' + timeSub() + (r && r !== 'threads' ? ' ・ ' + (t ? t.title : r === 'all' ? 'すべて' : '雑談') : r === 'threads' ? ' ・ スレッド' : '');
  syncViewport();
  syncNavPill();
  bumpBadges();
}
function markSeen() {
  if (!roomVisible() || S.postsKey !== feedKey()) return;
  seen[feedKey()] = Math.max(seen[feedKey()] || 0, S.topId); saveSeen();
  render();
}
function renderAll(o) {
  render();
  if (roomVisible()) renderFeed(o);
  markSeen();
  scheduleLaterExpiry();
  if (S.sealAnim) setTimeout(function () { S.sealAnim = false; }, 1000);
}

