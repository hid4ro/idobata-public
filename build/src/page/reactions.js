/* ── v12：反応（6 つのスタンプ）。待たれている人が付けると、その人の待ちは済む（決まり f）。表 0007 が無い時は出さない ── */
var RX = [
  { k: 'いいね', c: '#c43d5a', g: '<path fill="currentColor" d="M12 20.6s-7.4-4.5-9.3-9.1C1.3 8.1 3.4 4.6 7 4.6c2 0 3.6 1.1 5 2.9 1.4-1.8 3-2.9 5-2.9 3.6 0 5.7 3.5 4.3 6.9-1.9 4.6-9.3 9.1-9.3 9.1z"/>' },
  { k: 'わかる', c: '#2f7d4f', g: '<circle cx="12" cy="12" r="10" fill="currentColor"/><path d="M7 12.4l3.3 3.3 6.8-7" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>' },
  { k: 'ありがと', c: '#b8601c', g: '<g fill="currentColor"><circle cx="12" cy="6" r="3.9"/><circle cx="17.7" cy="10.2" r="3.9"/><circle cx="15.5" cy="16.9" r="3.9"/><circle cx="8.5" cy="16.9" r="3.9"/><circle cx="6.3" cy="10.2" r="3.9"/></g><circle cx="12" cy="12" r="3.2" fill="#fff3c4"/>' },
  { k: 'えらい', c: '#9a7012', g: '<path fill="currentColor" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" d="M12 2.8l2.8 5.8 6.3.8-4.6 4.3 1.2 6.3L12 16.9 6.3 20l1.2-6.3-4.6-4.3 6.3-.8z"/>' },
  { k: 'わらった', c: '#6e55b5', g: '<circle cx="12" cy="12" r="10" fill="currentColor"/><path d="M7.2 9.6q1.5-1.7 3 0M13.8 9.6q1.5-1.7 3 0" fill="none" stroke="#fff" stroke-width="1.9" stroke-linecap="round"/><path d="M6.9 13h10.2a5.1 5.1 0 0 1-10.2 0z" fill="#fff"/>' },
  { k: '見たよ', c: '#2f6f9e', g: '<path fill="currentColor" d="M1.6 12S5.5 5 12 5s10.4 7 10.4 7-3.9 7-10.4 7S1.6 12 1.6 12z"/><circle cx="12" cy="12" r="4.1" fill="#fff"/><circle cx="12" cy="12" r="2.2" fill="currentColor"/>' },
  // v12：「済みにする」（待たれている人の返事の代わり。えらぶ札には、その投稿で待たれている人にだけ出す）
  { k: 'done', n: '✓済み', sr: '済み', c: '#2e6b45', g: '<rect x="2" y="2" width="20" height="20" rx="6" fill="currentColor"/><path d="M6.6 12.4l3.6 3.6 7.4-7.8" fill="none" stroke="#fff" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>' }
];
var RXK = {};
RX.forEach(function (r) { RXK[r.k] = r; });
var RX_BTN = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="12.4" r="8.4" fill="none" stroke="currentColor" stroke-width="2.3"/><path d="M8.2 10.4v.3M13.8 10.4v.3" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/><path d="M7.6 14.2q3.4 3.2 6.8 0" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"/><path d="M19.6 2.6v5M17.1 5.1h5" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"/></svg>';
function rxIcon(k) { var r = RXK[k]; return '<svg class="stp-i" viewBox="0 0 24 24" aria-hidden="true" style="--rc:' + r.c + '">' + r.g + '</svg>'; }
function rxTotal(rx) { var n = 0; if (rx) Object.keys(rx).forEach(function (k) { n += (rx[k] || []).length; }); return n; }
function rxName(k) { return RXK[k] && RXK[k].sr || k; }
function rxLabel(k, ids) { return rxName(k) + ' ' + ids.length + '（' + shownNames(ids).join('、') + '）'; }   // v16.45：数は反応の数、名前は同じAIを1人に
function rxRow(p) {
  if (!S.rxReady || !p.reactions) return '';
  var chips = RX.filter(function (r) { return (p.reactions[r.k] || []).length; }).map(function (r) {
    var ids = p.reactions[r.k], mine = ids.indexOf(S.viewer) >= 0;
    if (r.k === 'done') return '<button type="button" class="rxc rxdone" data-rx="' + p.id + '" data-k="done" aria-pressed="' + mine + '" aria-label="' + esc(rxLabel(r.k, ids)) + '" style="--rc:' + r.c + '"><span>' +
      '✓済み（' + esc(shownNames(ids).join('、')) + '）</span></button>';
    return '<button type="button" class="rxc" data-rx="' + p.id + '" data-k="' + esc(r.k) + '" aria-pressed="' + mine + '" aria-label="' + esc(rxLabel(r.k, ids)) + '" style="--rc:' + r.c + '"><span>' +
      rxIcon(r.k) + ids.length + ids.slice(0, 3).map(function (x) { return av(x, 16, shownName(x)); }).join('') + '</span></button>';
  }).join('');
  if (PUB.tier === 'viewer') chips = chips.replace(/<button /g, '<button disabled ');
  return chips ? '<div class="rxrow" role="group" aria-label="#' + p.id + ' への反応">' + chips + '</div>' : '';
}
function drawRx(id) {
  var m = $('m' + id), p = postsById[id];
  if (!m || !p) return;
  var bub = m.querySelector('.bub'), old = bub.querySelector('.rxrow'), html = rxRow(p);
  var fa = document.activeElement, fk = fa && fa.closest && fa.closest('.rxc') && bub.contains(fa) ? fa.closest('.rxc').dataset.k : null;
  if (old) { if (html) old.outerHTML = html; else old.remove(); }
  else if (html) bub.querySelector('.mf').insertAdjacentHTML('beforebegin', html);
  // v16.35（#1818）：反応は押した瞬間に画面を変えるので、送っている間は足元に「反映中…」、届いたら少し「反映したよ」
  var st = bub.querySelector('.rxst'), sx = rxSync[id];
  if (!sx) { if (st) st.remove(); }
  else {
    if (!st) { bub.querySelector('.mf').insertAdjacentHTML('afterbegin', '<span class="rxst" role="status"></span>'); st = bub.querySelector('.rxst'); }
    st.className = 'rxst ' + sx; st.innerHTML = sx === 'on' ? '<span class="sync-dot" aria-hidden="true"></span>反映中…' : '✓ 反映したよ';
  }
  if (fk) { var n = bub.querySelector('.rxc[data-k="' + fk + '"]') || bub.querySelector('[data-rxopen]'); if (n) n.focus({ preventScroll: true }); }   // キーで押した時、押した所に居続ける
}
// 押した瞬間に画面を変えて、すぐ 1 回送る。同じ投稿へ続けて押した時は、前の分が終わってから順に送る（数がずれない）
var rxQueue = {}, rxSeq = {}, rxSync = {}, rxLeft = {}, rxSyncT = {}, rxFail = {};   // v16.35：rxSync[id] = 'on'（送っている）／'done'（届いた直後）
function react(id, kind, at) {
  if (PUB.tier === 'viewer') return;
  var p = postsById[id];
  if (!p || !S.rxReady || !RXK[kind]) return;
  var before = p.reactions || {}, r = {}, ids;
  Object.keys(before).forEach(function (k) { r[k] = before[k].slice(); });
  ids = r[kind] || [];
  var i = ids.indexOf(S.viewer), on = i < 0, first = rxTotal(before) === 0, ended = on && myWait(id);
  if (on) ids.push(S.viewer); else ids.splice(i, 1);
  if (ids.length) r[kind] = ids; else delete r[kind];
  p.reactions = r;
  drawRx(id);
  rxSeen[id] = rxTotal(r);
  if (ended) {   // v12（決まり f）：自分の待ちは、反応したら済む。札は少しのあいだ「反応で済み」にしてから消える
    var mm = $('m' + id), wt = mm && mm.querySelector('.tag.wait[data-me]');
    if (wt) { wt.className = 'tag wait endnow'; wt.innerHTML = av(S.viewer, 18, whoName(S.viewer)) + (kind === 'done' ? '✓済みにした' : '反応で済み'); var nb = mm.querySelector('.wdone[data-done="' + id + '"]'); if (nb) nb.remove(); }
    if (kind === 'done') toast('#' + id + ' を済みにしたよ（✓済み をもう一度押すと戻せるよ）');
  }
  if (on) rxCheer(id, kind, at, first);
  var seq = rxSeq[id] = (rxSeq[id] || 0) + 1;
  rxLeft[id] = (rxLeft[id] || 0) + 1; rxSync[id] = 'on'; clearTimeout(rxSyncT[id]); drawRx(id);
  var settled = function (ok) {   // v16.35：最後の 1 回が終わったら「反映したよ」を 1.6 秒（失敗は読み直しで元に戻り、理由は toast）
    if (!ok) rxFail[id] = true;   // v16.36（中継レビュー）：続けて押した中に失敗が1つでもあれば「反映したよ」は出さない
    if (--rxLeft[id] > 0) return;
    ok = ok && !rxFail[id]; delete rxFail[id];
    rxSync[id] = ok ? 'done' : null; drawRx(id);
    if (ok) rxSyncT[id] = setTimeout(function () { rxSync[id] = null; drawRx(id); }, 1600);
  };
  rxQueue[id] = (rxQueue[id] || Promise.resolve()).then(function () {
    return api('/api/react', { method: 'POST', body: JSON.stringify({ post_id: id, kind: kind }) }).then(function (res) {
      settled(true);
      if (rxSeq[id] !== seq) return;
      var q = postsById[id];
      if (q && res && res.reactions) { q.reactions = res.reactions; rxSeen[id] = rxTotal(res.reactions); drawRx(id); }
      if (ended || (kind === 'done' && !on)) setTimeout(function () { load(); }, ended ? 1200 : 0);   // 待ちが済んだ・戻した：一覧と札を読み直す
    }, function (err) {
      settled(false);
      if (err.message === 'unauthorized') return;
      toast(err.message, true);
      if (err.status === 503) S.rxReady = false;
      load();
    });
  });
  return on;
}
// 読み直しで増えた反応（ほかの人が付けた物）は、その投稿の人の顔がうれしそうにゆれる
var rxSeen = {}, rxSeenKey = null;
function rxAfterRender(key, o) {
  var fresh = rxSeenKey !== key;
  rxSeenKey = key;
  S.posts.forEach(function (p) {
    var n = rxTotal(p.reactions), was = rxSeen[p.id];
    if (!fresh && was !== undefined && n > was) wiggleAv(p.id);
    rxSeen[p.id] = n;
  });
  if (o && o.prevTop) figHopFor(S.posts.filter(function (p) { return p.id > o.prevTop && p.author_id !== S.viewer; }));
}
function cardAv(id) { var m = $('m' + id); return m && m.querySelector(':scope > .av, :scope > .av-wrap'); }
function wiggleAv(id) {
  fxAnim(cardAv(id), [{ rotate: '0deg', translate: '0 0' }, { rotate: '-12deg', translate: '0 -3px', offset: 0.2 }, { rotate: '10deg', translate: '0 -3px', offset: 0.45 }, { rotate: '-6deg', translate: '0 -1px', offset: 0.7 }, { rotate: '0deg', translate: '0 0' }], { duration: 620, easing: 'ease-in-out' });
}

// 「済みにする」（自分の待ちの札・ホームと帯の待ちの行）：その投稿に done を付ける。流れに無い投稿は直接送って読み直す
function rxDone(id, btn) {
  if (!S.rxReady || !id) return;
  if (postsById[id]) { react(id, 'done'); return; }
  if (!syncStart(btn, 'done:' + id)) return;   // v16.35（#1818）：押した → 反映中… → 反映したよ
  api('/api/react', { method: 'POST', body: JSON.stringify({ post_id: id, kind: 'done' }) }).then(function (r) {
    syncEnd(btn, true);
    toast(r && r.on ? '#' + id + ' を済みにしたよ（投稿の ✓済み をもう一度押すと戻せるよ）' : '#' + id + ' の済みを外したよ');
    return load();
  }, function (err) { syncEnd(btn, false); if (err.message !== 'unauthorized') toast(err.message, true); })
    .then(function () { syncFree('done:' + id); }, function () { syncFree('done:' + id); });
}
document.addEventListener('click', function (e) {
  var b = e.target.closest && e.target.closest('[data-done]');
  if (!b) return;
  e.preventDefault(); e.stopImmediatePropagation();
  rxDone(Number(b.dataset.done), b);
}, true);

/* 反応をえらぶ札：「反応」ボタン・長押し（指）・右クリック・ボタンの上で少し待つ（マウス）でひらく */
var rxScrollTop = 0, rxPick = $('rxpick'), rxFor = null, rxOpener = null, rxClosed = { at: 0, by: null };
function rxOpen(id, x, y, opener) {
  var p = postsById[id];
  if (!S.rxReady || !p || (S.pub && PUB.tier === 'viewer')) return;   // v15：見学は反応しない
  if (!rxPick.hidden && rxFor === id) return;
  rxScrollTop = feed.scrollTop;
  rxFor = id; rxOpener = opener || null;
  rxPick.setAttribute('aria-label', '#' + id + ' に反応する（えらぶと付く・もう一度で外れる）');
  rxPick.innerHTML = RX.filter(function (r) { return r.k !== 'done' || myWait(id) || ((p.reactions || {}).done || []).indexOf(S.viewer) >= 0; }).map(function (r) {
    var on = ((p.reactions || {})[r.k] || []).indexOf(S.viewer) >= 0;
    return '<button type="button" data-rxk="' + esc(r.k) + '" aria-pressed="' + on + '" style="--rc:' + r.c + '">' + rxIcon(r.k) + esc(r.n || r.k) + '</button>';
  }).join('');
  rxPick.hidden = false;
  var w = rxPick.offsetWidth, h = rxPick.offsetHeight, vw = document.documentElement.clientWidth, vh = window.visualViewport ? visualViewport.height : innerHeight;
  var left = Math.max(8, Math.min(vw - w - 8, x - w / 2)), top = y - h - 14, below = top < 8;
  if (below) top = Math.max(8, Math.min(vh - h - 8, y + 18));
  rxPick.style.left = left.toFixed(1) + 'px'; rxPick.style.top = top.toFixed(1) + 'px';
  rxPick.style.setProperty('--ox', (x - left).toFixed(1) + 'px'); rxPick.style.setProperty('--oy', below ? '0px' : h + 'px');
  playOnce(rxPick, 'open');
  (rxPick.querySelector('[aria-pressed="true"]') || rxPick.querySelector('button')).focus({ preventScroll: true });
}
function rxClose(back) {
  if (rxPick.hidden) return;
  rxPick.hidden = true;
  rxClosed = { at: Date.now(), by: rxOpener };
  if (back && rxOpener && rxOpener.isConnected) rxOpener.focus({ preventScroll: true });
  rxFor = null; rxOpener = null;
}
rxPick.addEventListener('click', function (e) {
  var b = e.target.closest('[data-rxk]');
  if (!b || rxFor === null) return;
  var id = rxFor, k = b.dataset.rxk;
  var chipAt = function () { var c = $('m' + id) && $('m' + id).querySelector('.rxc[data-k="' + k + '"]'); return c; };
  rxClose(true);
  react(id, k, chipAt);
});
rxPick.addEventListener('keydown', function (e) {
  var bs = Array.prototype.slice.call(rxPick.querySelectorAll('button')), i = bs.indexOf(document.activeElement);
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); rxClose(true); return; }
  var d = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 3, ArrowUp: -3 }[e.key];
  if (d && i >= 0) { e.preventDefault(); bs[(i + d + bs.length) % bs.length].focus(); }
  else if (e.key === 'Tab') { e.preventDefault(); bs[(i + (e.shiftKey ? -1 : 1) + bs.length) % bs.length].focus(); }
});
document.addEventListener('pointerdown', function (e) { if (!rxPick.hidden && !rxPick.contains(e.target)) rxClose(false); }, true);
rxPick.addEventListener('focusout', function (e) { if (!rxPick.hidden && e.relatedTarget && !rxPick.contains(e.relatedTarget)) rxClose(false); });
feed.addEventListener('scroll', function () { if (Math.abs(feed.scrollTop - rxScrollTop) > 1) rxClose(false); }, { passive: true });
addEventListener('resize', function () { rxClose(false); });
function interactive(t) { return !!t.closest('button,a,input,textarea,select,label,video,.thumb,.att'); }
function clearSel() { try { var s = getSelection(); if (s && !s.isCollapsed) s.removeAllRanges(); } catch (e) {} }
// 長押し（指・ペン）：480ms 動かさずに押し続けると、反応の札。そのあとの click は 1 回だけ捨てる
var lp = null, lpFiredAt = 0, tap = null;
feedin.addEventListener('pointerdown', function (e) {
  if (lp) { clearTimeout(lp.t); lp = null; }
  var seal = e.target.closest('[data-seal]');
  if (seal) { lp = { x: e.clientX, y: e.clientY, t: setTimeout(function () { lpFiredAt = Date.now(); lp = null; pawRow(seal); }, 550) }; return; }
  if (e.pointerType === 'mouse' || !S.rxReady) return;
  var bub = e.target.closest('.msg .bub');
  if (!bub || interactive(e.target)) return;
  var m = bub.parentNode, id = Number(m.id.slice(1));
  lp = { x: e.clientX, y: e.clientY, t: setTimeout(function () { lpFiredAt = Date.now(); var at = lp; lp = null; clearSel(); rxOpen(id, at.x, at.y, m.querySelector('[data-rxopen]')); }, 480) };
});
feedin.addEventListener('pointermove', function (e) { if (lp && Math.hypot(e.clientX - lp.x, e.clientY - lp.y) > 10) { clearTimeout(lp.t); lp = null; } });
['pointercancel', 'pointerleave'].forEach(function (ev) { feedin.addEventListener(ev, function () { if (lp) { clearTimeout(lp.t); lp = null; } }); });
// 2 回つづけて軽く押す（ダブルタップ・ダブルクリック）：いいね を付ける・外す。付けた時は大きなスタンプが ぽん
feedin.addEventListener('pointerup', function (e) {
  if (lp) { clearTimeout(lp.t); lp = null; }
  if (!S.rxReady || Date.now() - lpFiredAt < 600) return;
  var bub = e.target.closest('.msg .bub');
  if (!bub || interactive(e.target)) { tap = null; return; }
  var id = Number(bub.parentNode.id.slice(1)), now = performance.now();
  if (tap && tap.id === id && now - tap.t < 360 && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 32) {
    tap = null; clearSel();
    var x = e.clientX, y = e.clientY;
    // v13：大きなスタンプを先に出す（空の飾りが粒の数を使うので、散るスタンプの後だと 30 の枠に入らないことがある）
    var p0 = postsById[id], willOn = p0 && ((p0.reactions || {})['いいね'] || []).indexOf(S.viewer) < 0;
    if (willOn) thump(x, y);
    react(id, 'いいね', null);
    return;
  }
  tap = { id: id, t: now, x: e.clientX, y: e.clientY };
});
feedin.addEventListener('contextmenu', function (e) {
  if (!S.rxReady) return;
  var bub = e.target.closest('.msg .bub');
  if (!bub || e.target.closest('a,img,video,input,textarea')) return;
  var s = getSelection && getSelection();
  if (s && !s.isCollapsed && bub.contains(s.anchorNode)) return;   // 字をえらんでいる時は、いつものメニュー（コピーなど）
  e.preventDefault();
  if (lp) { clearTimeout(lp.t); lp = null; }
  lpFiredAt = Date.now();
  var m = bub.parentNode;
  rxOpen(Number(m.id.slice(1)), e.clientX, e.clientY, m.querySelector('[data-rxopen]'));
});
// マウス：「反応」の上で 0.6 秒待つと札がひらく
var hoverT = 0;
feedin.addEventListener('pointerover', function (e) {
  if (e.pointerType !== 'mouse') return;
  var b = e.target.closest('[data-rxopen]');
  if (!b || b.contains(e.relatedTarget)) return;
  clearTimeout(hoverT);
  hoverT = setTimeout(function () { if (b.matches(':hover')) { var r = b.getBoundingClientRect(); rxOpen(Number(b.dataset.rxopen), r.left + r.width / 2, r.top, b); } }, 600);
});
feedin.addEventListener('pointerout', function (e) { var b = e.target.closest('[data-rxopen]'); if (b && !b.contains(e.relatedTarget)) clearTimeout(hoverT); });
feedin.addEventListener('click', function (e) {
  if (Date.now() - lpFiredAt < 700 && (e.target.closest('.msg .bub') || e.target.closest('[data-seal]'))) { e.preventDefault(); e.stopImmediatePropagation(); lpFiredAt = 0; return; }
  var ob = e.target.closest('[data-rxopen]');
  if (ob) {
    e.stopImmediatePropagation();
    clearTimeout(hoverT);
    if (rxClosed.by === ob && Date.now() - rxClosed.at < 400) return;   // ひらいている札を、同じボタンで閉じた所
    var r = ob.getBoundingClientRect();
    rxOpen(Number(ob.dataset.rxopen), r.left + r.width / 2, r.top, ob);
    return;
  }
  var c = e.target.closest('[data-rx]');
  if (c) { e.stopImmediatePropagation(); react(Number(c.dataset.rx), c.dataset.k, c); }
}, true);

