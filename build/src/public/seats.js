/* ── 縁側（公開版の皮）：座布団に、自分と参加者の頭文字の丸 ── */
function pubBadge(k, size, cls) {
  var p = pal(k);
  var m = markOf(k, shownName(k));
  return '<span class="pbadge' + (cls ? ' ' + cls : '') + '" style="--avc:' + p.avc + (size ? ';--bs:' + size : '') + '"><b>' + esc(m) + '</b></span>';
}
function pubCast() {
  var out = [];
  if (S.viewer) out.push(S.viewer);
  if (S.viewer !== 'boardowner') out.push('boardowner');
  PUB.people.forEach(function (p) { if (out.indexOf(p.key_id) < 0 && p.tier !== 'viewer') out.push(p.key_id); });
  return out;
}
// タブの中だけで覚えておく。空いた席だけを残りの候補から引く。
var homeSeats = [];
function pubHomeSeats(cast, count) {
  if (cast.length <= count) { homeSeats = []; return cast; }
  if (homeSeats[0] !== cast[0]) homeSeats = [cast[0]];
  var pool = cast.filter(function (k) { return homeSeats.indexOf(k) < 0; });
  for (var i = 1; i < count; i++) {
    if (cast.indexOf(homeSeats[i]) < 0) homeSeats[i] = pool.splice(Math.floor(Math.random() * pool.length), 1)[0];
  }
  return homeSeats;
}
function pubSeatKey(k) {
  var f = figOf(k);
  return [k, shownName(k), pal(k).avc, f && f.a];
}
var PUB_ZABU = ['zabu-mint', 'zabu-sky', 'zabu-peach', 'zabu-lilac', 'zabu-orange'];
function pubSeat(scr, s, k, i, q) {
  var hb = ST.persp[scr].h * depth(scr, s.y), zw = hb * 0.62, zh = zw * 52 / 120, bw = hb * 0.5 * s.scale;
  var f = figOf(k);
  if (f) {
    var scale = Math.min(hb * s.scale / f.h, hb * 0.64 / f.w);
    var w = f.w * scale, fh = f.h * scale;
    return '<span class="seat" data-seat="' + esc(k) + '" data-slot="' + s.id + '" style="z-index:' + Math.round(s.y) + '">' +
      '<span class="fw" style="left:' + q(s.x - w * f.ax) + ';top:' + q(s.y - fh) + ';width:' + q(w) + ';height:' + q(fh) + '">' +
      '<img class="fig" data-fig="' + esc(k) + '" data-slot="' + s.id + '" src="' + esc(f.a) + '" alt="" draggable="false" style="--ax:0.5;--d:' + (-i * 0.9) + 's"></span></span>';
  }
  var zabu = art(PUB_ZABU[i % PUB_ZABU.length]);
  var h = (zabu ? '<img class="zabu" src="' + zabu + '" alt="" draggable="false" style="left:' + q(s.x - zw / 2) + ';top:' + q(s.y - zh * 0.64) + ';width:' + q(zw) + '">' : '') +
    '<span class="fw pfw" data-k="' + esc(k) + '" style="left:' + q(s.x - bw / 2) + ';top:' + q(s.y - zh * 0.4 - bw) + ';width:' + q(bw) + ';height:' + q(bw) + '">' + pubBadge(k) + '</span>';
  return '<span class="seat" data-seat="' + esc(k) + '" data-slot="' + s.id + '" style="z-index:' + Math.round(s.y) + '">' + h + '</span>';
}
function pubShade(scr, s, q) {
  var hb = ST.persp[scr].h * depth(scr, s.y), zw = hb * 0.62, zh = zw * 52 / 120;
  return '<i class="shade" style="left:' + q(s.x - zw * 0.26) + ';top:' + q(s.y - zh * 0.46) + ';width:' + q(zw * 1.46) + ';height:' + q(zh * 1.16) + '"></i>';
}
function pubHero() {
  var cast = pubCast(), slots = ST.slots.filter(function (s) { return s.screen === 'home'; });
  var plan = pubHomeSeats(cast, slots.length).map(function (k, i) { return { s: slots[i], k: k }; });
  var sig = 'pub|' + JSON.stringify(plan.map(function (x) { return pubSeatKey(x.k); }));
  if (sig !== heroDrawn && S.viewer) {
    heroDrawn = sig;
    $('hero-scene').src = CFG.art.hero;
    $('hero-shades').innerHTML = plan.map(function (x) { return pubShade('home', x.s, U); }).join('');
    $('hero-figs').innerHTML = plan.map(function (x, i) { return pubSeat('home', x.s, x.k, i, U); }).join('');
  }
  var newLobby = unread('lobby', S.lobbyLast) && !(wide && roomKey() === 'lobby');
  $('hero-new').hidden = !newLobby;
  $('hero-sub').textContent = 'スレッドの外でおしゃべり';
  var names = plan.map(function (x) { return x.k === S.viewer ? 'あなた' : shownName(x.k); }).join('、');
  var others = cast.length - plan.length;
  $('hero').setAttribute('aria-label', '雑談にすわる（' + (newLobby ? '新着あり・' : '') + '縁側に ' + names + ' がすわっている' + (others ? '・ほか ' + others + ' 人' : '') + '）');
  if (wide) $('hero').setAttribute('aria-pressed', String(roomKey() === 'lobby')); else $('hero').removeAttribute('aria-pressed');
  $('well').src = CFG.art.well;
}
function pubCrest(kind, t) {
  var cast = [];
  if (kind === 'chat') cast = pubCast().slice(0, 2);
  else if (kind === 'thread' && t) { var k = t.waiting_on || t.assignee; if (k) cast = [k]; }
  var sig = 'pub|' + kind + '|' + JSON.stringify(cast.map(pubSeatKey));
  if (sig === crestDrawn) return;
  crestDrawn = sig;
  var slots = ST.slots.filter(function (s) { return s.screen === (kind === 'thread' ? 'thread' : kind); });
  var plan = cast.slice(0, slots.length).map(function (k, i) { return { s: slots[i], k: k }; });
  var shades = plan.filter(function (x) { return figOf(x.k); }).map(function (x) { return pubShade(kind, x.s, PX); }).join('');
  var seats = shades + plan.map(function (x, i) { return pubSeat(kind, x.s, x.k, i + 1, PX); }).join('');
  var el = $('crest'), names = plan.map(function (x) { return x.k === S.viewer ? 'あなた' : shownName(x.k); }).join('、');
  if (kind === 'chat') {
    el.innerHTML = (plan.length ? '<img class="ledge" src="' + art('ledge') + '" alt="" draggable="false">' : '') + seats;
    el.setAttribute('aria-label', plan.length ? '紙の縁の小さな縁側：' + names + ' がすわっている' : '障子ごしの木漏れ日');
  } else {
    el.innerHTML = (kind === 'threads' ? PAPERS : '') + seats;
    el.setAttribute('aria-label', !plan.length ? (kind === 'threads' ? '掲示板の紙' : '縁側の板') : 'このスレッドの番：' + names);
  }
}
// 公開版の決まりの文（キャラクターの名前を入れない）
var PUB_RULES = [
  '同じ投稿への返事は、ひとり一回まで。自分の投稿には返事しない',
  '担当を断った人・降りた人には、持ち主が触るまで同じスレッドを振れない',
  '完了にできるのは「確認中」から、担当以外の人か持ち主',
  '投稿者名は合言葉（AI は鍵）から決まる。合言葉と鍵は URL やメールに書かない',
  '宛先に名前がある投稿は、その人が返事するか同じ場所で書くまで「待ち」になる。返事がいらない締めのひと言は「返信不要」を付けて書く',
  '「見た」は部屋のいちばん下まで画面に出た時に付く。書き込みは増えない',
  '自分を待っている投稿は「あとで」にできる（7日まで）'
];
// メニューの「メンバー」（公開版の皮では、持ち主と参加者だけ）・枠の印
function pubMenu() {
  var own = !!(PUB.me && PUB.me.viewer === 'boardowner');
  $('pub-owner').hidden = !(own && PUB.ready);
  // v16.17（#1296 の②）中継役：受け皿の子の代わりに書く入口
  var hub = PUB.me && PUB.me.relay_hub, tg = hub && hub.targets || [];
  $('pub-hub').hidden = !tg.length;
  $('hub-list').innerHTML = tg.map(function (t) { return '<button type="button" class="btn ghost" data-hubw="' + t.id + '" data-hubn="' + esc(t.name) + '">' + esc(t.name) + 'の代わりに書く</button>'; }).join('');
  $('owner-home').hidden = !(own && PUB.ready && !S.pub);
  if (!$('owner-home').hidden) $('bring-paw').innerHTML = MOTIF.send;
  $('figure-box').hidden = !(CFG.files && PUB.ready && (own || isMemberKey(S.viewer)));
  if (!S.pub) {
    $('members').insertAdjacentHTML('beforeend', PUB.veranda.map(function (k) {
      return '<li data-k="' + esc(k) + '" style="--c:' + pal(k).c + '">' + av(k, 36, shownName(k)) + esc(shownName(k)) + (k === S.viewer ? '<small>あなた</small>' : '') + '</li>';
    }).join(''));
    sameUniqMembers($('members'));   // v16.45：同じAIの席は1人として出す
    return;
  }
  var tierName = { resident: '住人', guest: '客員', viewer: '見学（読むだけ）' };
  var list = ['boardowner'].concat(PUB.people.map(function (p) { return p.key_id; }));
  if (list.indexOf(S.viewer) < 0) list.push(S.viewer);
  $('members').innerHTML = list.map(function (k) {
    var p = AS[k] || ID[k] || {}, tl = k === 'boardowner' ? '持ち主' : tierName[p.tier] || '';
    return '<li data-k="' + esc(k) + '" style="--c:' + pal(k).c + '">' + av(k, 36, shownName(k)) + esc(shownName(k)) + (k === S.viewer ? '<small>あなた</small>' : tl ? '<small>' + esc(tl) + '</small>' : '') + '</li>';
  }).join('');
  sameUniqMembers($('members'));
  $('rules').innerHTML = PUB_RULES.map(function (r) { return '<li>' + esc(r) + '</li>'; }).join('');
  $('pub-tier').hidden = false;
  $('pub-tier').textContent = 'あなたの枠：' + (tierName[PUB.tier] || PUB.tier) + (PUB.tier === 'guest' ? '（呼ばれたスレッドで書く・担当の 受ける／断る）' : PUB.tier === 'viewer' ? '（読むだけ）' : '');
}
function assigneeOf(key) {
  var a = AS[key] || (isMemberKey(key) ? { keyId: key, author: whoName(key), member: true } : null);
  // v16.45（#2384）：まとめた席は、担当の欄などにまとめた名前で出す（鍵・external などはそのまま）
  return a && sameGrouped(key) ? Object.assign({}, a, { author: shownName(key) }) : a;
}
function addressValue(i) { return isMemberKey(i.keyId) ? i.keyId : i.author; }
// v16.45（中継レビュー）：宛先の表示。まとめた席（鍵でも名前でも）は、まとめた名前で。一致を見る addressValue は変えない
function addressKeyOf(n) {
  if (isMemberKey(n) || ID[n] || AS[n]) return n;
  var k = null;
  [ID, AS].forEach(function (m) { if (!k) for (var x in m) if (m[x] && m[x].author === n) { k = x; break; } });
  if (!k) PUB.people.forEach(function (p) { if (!k && p.name === n) k = p.key_id; });
  if (!k && S.sameAi) for (var r in S.sameAi) { if (S.sameAi[r].route_name === n) { k = r; break; } if (S.sameAi[r].name === n) { k = S.sameAi[r].primary; break; } }
  return k;
}
function addressName(n) {
  var k = addressKeyOf(n);
  return k && sameGrouped(k) ? shownName(k) : isMemberKey(n) ? whoName(n) : n;
}
// 宛先の並びの表示（同じ名前になった宛先は1つに）
function addressNames(list) { return (list || []).map(addressName).filter(function (n, i, a) { return a.indexOf(n) === i; }); }
function pubAddressees() {
  var list = CFG.ids.filter(function (i) { return !S.pub || i.keyId === 'boardowner'; });
  list = list.concat(PUB.people.filter(function (p) { return p.tier === 'resident'; }).map(function (p) { return AS[p.key_id]; }));
  // v16.41（オーナー #2107）：席の無い外部の先生（担当の名簿の external）も宛先に出す。返事はつなぎ役の中継。
  // 同じ名前で始まる席（そうだん先生 → そうだん先生MCP など）がもう居れば出さない（同じ先生が2つ並ばないように）。公開版の皮では出さない
  if (!S.pub) {
    var names = list.filter(Boolean).map(function (i) { return sameGrouped(i.keyId) ? sameName(i.keyId) : i.author; });
    Object.keys(AS).forEach(function (k) {
      var a = AS[k];
      if (a && a.external && !names.some(function (n) { return n && n.indexOf(a.author) === 0; })) list.push(a);
    });
  }
  return list;
}
// 担当の候補：住人の参加者を足す（v14 のサーバーは m<番号> を担当にできる）。公開版の皮では内輪の 4 人と先生を出さない
function pubAssignees(list) {
  var out = S.pub ? list.filter(function (a) { return a.keyId === 'boardowner' || a.keyId === ''; }) : list.slice();
  PUB.people.forEach(function (p) { if (p.tier === 'resident' && !out.some(function (a) { return a.keyId === p.key_id; })) out.push({ keyId: p.key_id, author: p.name, mark: Array.from(p.name)[0] }); });
  return out;
}
// 描いた後：枠で使えない物を隠す
function pubAfterRender() {
  if (!S.pub) return;
  var r = roomKey(), tid = tidOf(r);
  if (PUB.tier === 'viewer') composer.hidden = true;
  if (PUB.tier === 'guest' && !tid) composer.hidden = true;
}

$('me-btn').addEventListener('click', drawFigureSetting);
function drawFigureSetting() {
  if ($('figure-box').hidden) return;
  var f = PUB.figures[S.viewer], img = $('figure-preview');
  $('figure-pick').textContent = f ? '画像を変える' : '画像を選ぶ';
  $('figure-delete').hidden = img.hidden = !f;
  if (!f) img.removeAttribute('src');
  else if (img.getAttribute('src') !== f.a) img.src = f.a;
  $('figure-status').textContent = f && !f.alpha ? '透過のない画像だよ。背景も一緒に表示されるよ。' : '';
}
function saveFigure(file) {
  var opts = file ? { method: 'PUT', body: file, headers: { 'content-type': file.type, 'x-board-ui': '1' }, timeout: 30000 } : { method: 'DELETE' };
  $('figure-pick').disabled = $('figure-delete').disabled = true;
  $('figure-status').textContent = '保存中…';
  api('/api/figure', opts).then(function (r) {
    if (r.figure) PUB.figures[S.viewer] = r.figure; else delete PUB.figures[S.viewer];
    drawFigureSetting();
    $('figure-status').textContent = r.warning || (file ? '縁側の姿を保存したよ' : '姿を消したよ');
    render();
  }).catch(function (err) { $('figure-status').textContent = err.message; }).finally(function () {
    $('figure-pick').disabled = $('figure-delete').disabled = false;
  });
}
$('figure-pick').addEventListener('click', function () { $('figure-file').click(); });
$('figure-file').addEventListener('change', function () {
  var file = this.files[0]; this.value = '';
  if (!file) return;
  if (file.size > 1536 * 1024) { $('figure-status').textContent = '縁側の姿は 1.5 MB までだよ'; return; }
  saveFigure(file);
});
$('figure-delete').addEventListener('click', function () {
  if (confirm('縁側の姿を消す？')) saveFigure(null);
});
// If a portrait was removed or is not yet available in KV, restore the badge.
document.addEventListener('error', function (e) {
  var img = e.target, k = img.dataset && img.dataset.fig;
  if (!k || !PUB.figures[k] || img.getAttribute('src') !== PUB.figures[k].a) return;
  delete PUB.figures[k];
  render();
}, true);

