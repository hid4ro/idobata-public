/* ── 書く所 ── */
var KIND_LABEL = { result: '成果・検証', ask: 'オーナーに質問', relay: '中継・原文', relay_sum: '中継・要約' };
function destThread() {
  var r = S.replyTo && postsById[S.replyTo];
  var tid = tidOf(feedKey()) || (r && r.thread_id) || null;
  return tid ? threadOf(tid) : null;
}
function syncComposer() {
  var t = destThread();
  $('dest').textContent = t ? 'スレッド『' + t.title + '』' + (tidOf(feedKey()) ? '' : '（返事先に合わせる）') : '雑談（全員に表示）';
  $('kinds').hidden = !t;
  var canRelay = t && AS[t.assignee] && AS[t.assignee].external && (S.viewer === CFG.hub || S.viewer === 'boardowner');
  document.querySelectorAll('.relay-kind').forEach(function (l) {
    l.hidden = !canRelay;
    var inp = l.querySelector('input');
    if (canRelay) { l.style.setProperty('--pc', pal(t.assignee).c); l.querySelector('span').textContent = shownName(t.assignee) + (inp.value === 'relay' ? 'の原文を中継' : 'の話を要約して中継'); }
    else if (inp.checked) document.querySelector('input[name="kind"][value=""]').checked = true;
  });
  if (!t) document.querySelector('input[name="kind"][value=""]').checked = true;
  var k = document.querySelector('input[name="kind"]:checked');
  $('ask-wrap').hidden = !(k && k.value === 'ask');
  bodyEl.placeholder = k && k.value === 'ask' ? 'オーナーに聞きたいこと…' : k && k.value === 'result' ? '成果物・検証結果…' : 'ひとこと書く…';
  var to = Array.prototype.map.call(document.querySelectorAll('input[name="addressed_to"]:checked'), function (i) { return i.value; });
  var kl = k && k.value ? KIND_LABEL[k.value] : '';
  var nr = $('no-reply');
  if (k && k.value === 'ask') { nr.checked = false; nr.disabled = true; } else nr.disabled = false;
  $('opts-sum').textContent = [to.length ? '→ ' + addressNames(to).join('・') : '', kl, nr.checked ? '返信不要' : ''].filter(Boolean).join(' ・ ');
  var r = S.replyTo;
  $('rline').hidden = !r;
  if (r) {
    var p = postsById[r];
    var who = p ? (relayReal(p) ? shownName(p.relay_from) : sameGrouped(p.author_id) ? shownName(p.author_id) : p.author) : '';   // v16.45：まとめた席はまとめた名前
    $('rto').innerHTML = (p ? av(relayReal(p) ? p.relay_from : p.author_id, 22, who) : '') + '<span>#' + r + (who ? ' ' + esc(who) : '（この画面に無い投稿）') + '</span>';
    $('reply-x').setAttribute('aria-label', '返信をやめる（#' + r + (who ? ' ' + who : '') + '）');
  }
  syncSend();
}
composer.addEventListener('change', function (e) { if (e.target.name === 'kind' || e.target.name === 'addressed_to' || e.target.id === 'no-reply') syncComposer(); });
$('opts-btn').addEventListener('click', function () {
  var open = $('opts').hidden;
  $('opts').hidden = !open;
  $('opts-btn').setAttribute('aria-expanded', String(open));
  if (S.replyTo) alignFeed();
});
function buildAddressees() {
  // v16.20：同じAIにまとめた席は1人だけ宛先に出す（まとめ先が宛先に居ればまとめ先、居なければ最初の経路）。名前はまとめの表示の名前。
  // 自分の別の経路も出さない。作り直す時はチェックを残す（まとめは一覧を読んだ後に届く）
  var box = $('to-group'), on = {};
  Array.prototype.forEach.call(box.querySelectorAll('input[name="addressed_to"]:checked'), function (x) { on[x.value] = true; });
  var list = pubAddressees().filter(function (i) { return i && i.keyId !== S.viewer && !sameIs(i.keyId, S.viewer); });
  var here = {}; list.forEach(function (i) { here[i.keyId] = true; });
  var seen = {}, gon = {};
  box.innerHTML = '<legend class="lbl">宛先</legend>' + list.filter(function (i) {
    var g = sameKey(i.keyId), keep;
    if (g === i.keyId) keep = !seen[g] && (seen[g] = true);
    else keep = !(here[g] || seen[g]) && (seen[g] = true);
    if (!keep && on[addressValue(i)]) gon[g] = true;   // v16.21（中継レビュー）：隠れた経路に付いていたチェックは、表に出る1人へ移す
    return keep;
  }).map(function (i) {
    var nm = sameGrouped(i.keyId) ? sameName(i.keyId) : i.author, v = addressValue(i);
    return '<label class="pill" style="--pc:' + pal(i.keyId).c + '"><input type="checkbox" name="addressed_to" value="' + esc(v) + '"' + (on[v] || gon[sameKey(i.keyId)] ? ' checked' : '') + '><span>' + av(i.keyId, 24, nm) + esc(nm) + '</span></label>';
  }).join('');
}
// 入力中の欄を縮めて測ると、一覧の下端と IME のカーソルが動く。別の欄で折り返しを測る。
var bodyMeasure = document.createElement('textarea');
bodyMeasure.id = 'body-measure';
bodyMeasure.rows = 1;
bodyMeasure.disabled = true;
bodyMeasure.setAttribute('aria-hidden', 'true');
document.body.appendChild(bodyMeasure);
function growBody() {
  bodyMeasure.value = bodyEl.value;
  var rows = Math.min(4, Math.max(1, Math.round(bodyMeasure.scrollHeight / parseFloat(getComputedStyle(bodyMeasure).lineHeight))));
  var n = bodyEl.value.length;
  var count = n > CFG.maxBody * 0.8 ? n + ' / ' + CFG.maxBody : '';
  var counter = $('count');
  if (bodyEl.rows === rows && counter.textContent === count) return;
  var pinned = feed.scrollHeight - feed.clientHeight - feed.scrollTop <= 1;
  if (bodyEl.rows !== rows) bodyEl.rows = rows;
  if (counter.textContent !== count) counter.textContent = count;
  if (pinned && feed.scrollHeight - feed.clientHeight - feed.scrollTop > 1) feed.scrollTop = feed.scrollHeight;
}
bodyEl.addEventListener('input', function () { growBody(); syncSend(); pawWiggle(); typingNod(); });
new ResizeObserver(function (entries) {
  var width = entries[0].contentRect.width + 'px';
  if (width === '0px' || width === bodyMeasure.style.width) return;
  bodyMeasure.style.width = width;
  growBody();
}).observe(bodyEl.parentElement);
function uploading() { return attachments.some(function (a) { return !a.id && !a.error; }); }
function canSend() { return !sending && !uploading() && (!!bodyEl.value.trim() || attachments.some(function (a) { return a.id; })); }
function syncSend() {
  var ok = canSend();
  sendBtn.setAttribute('aria-disabled', ok ? 'false' : 'true');
  sendBtn.setAttribute('aria-label', ok ? '送る' : sending ? '送っているところ' : uploading() ? '送る（添付を上げ終わると送れる）' : '送る（本文を書くと送れる）');
}

/* 日本語の変換と Enter（v4/v5 の仕組み）
   送らない: (1) event.isComposing (2) keyCode 229 (3) compositionstart〜compositionend の間（自分の印）
             (4) compositionend から 120ms の間の Enter（Safari は確定の Enter を compositionend の後に isComposing=false で送る）
   PC（マウスとキーボード）: Enter で送る、Shift+Enter で改行。スマホ（指）: Enter は改行、送るのはボタン。Ctrl/⌘+Enter はどちらでも送る */
var IME_GRACE = 120;
var composing = false, compEndAt = -1e9;
var wideInput = function () { return matchMedia('(hover: hover) and (pointer: fine)').matches; };
bodyEl.addEventListener('compositionstart', function () { composing = true; });
// compositionupdate は値が変わる前にも届く。input が来なかった時だけ次の描画で補う。
function syncComposition() {
  if (bodyMeasure.value !== bodyEl.value) { growBody(); syncSend(); }
}
bodyEl.addEventListener('compositionupdate', function () { requestAnimationFrame(syncComposition); });
bodyEl.addEventListener('compositionend', function () { composing = false; compEndAt = performance.now(); syncComposition(); });
bodyEl.addEventListener('keydown', function (e) {
  if (e.key !== 'Enter') return;
  if (e.isComposing || composing || e.keyCode === 229) return;                                   // 変換中：IME に任せる
  if (performance.now() - compEndAt < IME_GRACE) { e.preventDefault(); return; }                 // 確定した直後の Enter：送らない・改行もしない
  if (e.ctrlKey || e.metaKey) { e.preventDefault(); submitPost(); return; }
  if (!wideInput() || e.shiftKey || e.altKey) return;                                             // 改行
  e.preventDefault(); submitPost();
});
function syncKeyHint() { var w = wideInput(); $('keyhint').hidden = !w; bodyEl.setAttribute('enterkeyhint', w ? 'send' : 'enter'); }
matchMedia('(hover: hover) and (pointer: fine)').addEventListener('change', syncKeyHint);
syncKeyHint();

composer.addEventListener('submit', function (e) { e.preventDefault(); submitPost(); });
/* v11：送った結果が分からない時（つながらない・時間切れ・5xx・JSON でない応答）は、失敗と言う前に「載ったか」を確かめる。
   確かめ方：その部屋の投稿を読み、自分の投稿・同じ本文・同じ返事先・同じスレッド・送り始めより後（端末の時計のずれを 5 分みる）・送る前のいちばん新しい番号より大きい物。
   見つからなければ v10 と同じく失敗を出して下書きを残し、「分からなかった送り物」を覚える。同じ中身でもう一度押した時は、先に確かめてから送る（2 つ載ることがない）。
   4xx で JSON の error がある時（409・400 など）は v10 とまったく同じ */
var unknownSend = null;
var POST_TIMEOUT = 20000;
function postSig(p) {
  return JSON.stringify([String(p.body || '').trim(), (p.addressed_to || []).slice().sort(), p.reply_to_id || null, p.thread_id || null, (p.files || []).slice().sort(), p.kind || null, p.options || null, p.relay_from || null]);
}
function maxPostId() { var m = S.topId || 0; S.posts.forEach(function (p) { if (p.id > m) m = p.id; }); return m; }
function findLanded(payload, since, base) {
  var rt = payload.reply_to_id || null, tgt = rt && postsById[rt];
  var q = payload.thread_id ? String(payload.thread_id) : 'all';
  var want = String(payload.body || '').trim(), files = (payload.files || []).slice().sort().join(',');
  return api('/api/posts?thread=' + q + '&limit=50').then(function (r) {
    var hit = (r.posts || []).filter(function (p) {
      if (p.author_id !== S.viewer || String(p.body || '').trim() !== want || (p.reply_to_id || null) !== rt) return false;
      if (!(p.id > base) || Date.parse(p.created_at) < since - 300000) return false;
      if (payload.thread_id) { if (p.thread_id !== payload.thread_id) return false; }
      else if (rt) { if (tgt && (p.thread_id || null) !== (tgt.thread_id || null)) return false; }
      else if (p.thread_id) return false;
      if (files && (p.files || []).map(function (f) { return f.id; }).sort().join(',') !== files) return false;
      return true;
    }).sort(function (a, b) { return b.id - a.id; });
    return hit[0] || null;
  });
}
function submitPost() {
  if (sending) return;
  if (!canSend()) {
    toast(uploading() ? '添付を上げてる途中だよ。終わったら送れるよ' : '本文を書くと送れるよ', true);
    return;
  }
  sending = true; sendBtn.setAttribute('aria-busy', 'true'); syncSend();
  pawStamp();
  var addressed = Array.prototype.map.call(document.querySelectorAll('input[name="addressed_to"]:checked'), function (i) { return i.value; });
  var kindEl = document.querySelector('input[name="kind"]:checked');
  var kind = !$('kinds').hidden && kindEl && kindEl.value ? kindEl.value : null;
  var tid = tidOf(feedKey());
  var payload = { body: bodyEl.value, addressed_to: addressed, reply_to_id: S.replyTo || null, thread_id: tid };
  var ready = attachments.filter(function (a) { return a.id; });
  if (ready.length) payload.files = ready.map(function (a) { return a.id; });
  if (kind) payload.kind = kind;
  if (kind === 'relay' || kind === 'relay_sum') payload.relay_from = (destThread() || {}).assignee;
  if (S.rxReady && !$('noreply-wrap').hidden && $('no-reply').checked) payload.no_reply = true;   // v12：返事はいらない
  if (kind === 'ask') payload.options = $('ask-options').value.split(/[\/／\n]/).map(function (s) { return s.trim(); }).filter(Boolean);
  var sig = postSig(payload), prior = unknownSend && unknownSend.sig === sig ? unknownSend : null;
  if (!prior) unknownSend = null;
  // 前に「分からなかった」同じ中身なら、まず載っていないか確かめる（確かめられなければ送らない）
  var pre = prior ? findLanded(payload, prior.at, prior.base).catch(function () { throw apiErr('つながらなくて、さっきの投稿が載ったか確かめられなかったよ', 'nocheck'); }) : Promise.resolve(null);
  pre.then(function (found) {
    if (found) return landed(found, true);
    var at = Date.now(), base = maxPostId();
    return api('/api/posts', { method: 'POST', body: JSON.stringify(payload), timeout: POST_TIMEOUT }).then(function (res) {
      if (!res || !res.post || !res.post.id) throw apiErr('失敗しちゃった（200）', 'unknown', 200);
      return res.post;
    }).catch(function (err) {
      if (err.kind !== 'unknown') throw err;   // 断られた（4xx）・ログイン切れは v10 と同じ
      // 何があったかを添える（番号＝途中の道・プロキシの応答。中身は出さない）
      var why = err.status ? String(err.status) : /時間/.test(err.message) ? '時間切れ' : 'つながらなかった';
      return findLanded(payload, at, base).then(function (f) {
        if (f) return { landedPost: f };
        unknownSend = { sig: sig, at: at, base: base };
        throw apiErr('書き込めなかったみたい（' + why + '）', 'notfound');
      }, function () {
        unknownSend = { sig: sig, at: at, base: base };
        throw apiErr('つながらなくて、載ったか確かめられなかったよ（' + why + '）', 'nocheck');
      });
    }).then(function (r) { return r.landedPost ? landed(r.landedPost, true) : landed(r, false); });
  }).catch(function (err) {
    sending = false; sendBtn.removeAttribute('aria-busy'); syncSend();
    if (err.message === 'unauthorized') return;
    var hint = unknownSend && unknownSend.sig === sig && (err.kind === 'notfound' || err.kind === 'nocheck') ? '。もう一度押すと、先に載ったか確かめてから送るよ' : '';
    toast((err.message || '書き込めなかったよ') + '（書いた文と返事先は残してあるよ' + hint + '）', true);
  });
}
// 載った（または、載っていたのが分かった）：下書きを消して、封蝋を押して読み直す
function landed(post, was) {
  var newId = post.id;
  unknownSend = null;
  clearAttachments();
  bodyEl.value = ''; $('ask-options').value = ''; $('no-reply').checked = false;
  document.querySelector('input[name="kind"][value=""]').checked = true;
  document.querySelectorAll('input[name="addressed_to"]').forEach(function (i) { i.checked = false; });
  S.replyTo = null; replyInput.value = '';
  S.sealed = newId || null; S.sealAnim = true;
  syncComposer(); growBody();
  var msg = was ? '#' + newId + ' は載ってたよ' : (newId ? '#' + newId + ' が' : '') + '載ったよ';
  toast(msg);
  $('status').textContent = msg; $('status').removeAttribute('aria-label'); $('status').classList.remove('has-time');
  sending = false; sendBtn.removeAttribute('aria-busy');
  return load({ own: true, sealed: newId, landed: post });
}
// 読み直しだけ失敗した時：載った投稿はその場で流れに足して封蝋を出す（失敗のお知らせは出さない）。1.5 秒後に 1 回だけ読み直す
function addLanded(post, key) {
  if (S.postsKey !== key || postsById[post.id]) return;
  var tid = tidOf(key);
  if (key === 'lobby' ? !!post.thread_id : tid ? post.thread_id !== tid : false) return;
  S.posts.push(post); S.posts.sort(function (a, b) { return a.id - b.id; });
  if (post.id > S.topId) S.topId = post.id;
  if (roomVisible() && S.postsKey === feedKey()) renderFeed({ own: true, sealed: post.id });
}
