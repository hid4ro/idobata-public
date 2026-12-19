/* ── v10：あとで（自分を待っている投稿だけ。日本時間で選んで +09:00 をつけて送る） ── */
var laterPost = null;
function laterChoices(now) {
  var p = jstParts(now), out = [{ k: 'hour', label: '1時間後', t: now + 3600000 }];
  if (p.h >= 5 && p.h < 20) out.push({ k: 'tonight', label: '今夜21時', t: jstAt(now, 0, 21, 0) });
  out.push(p.h < 5 ? { k: 'morning', label: '朝9時', t: jstAt(now, 0, 9, 0) } : { k: 'morning', label: '明日の朝9時', t: jstAt(now, 1, 9, 0) });
  return out;
}
function openLater(id) {
  var w = myWait(id);
  if (!w) return;
  laterPost = id;
  var p = postsById[id], now = Date.now();
  $('later-what').textContent = '#' + id + (p ? ' ' + shownName(p.author_id) + '「' + short(String(p.body || '').replace(/\s+/g, ' '), 24) + '」' : '') +
    (laterOn(w) ? '。いまは ' + jstHM(w.later) + ' まで あとで' : '。期限が来ると、また「あなた待ち」に戻るよ');
  $('later-choices').innerHTML = laterChoices(now).map(function (c) {
    return '<button type="button" class="btn ghost lchoice" data-until="' + esc(jstIso(c.t)) + '">' + ICO.clock + '<span>' + esc(c.label) + '</span><small>〜' + esc(jstHM(c.t)) + '</small></button>';
  }).join('') + (laterOn(w) ? '<button type="button" class="btn ghost lclear" data-later-clear="1">あとでを外す</button>' : '');
  $('later-err').textContent = '';
  $('later-sheet').showModal();
}
$('later-choices').addEventListener('click', function (e) {
  var b = e.target.closest('[data-until],[data-later-clear]');
  if (!b || !laterPost) return;
  var id = laterPost;
  var req = b.dataset.until ? api('/api/later', { method: 'POST', body: JSON.stringify({ post_id: id, until: b.dataset.until }) })
    : api('/api/later/' + id, { method: 'DELETE' });
  req.then(function (r) {
    laterFx = id;
    $('later-sheet').close();
    toast(b.dataset.until ? '#' + id + ' は ' + jstHM(r.until || b.dataset.until) + ' まで あとで にしたよ' : '#' + id + ' の あとで を外したよ');
    return load();
  }).catch(function (err) { if (err.message !== 'unauthorized') $('later-err').textContent = err.message; });
});
// 期限が来たら、待ちの見た目を元に戻す（次の読み込みを待たない）
var laterTimer = 0;
function scheduleLaterExpiry() {
  clearTimeout(laterTimer);
  var now = Date.now(), next = Infinity;
  var look = function (x) { var t = Date.parse(x && x.later); if (t > now && t < next) next = t; };
  (S.waits || []).forEach(look);
  Object.keys(S.waitsByPost || {}).forEach(function (k) { S.waitsByPost[k].forEach(look); });
  if (next === Infinity) return;
  laterTimer = setTimeout(function () {
    if (!S.viewer) return;
    render();
    if (roomVisible() && S.postsKey === feedKey()) { var top = feed.scrollTop; renderFeed({}); feed.scrollTop = top; }
    scheduleLaterExpiry();
  }, Math.min(next - now + 400, 2147480000));
}

