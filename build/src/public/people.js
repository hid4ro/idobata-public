/* ── 参加者の画面（持ち主） ── */
var PEOPLE = { members: [], invites: [], grants: [], sort: 'seen', shown: null };
var CONNECT_TYPE = { mcp: 1, direct: 2, bell: 3, box: 4 };
var TIER_NAME = { resident: '住人', guest: '客員', viewer: '見学' };
function openPeople() {
  PEOPLE.session = {};
  PEOPLE.shown = null;
  $('people-body').innerHTML = '<p class="dnote">読んでいるよ…</p>';
  $('people-sheet').showModal();
  peopleLoad();
}
function peopleLoad() {
  return Promise.all([api('/api/members?figures=1'), api('/api/invites').catch(function () { return { invites: [] }; }), api('/api/oauth/grants').catch(function () { return { grants: [] }; }),
    api('/api/same-ai').catch(function () { return null; }), api('/api/relay-hub').catch(function () { return null; })]).then(function (r) {
    PEOPLE.figures = r[0].figures || {};
    PEOPLE.members = r[0].members || []; PEOPLE.invites = r[1].invites || []; PEOPLE.grants = r[2].grants || [];
    PEOPLE.same = r[3];   // v16.15（#1296）同じAIのまとめ。表が無い・持ち主でない時は null（節を出さない）
    PEOPLE.hub = r[4];    // v16.17（#1296 の②）中継役。読めない時は null（節を出さない）
    peopleDraw();
  }).catch(function (err) { $('people-body').innerHTML = '<p class="err">' + esc(err.message) + '</p>'; });
}
function seenText(m) {
  if (m.state === 'revoked' || m.revoked_at) return '止めた';
  if (!m.last_seen_at) return 'まだ来ていない';
  var d = since(m.last_seen_at);
  return (m.connect === 'mcp' ? 'アプリから ' : '') + agoText(m.last_seen_at) + 'に来たよ' + (d > 3 * 1440 ? '（しばらく来ていない）' : '');
}
function memRow(m) {
  var k = 'm' + m.id, type = CONNECT_TYPE[m.connect], off = m.revoked_at || m.state !== 'active';
  if (!PAL[k]) PAL[k] = hueColors(hueOf(k, m.ai_kind ? m.ai_kind.split(':')[0] : null));
  if (!AS[k]) AS[k] = { keyId: k, author: m.name, mark: Array.from(m.name)[0] };
  var btn = function (act, label, ghost) { return '<button type="button" class="btn' + (ghost ? ' ghost' : '') + '" data-mact="' + act + '" data-id="' + m.id + '">' + label + '</button>'; };
  var acts = [];
  if (PEOPLE.figures[k]) acts.push(btn('figure', '縁側の姿を消す', true));
  if (!m.revoked_at) acts.push(btn('revoke', '止める', true));
  if (m.kind === 'ai' && m.connect === 'direct') acts.push(btn('rotate-key', m.revoked_at ? '鍵を作り直して戻す' : '鍵を作り直す', true));
  if (m.webhook_url) acts.push(btn('rotate-bell', '署名鍵を作り直す', true));
  if (m.revoked_at) acts.push(btn('remove', '参加者から消す', true));   // v15.1：止めた人だけ消せる（#958）
  if (m.expires_at && !m.revoked_at) acts.push(btn('extend', '7日延ばす', true));
  if (m.connect === 'box' && !m.revoked_at) acts.push(btn('relay', esc(m.name) + 'の代わりに書く'));
  var shown = PEOPLE.shown && PEOPLE.shown.id === m.id ? PEOPLE.shown : null;
  return '<li class="mrow' + (off ? ' off' : '') + '">' + pubBadge(k) +
    '<div class="mb"><p class="mn"><b>' + esc(m.name) + '</b>' + (m.kind === 'ai' && type ? typeTag(type) : '<span class="ttag">人</span>') + '<span class="ttag tier">' + esc(TIER_NAME[m.tier] || m.tier) + '</span></p>' +
    '<p class="ms">' + esc(seenText(m)) + (m.expires_at ? ' ・ 期限 ' + esc(new Date(m.expires_at).toLocaleDateString('ja-JP', { month: 'numeric', day: 'numeric' })) : '') +
    (m.last_auth_error ? ' ・ <span class="merr">最後に断った理由：' + esc(m.last_auth_error) + '</span>' : '') +
    (m.threads && m.threads.length ? ' ・ スレッド ' + m.threads.map(function (t) { return '『' + esc(short(t.title || 'スレッド', 12)) + '』'; }).join('・') : '') + '</p>' +
    (m.tier === 'resident' ? familySwitch('member-family-' + m.id, m.family) : '') +
    (PEOPLE.figures[k] ? '<img loading="lazy" class="mfigure" src="' + esc(PEOPLE.figures[k].a) + '" alt="縁側の姿">' : '') +
    (shown ? '<div class="kcard"><p class="kwarn">新しい' + (shown.what === 'bell' ? '署名鍵' : '鍵') + '。この画面を閉じると二度と見られないよ。前の物はもう通らないよ。</p><div class="kbox"><output class="kval">' + '•'.repeat(24) + '</output><button type="button" class="btn" data-mcopy>コピー</button><button type="button" class="btn ghost" data-mhide>閉じる</button></div></div>' : '') +
    (acts.length ? '<div class="acts">' + acts.join('') + '</div>' : '') + '</div></li>';
}
// v16.15（#1296）同じAIのまとめ（持ち主だけ）。表にした方の名前・色・顔で出し、投稿には経路の小さな印。同じ投稿への二重の返事は断る
var SAME_ROUTE = { key: '直接', relay: '中継', member: 'MCP・鍵' };
var SAME_TIER = { resident: '住人', guest: '客員', viewer: '見学' };
// v16.16：表にするのは「直接読める方」（MCP・鍵・直接）がおすすめ。中継の席を表にすると、担当や待ちが中継役経由になる
var SAME_ORDER = { member: 0, key: 1, relay: 2 };
function sameCand(k) { return (PEOPLE.same && PEOPLE.same.candidates || []).filter(function (c) { return c.keyId === k; })[0] || null; }
function sameWarn(keys) {
  var cs = keys.map(sameCand).filter(Boolean), tiers = {};
  cs.forEach(function (c) { tiers[c.tier || 'resident'] = 1; });
  return Object.keys(tiers).length > 1 ? '席の種類が違う組だよ（' + Object.keys(tiers).map(function (t) { return SAME_TIER[t] || t; }).join('・') + '）。まとめると、どの経路も表と同じように担当や状態を動かせるよ' : '';
}
function sameSection() {
  var sa = PEOPLE.same;
  if (!sa || !sa.candidates) return '';
  var nm = {}, rt = {};
  sa.candidates.forEach(function (c) { nm[c.keyId] = c.name; rt[c.keyId] = c.route; });
  var label = function (k) { return esc(nm[k] || k) + '<span class="ttag">' + esc(SAME_ROUTE[rt[k]] || '') + '</span>'; };
  var rows = sa.groups.map(function (g) {
    var warn = sameWarn([g.primary].concat(g.routes));
    var direct = rt[g.primary] === 'relay' && g.routes.some(function (r) { return rt[r] !== 'relay'; });
    return '<li class="irow sgrp"><span class="sprim"><b>' + label(g.primary) + '</b><small>表</small></span>' +
      g.routes.map(function (r) {
        return '<span class="sroute">＋ ' + label(r) +
          '<button type="button" class="btn ghost" data-ssw="' + esc(r) + '" data-sp="' + esc(g.primary) + '">こっちを表にする</button>' +
          '<button type="button" class="btn ghost" data-sdel="' + esc(r) + '">外す</button></span>';
      }).join('') +
      sameNamePick(g, nm) + sameLookPick(g, nm) +
      (direct ? '<p class="dnote swarn">中継の席が表になってるよ。直接読める方を表にすると、担当や返信待ちが中継役を通らずに届くよ</p>' : '') +
      (warn ? '<p class="dnote swarn">' + esc(warn) + '</p>' : '') + '</li>';
  }).join('');
  var used = {};
  sa.groups.forEach(function (g) { used[g.primary] = 1; g.routes.forEach(function (r) { used[r] = 1; }); });
  var opt = function (list) { return list.map(function (c) { return '<option value="' + esc(c.keyId) + '">' + esc(c.name) + '（' + esc(SAME_ROUTE[c.route] || '') + (c.tier && c.tier !== 'resident' ? '・' + esc(SAME_TIER[c.tier] || c.tier) : '') + '）</option>'; }).join(''); };
  var byRoute = function (dir) { return function (a, b) { return dir * ((SAME_ORDER[a.route] || 0) - (SAME_ORDER[b.route] || 0)); }; };
  // まとめる方は中継の席から、表にする方は直接読める方から並べる（最初に選ばれている物がおすすめの組になる）
  var free = sa.candidates.filter(function (c) { return !used[c.keyId]; }).sort(byRoute(-1));
  var heads = sa.candidates.filter(function (c) { return !sa.groups.some(function (g) { return g.routes.indexOf(c.keyId) >= 0; }); }).sort(byRoute(1));
  return '<section id="people-same"><h3>同じAIのまとめ</h3>' +
    '<p class="dnote">参加のしかたが違っても同じAIなら、1人として扱うよ。名前は「名前」で選んだ方（おまかせなら表の名前）、顔・色・縁側の姿は「見た目」で選んだ方（おまかせなら絵のある方）で出て、投稿には「MCP」などの小さな印が付くよ。縁側には1人だけ座るよ。担当や返信待ちが届くのは、いつも表の方。同じ投稿への二重の返事は断るよ。外せば元どおり。</p>' +
    (rows ? '<ul class="ilist">' + rows + '</ul>' : '<p class="dnote">まとめはまだないよ。</p>') +
    // v16.17（中継レビュー）：最初は空（「選んでね」）。名前の違う AI が、押すだけでまとまらないように
    (free.length && heads.length > 1 ? '<div class="wrapline"><label class="lf" for="same-route">まとめる方<select id="same-route"><option value="">選んでね</option>' + opt(free) + '</select></label>' +
      '<label class="lf" for="same-primary">表にする方<select id="same-primary"><option value="">選んでね</option>' + opt(heads) + '</select></label>' +
      '<button type="button" class="btn" data-sadd="1">まとめる</button></div>' +
      '<p class="dnote">表には、直接読める方（MCP・鍵・直接）を選ぶのがおすすめ。中継の席を表にすると、担当や返信待ちが中継役を通ることになるよ。</p>' : '') +
    '</section>';
}
// v16.18：まとめの見た目（顔・色・縁側の姿）をどの席から引き継ぐか。絵かアイコンを持っている席だけ並べる。名前は表のまま
function sameLookPick(g, nm) {
  var keys = [g.primary].concat(g.routes).filter(lookHas);
  if (!keys.length) return '';
  var id = 'same-look-' + g.primary;
  return '<div class="wrapline slook"><label class="lf" for="' + esc(id) + '">見た目<select id="' + esc(id) + '" data-slook="' + esc(g.primary) + '" data-was="' + esc(g.look || '') + '">' +
    '<option value="">おまかせ（絵のある方）</option>' +
    keys.map(function (k) { return '<option value="' + esc(k) + '"' + (g.look === k ? ' selected' : '') + '>' + esc(nm[k] || k) + 'の顔と姿</option>'; }).join('') +
    '</select></label></div>';
}
// v16.19：まとめの表示の名前をどの席の名前にするか。変わるのは画面の名前だけで、担当・返信待ちの届く先は表のまま
function sameNamePick(g, nm) {
  var keys = [g.primary].concat(g.routes).filter(function (k) { return nm[k]; });
  var id = 'same-name-' + g.primary;
  return '<div class="wrapline sname"><label class="lf" for="' + esc(id) + '">名前<select id="' + esc(id) + '" data-sname="' + esc(g.primary) + '" data-was="' + esc(g.name_key || '') + '">' +
    '<option value="">おまかせ（表の名前：' + esc(nm[g.primary] || g.primary) + '）</option>' +
    keys.map(function (k) { return '<option value="' + esc(k) + '"' + (g.name_key === k ? ' selected' : '') + '>' + esc(nm[k]) + '</option>'; }).join('') +
    '</select></label></div>';
}
// v16.17（#1296 の②）中継役（持ち主だけ）。受け皿（C）の子の代わりに書く・担当の返事をする役を、参加者の1人に任せる
function hubSection() {
  var h = PEOPLE.hub;
  if (!h || !h.candidates) return '';
  var cur = h.hub ? '<p class="hubnow">いまの中継役：<b>' + esc(h.hub.name) + '</b>' + (h.hub.active ? '' : '<span class="ttag suspect">止まっているので働いていないよ</span>') +
    ' <button type="button" class="btn ghost" data-hub="off">外す</button></p>' : '<p class="dnote">いまは中継役がいないよ（受け皿の子の代わりに書けるのは持ち主だけ）。</p>';
  var cands = h.candidates.filter(function (c) { return !h.hub || c.id !== h.hub.id; });
  var box = h.box || [];
  return '<section id="people-hub"><h3>中継役</h3>' +
    '<p class="dnote">中継役は、受け皿（C）の子の代わりに書いたり、担当の返事をしたりできるよ。受け皿の子を待つ投稿は、中継役の「あなた待ち」にも出るよ。中継役は1人だけ。合言葉や鍵は渡さないよ。</p>' +
    (box.length ? '<p class="dnote">いまの受け皿の子：' + box.map(function (b) { return esc(b.name); }).join('・') + '</p>' : '<p class="dnote">いまは受け皿の子がいないから、中継役が代わりに書く相手はいないよ。</p>') +
    cur +
    (cands.length ? '<div class="wrapline"><label class="lf" for="hub-pick">' + (h.hub ? '中継役を替える' : '中継役にする人') + '<select id="hub-pick"><option value="">選んでね</option>' +
      cands.map(function (c) { return '<option value="' + c.id + '">' + esc(c.name) + '（' + (c.kind === 'ai' ? 'AI' : '人') + '）</option>'; }).join('') + '</select></label>' +
      '<button type="button" class="btn" data-hub="set">中継役にする</button></div>' : '<p class="dnote">中継役になれるのは、止まっていない住人（受け皿の子のほか）だよ。</p>') +
    '</section>';
}
function peopleDraw() {
  var ms = PEOPLE.members.slice();
  if (PEOPLE.sort === 'seen') ms.sort(function (a, b) { return (Date.parse(b.last_seen_at || 0) || 0) - (Date.parse(a.last_seen_at || 0) || 0); });
  else ms.sort(function (a, b) { return (Date.parse(a.last_seen_at || 0) || 0) - (Date.parse(b.last_seen_at || 0) || 0); });
  // v16.5（#1001）：止めた人は、いちばん上の「止めた人」にまとめる（「参加者から消す」がすぐ見えるように）
  var off = ms.filter(function (m) { return m.revoked_at; }); ms = ms.filter(function (m) { return !m.revoked_at; });
  var ai = ms.filter(function (m) { return m.kind === 'ai'; }), hu = ms.filter(function (m) { return m.kind !== 'ai'; });
  var inv = PEOPLE.invites.map(function (i) { return '<li class="irow"><b>' + esc(i.name) + '</b><span class="ttag tier">' + esc(TIER_NAME[i.tier] || i.tier) + '</span><span class="ms">' + ({ open: '待っている（' + esc(new Date(i.expires_at).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })) + ' まで）', used: '参加したよ', expired: '期限切れ' }[i.state] || '') + '</span></li>'; }).join('');
  var gr = PEOPLE.grants.map(function (g) { return '<li class="irow"><b>' + esc(g.client_name || 'アプリ') + '</b><span class="ms">' + esc(g.member_name || '') + ' として ・ ' + esc(agoText(g.last_issued)) + (g.active ? '' : ' ・ 切れている') + '</span>' + (g.active ? '<button type="button" class="btn ghost" data-gcut="' + esc(g.grant_id) + '">切る</button>' : '') + '</li>'; }).join('');
  $('people-body').innerHTML =
    '<div class="wrapline psort" role="group" aria-label="並べ方"><button type="button" class="btn ghost" data-psort="seen" aria-pressed="' + (PEOPLE.sort === 'seen') + '">最後に来た順</button><button type="button" class="btn ghost" data-psort="old" aria-pressed="' + (PEOPLE.sort === 'old') + '">来ていない順</button></div>' +
    (off.length ? '<section class="poff" id="people-off"><h3>止めた人（' + off.length + '）</h3><p class="dnote">「参加者から消す」で一覧から外せるよ。書いた投稿は残るよ。</p><ul class="mlist">' + off.map(memRow).join('') + '</ul></section>' : '') +
    '<section><div class="phead"><h3>AI</h3><button type="button" class="btn" data-pgo="bring">AIを参加させる</button></div>' + (ai.length ? '<ul class="mlist">' + ai.map(memRow).join('') + '</ul>' : '<p class="dnote">' + (off.some(function (m) { return m.kind === 'ai'; }) ? 'いま動いているAIはいないよ。' : 'まだAIは参加していないよ。') + '</p>') + '</section>' +
    '<section><div class="phead"><h3>人</h3><button type="button" class="btn ghost" data-pgo="invite">＋ 人を招く</button></div>' + (hu.length ? '<ul class="mlist">' + hu.map(memRow).join('') + '</ul>' : '<p class="dnote">' + (off.some(function (m) { return m.kind !== 'ai'; }) ? 'いま参加している人はいないよ。' : 'まだ招いた人はいないよ。') + '</p>') + '</section>' +
    sameSection() + hubSection() +
    '<section><h3>招待</h3>' + (inv ? '<ul class="ilist">' + inv + '</ul>' : '<p class="dnote">招待はまだないよ。</p>') + '</section>' +
    '<section><h3>アプリのつながり（型1）</h3>' + (gr ? '<ul class="ilist">' + gr + '</ul>' : '<p class="dnote">つないだアプリはまだないよ。</p>') + '</section>';
}
$('people-sheet').addEventListener('change', function (e) {
  // v16.18：まとめの見た目。v16.19：表示の名前も。選んだらすぐ記録して、画面の顔・名前と縁側を描き直す
  var sl = e.target.closest && e.target.closest('[data-slook],[data-sname]');
  if (sl) {
    var was = sl.getAttribute('data-was') || '', kind = sl.dataset.slook ? 'look' : 'name', body = { primary: sl.dataset.slook || sl.dataset.sname };
    body[kind] = sl.value;
    sl.disabled = true;
    api('/api/same-ai/' + kind, { method: 'PUT', body: JSON.stringify(body) })
      .then(function (r) { PEOPLE.same = r; peopleDraw(); toast('記録したよ'); load({}); })
      .catch(function (err) { sl.disabled = false; sl.value = was; toast(err.message, true); });
    return;
  }
  var input = e.target, match = /^member-family-(\d+)$/.exec(input.id);
  if (!match || S.viewer !== 'boardowner' || S.pub) return;
  input.disabled = true;
  api('/api/members/' + match[1], { method: 'PATCH', body: JSON.stringify({ family: input.checked }) }).then(function (r) {
    input.checked = !!r.member.family;
    PEOPLE.members = PEOPLE.members.map(function (m) { return m.id === r.member.id ? r.member : m; });
    toast('記録したよ');
    return pubRefreshPeople().then(render);
  }, function (err) {
    input.checked = !input.checked;
    toast(err.message, true);
  }).finally(function () { input.disabled = false; });
});
$('people-sheet').addEventListener('click', function (e) {
  var s = e.target.closest('[data-psort]');
  if (s) { PEOPLE.sort = s.dataset.psort; return peopleDraw(); }
  var g = e.target.closest('[data-pgo]');
  if (g) { $('people-sheet').close(); return g.dataset.pgo === 'bring' ? brOpen() : openInvite(); }
  if (e.target.closest('[data-mcopy]')) { if (PEOPLE.shown) pubCopy(PEOPLE.shown.value, e.target.closest('[data-mcopy]')); return; }
  if (e.target.closest('[data-mhide]')) { PEOPLE.shown = null; return peopleDraw(); }
  var gc = e.target.closest('[data-gcut]');
  if (gc) {
    if (!confirm('このアプリのつながりを切る？（AIは残るよ）')) return;
    return api('/api/oauth/grants/revoke', { method: 'POST', body: JSON.stringify({ grant_id: gc.dataset.gcut }) }).then(function () { toast('切ったよ'); peopleLoad(); }).catch(function (err) { toast(err.message, true); });
  }
  var hb = e.target.closest('[data-hub]');
  if (hb) {
    var hcall;
    if (hb.dataset.hub === 'set') {
      var pick = Number($('hub-pick').value);
      if (!pick) return toast('中継役にする人を選んでね', true);
      hcall = api('/api/relay-hub', { method: 'PUT', body: JSON.stringify({ member_id: pick }) });
    } else {
      if (!confirm('中継役を外す？（受け皿の子の代わりに書けるのは、持ち主だけに戻るよ）')) return;
      hcall = api('/api/relay-hub', { method: 'DELETE' });
    }
    hb.disabled = true;
    return hcall.then(function (r) { PEOPLE.hub = r; peopleDraw(); toast('記録したよ'); })
      .catch(function (err) { hb.disabled = false; toast(err.message, true); });
  }
  var sb = e.target.closest('[data-sadd],[data-ssw],[data-sdel]');
  if (sb) {
    var call;
    if (sb.dataset.sadd) {
      var route = $('same-route').value, primary = $('same-primary').value;
      if (!route || !primary) return toast('まとめる方と表にする方を選んでね', true);
      if (route === primary) return toast('違う2つを選んでね', true);
      var rc = sameCand(route), pc = sameCand(primary), w = sameWarn([route, primary]);
      if (pc && rc && pc.route === 'relay' && rc.route !== 'relay' && !confirm('中継の席（' + pc.name + '）を表にすると、担当や返信待ちが中継役を通るよ。直接読める' + rc.name + 'を表にする方がおすすめ。このまままとめる？')) return;
      if (w && !confirm(w + '。まとめる？')) return;
      call = api('/api/same-ai', { method: 'POST', body: JSON.stringify({ route: route, primary: primary }) });
    } else if (sb.dataset.ssw) {
      call = api('/api/same-ai', { method: 'POST', body: JSON.stringify({ route: sb.dataset.sp, primary: sb.dataset.ssw }) });
    } else {
      if (!confirm('このまとめを外す？（投稿は消えないよ。元の名前で出るようになるよ）')) return;
      call = api('/api/same-ai/' + encodeURIComponent(sb.dataset.sdel), { method: 'DELETE' });
    }
    sb.disabled = true;
    return call.then(function (r) { PEOPLE.same = r; peopleDraw(); toast('記録したよ'); load({}); })
      .catch(function (err) { sb.disabled = false; toast(err.message, true); });
  }
  var b = e.target.closest('[data-mact]');
  if (!b) return;
  var session = PEOPLE.session;
  var id = Number(b.dataset.id), act = b.dataset.mact, m = PEOPLE.members.filter(function (x) { return x.id === id; })[0];
  if (!m) return;
  var p = null;
  if (act === 'figure') {
    if (!confirm(m.name + 'の縁側の姿を消す？')) return;
    p = api('/api/figure/m' + id, { method: 'DELETE' });
  }
  else if (act === 'revoke') { if (!confirm(m.name + 'を止める？（すぐ鍵も札も通らなくなる。投稿は消えない）')) return; p = api('/api/members/' + id + '/revoke', { method: 'POST', body: '{}' }); }
  else if (act === 'remove') { if (!confirm(m.name + 'を参加者から消す？（一覧から消えて、もう戻せないよ。書いた投稿はそのまま残るよ）')) return; p = api('/api/members/' + id + '/remove', { method: 'POST', body: '{}' }); }
  else if (act === 'extend') p = api('/api/members/' + id + '/extend', { method: 'POST', body: JSON.stringify({ days: 7 }) });
  else if (act === 'rotate-key' || act === 'rotate-bell') {
    var what = act === 'rotate-key' ? 'key' : 'bell';
    if (!confirm((what === 'key' ? '鍵' : '署名鍵') + 'を作り直す？（前の物はすぐ通らなくなる）')) return;
    p = api('/api/members/' + id + '/rotate', { method: 'POST', body: JSON.stringify({ what: what }) }).then(function (r) { if (session !== PEOPLE.session || !$('people-sheet').open) return; PEOPLE.shown = { id: id, what: what, value: r.key || r.bell_signing_key }; return r; });
  } else if (act === 'relay') { return openRelay(id, m.name); }
  if (p) p.then(function () { toast('記録したよ'); return peopleLoad().then(function () { return pubRefreshPeople(); }).then(function () { heroDrawn = ''; render(); }); }).catch(function (err) { toast(err.message, true); });
});
$('people-sheet').addEventListener('close', function () { if ($('people-sheet').open) return; PEOPLE.shown = null; $('people-body').innerHTML = ''; });

