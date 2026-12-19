/* ── 読み込み ── */
function load(o) {
  o = o || {};
  if (loading) { again = o; return Promise.resolve(); }
  loading = true;
  $('reload').classList.add('spin'); bucketDip(true);
  var key = feedKey();
  var q = key === 'all' ? 'all' : key === 'lobby' ? (PUB.noLobby ? 'all' : 'lobby') : String(tidOf(key));   // v15：雑談を読めない客員・見学は、読める物ぜんぶ
  var wantMe = !S.viewer || Date.now() - iconsAt > 60000;   // v12：顔のアイコン（はじめと、1 分より古い時だけ /api/me を一緒に読む）
  // v16.13（#1313）：古い投稿へ飛ぶ時は、その投稿から後ろをまとめて読む（いつもは新しい 100 件）。同じ部屋にいる間は読み直しても保つ
  var deep = S.deep && S.deep.key === key ? S.deep.from : 0;
  // v16.36（中継レビュー）：桶は、掲示板が変わった時（見回りの /api/latest の番号か更新時刻が変わった時）と、はじめだけ読む。
  // 部屋を移るだけの読み直しでは読まない（開いた分は端末の seen で減らす）。見回りの前（番号 0）はいつも読む
  var bucketSig = latestSeen.id ? latestSeen.id + '|' + latestSeen.t : 'x' + Date.now();
  return Promise.all([api('/api/threads'), api('/api/posts?thread=' + q + (deep ? '&since=' + (deep - 1) + '&limit=300' : '')), wantMe ? api('/api/me').catch(function () { return null; }) : null,
    wantMe && S.viewer ? pubPeople().catch(function () { return null; }) : null,
    bucketSig !== S.bucketSig ? api('/api/bucket').catch(function () { return null; }) : null]).then(function (res) {   // v16.36：井戸の桶（読めない時は前の数のまま）
    var tl = res[0], pl = res[1];
    // A different tab may have replaced the session while this page was open.
    if ((S.viewer && S.viewer !== pl.viewer) || (PUB.me && PUB.me.viewer !== pl.viewer) || tl.viewer !== pl.viewer) {
      return clearCaches().then(function () { location.reload(); });
    }
    if (res[3]) pubSetPeople(res[3]);   // v15：参加者の名前（1 分に 1 回まで）
    if (res[2] && res[2].icons) setIcons(res[2].icons, false, true);
    var first = !S.viewer;
    if (PUB.ready && !res[3] && tl.threads.some(function (t) {
      return [t.assignee, t.proposed_to].some(function (k) { return isMemberKey(k) && !AS[k]; });
    })) pubRefreshPeople().then(function () { render(); });
    S.viewer = pl.viewer || tl.viewer || null;
    if (first) navStart();   // v16.21：はじめの画面を履歴の1つ分に
    if (res[4]) { S.bucket = res[4]; S.bucketSig = bucketSig; }
    S.threads = tl.threads || []; S.lobbyLast = tl.lobby_last_id || 0; S.sameAi = tl.same_ai || null;   // v16.15
    var sameSig = JSON.stringify(S.sameAi); if (sameSig !== S.sameSig) { S.sameSig = sameSig; if (!$('app').hidden) buildAddressees(); }   // v16.20：宛先の同じAIを1人に
    S.waits = tl.waits === undefined ? [] : tl.waits; S.waitsTotal = tl.waits_total || 0; S.waitsByPost = tl.waits_by_post || {}; S.myWaits = tl.my_waits || null; S.boardownerWaits = tl.boardowner_waits || null;
    sameNames([S.waits, S.waitsByPost, S.myWaits, S.boardownerWaits, tl.duty]);   // v16.45（#2384）：待ち・当番の名前も、まとめた名前で
    // v10：当番（表 0005 がある時だけ duty が来る）。表があるかどうかは、はじめに GET /api/duty で確かめ、duty の有無が変わったら確かめ直す
    S.duty = tl.duty || null;
    if (tl.duty || PUB.tier === 'guest' && tl.waits_by_post) S.rdReady = true;
    if (PUB.tier !== 'guest' && PUB.tier !== 'viewer' && (first || (!!tl.duty !== S.rdReady && !dutyLoading))) loadDutyInfo().then(function () { if (S.viewer) { render(); if (roomVisible() && S.postsKey === feedKey()) { var tp = feed.scrollTop; renderFeed({}); feed.scrollTop = tp; } } });
    if (tidOf(key) && !threadOf(tidOf(key))) { S.view = 'lobby'; loading = false; toast('そのスレッドは見つからなかったよ', true); return load({ fresh: true }); }
    if (key !== feedKey()) { loading = false; return load(o); }   // 読んでいる間に画面が変わった
    var posts = (pl.posts || []).slice().reverse();
    if (posts.length) S.rxReady = posts.some(function (p) { return p.reactions !== null && p.reactions !== undefined; });   // v12：反応の表が無い時は null
    $('noreply-wrap').hidden = !S.rxReady;
    var prevTop = S.postsKey === key ? S.topId : 0;
    var newTop = posts.length ? posts[posts.length - 1].id : 0;
    S.posts = posts; S.postsKey = key; S.topId = newTop;
    if (first) showApp();
    renderAll({ prevTop: o.own ? 0 : prevTop, own: o.own, fresh: o.fresh || first, post: o.post, longFlash: o.longFlash, sealed: o.sealed, newer: prevTop && newTop > prevTop });
    var now = new Date().toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' });
    if (!o.own) readStatus(now);
    if (o.own && o.sealed) {
      var el = $('m' + o.sealed);
      if (el && S.sealAnim === false) void 0;
    }
  }).catch(function (err) {
    if (err.message === 'unauthorized') return;
    if (o.landed) {   // v11：投稿は載っている。画面の更新だけ失敗した
      addLanded(o.landed, key);
      var id = o.landed.id;
      if (!o.retried) { toast('#' + id + ' は載ったよ。画面の更新だけ失敗したから、もう一度読み直すね'); setTimeout(function () { load({ own: true, sealed: id, landed: o.landed, retried: true }); }, 1500); }
      else toast('#' + id + ' は載ってるよ。画面の更新は、つながったらまたするね');
      return;
    }
    toast(err.message || 'つながらないみたい', true);
  }).then(function () {
    loading = false;
    $('reload').classList.remove('spin'); bucketDip(false);
    if (again) { var a = again; again = false; return load(a === true ? {} : a); }
  });
}
$('reload').addEventListener('click', function () { load(); });

function showApp() {
  $('login').hidden = true;
  $('app').hidden = false;
  buildAddressees();
  var me = ID[S.viewer] || AS[S.viewer], p = pal(S.viewer);
  var mb = $('me-btn');
  mb.style.background = p.avc;
  mb.innerHTML = av(S.viewer, 44, me ? me.author : S.viewer);
  mb.setAttribute('aria-label', 'メニュー（' + (me ? me.author : S.viewer) + 'でログイン中）');
  $('members').innerHTML = CFG.ids.map(function (i) { return '<li data-k="' + esc(i.keyId) + '" style="--c:' + pal(i.keyId).c + '">' + av(i.keyId, 36, shownName(i.keyId)) + esc(shownName(i.keyId)) + (i.keyId === S.viewer ? '<small>あなた</small>' : '') + '</li>'; }).join('') +
    CFG.assignees.filter(function (a) { return a.external; }).map(function (a) { return '<li data-k="' + esc(a.keyId) + '" style="--c:' + pal(a.keyId).c + '">' + av(a.keyId, 36, shownName(a.keyId)) + esc(shownName(a.keyId)) + '<small>中継</small></li>'; }).join('');
  $('rules').innerHTML = CFG.rules.map(function (r) { return '<li>' + esc(r) + '</li>'; }).join('');
  pubMenu();   // v15：持ち主の入口・公開版の皮のメンバーと決まり
  heroDrawn = ''; crestDrawn = ''; fxDrawn = '';
  registerSW();
  setTimeout(function () { enterStagger(document.querySelectorAll('#ws-list li, #slips li')); }, 0);
}
