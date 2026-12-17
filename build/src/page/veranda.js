/* ── 縁側の席（v5 の席の表。どの絵が来ても、同じ決まりで すわらせる） ── */
var ST = CFG.staging;
function depth(scr, y) { var p = ST.persp[scr]; return (y - p.horizon) / (p.at - p.horizon); }
// 公開版は FILES の全身の絵だけ。内輪の絵にはフォールバックしない。
function figOf(k) { return S.pub || isMemberKey(k) ? PUB.figures[k] : ST.figs[k]; }
function seatPlan(scr, cast) { var sl = ST.slots.filter(function (s) { return s.screen === scr; }); return cast.filter(function (k) { return figOf(k); }).slice(0, sl.length).map(function (k, i) { return { s: sl[i], k: k }; }); }
function U(n) { return 'calc(' + (+n).toFixed(2) + ' * var(--u))'; }
function PX(n) { return (+n).toFixed(1) + 'px'; }
function propHtml(scr, name, x, y, sc, q, z) {
  var pr = ST.props[name]; if (!pr || !art(pr.a)) return '';
  var w = pr.w * depth(scr, y) * sc, h = w * pr.r;
  var zz = z === undefined ? Math.round(y) : z;
  var out = '<img class="prop" data-prop="' + name + '" src="' + art(pr.a) + '" alt="" draggable="false" style="left:' + q(x - w / 2) + ';top:' + q(y - h) + ';width:' + q(w) + ';z-index:' + zz + '">';
  // v10：湯のみとお盆の茶から、湯気がゆらゆら上がる（動きを止めると出さない）
  var st = name === 'cup' ? { cx: x - 0.05 * w, top: y - h + 0.45 * h, sw: 0.5 * w, sh: 0.85 * w } : name === 'tray' ? { cx: x - 0.26 * w, top: y - h + 0.42 * h, sw: 0.24 * w, sh: 0.36 * w } : null;
  if (st) out += '<span class="steam" aria-hidden="true" style="left:' + q(st.cx - st.sw / 2) + ';top:' + q(st.top - st.sh) + ';width:' + q(st.sw) + ';height:' + q(st.sh) + ';z-index:' + zz + '"><i></i><i></i><i></i></span>';
  return out;
}
// 左右の端の空き：人物（絵が無ければ座布団）が、枠の左右の端から pad より近くならないように、席ごと内へ寄せる
function seatX(scr, s, k) {
  var p = ST.persp[scr]; if (!p.w || !p.pad) return s.x;
  var f = figOf(k), hb = p.h * depth(scr, s.y), zw = hb * 0.62;
  var l = s.x - zw / 2, r = s.x + zw / 2;
  var fw = hb * s.scale * (f.tall || 1) * f.w / f.h, flip = s.flip && !f.noFlip, ax = flip ? 1 - f.ax : f.ax;
  l = Math.min(l, s.x - ax * fw); r = Math.max(r, s.x - ax * fw + fw);
  var lo = p.pad[0] === null ? -1e9 : p.pad[0], hi = p.pad[1] === null ? 1e9 : p.w - p.pad[1];
  return s.x + Math.max(0, lo - l) - Math.max(0, r - hi);
}
function seatHtml(scr, x, i, q, said) {
  var s = Object.assign({}, x.s, { x: seatX(scr, x.s, x.k) }), k = x.k;
  var f = figOf(k), hb = ST.persp[scr].h * depth(scr, s.y), z = s.z === undefined ? Math.round(s.y) : s.z;
  var zw = hb * 0.62, zh = zw * 52 / 120;
  var h = '<img class="zabu" src="' + art(f.zabu) + '" alt="" draggable="false" style="left:' + q(s.x - zw / 2) + ';top:' + q(s.y - zh * 0.64) + ';width:' + q(zw) + '">';
  var fh = hb * s.scale * (f.tall || 1), fw = fh * f.w / f.h, flip = s.flip && !f.noFlip, ax = flip ? 1 - f.ax : f.ax;
  h += '<span class="fw' + (flip ? ' flip' : '') + '" style="left:' + q(s.x - ax * fw) + ';top:' + q(s.y - fh + (f.drop || 0)) + ';width:' + q(fw) + ';height:' + q(fh) + '"><img class="fig" data-fig="' + k + '" data-slot="' + s.id + '" src="' + art(f.a) + '" alt="" draggable="false" style="--ax:' + f.ax + ';--d:' + (scr === 'home' ? -i * 0.9 : -i * 2.2).toFixed(1) + 's"></span>';
  if (said) h += '<span class="said" style="left:' + q(s.x - 13) + ';top:' + q(s.y - fh - 14) + '">♪</span>';
  var out = '<span class="seat" data-seat="' + k + '" data-slot="' + s.id + '" style="z-index:' + z + '">' + h + '</span>';
  if (f.item) out += propHtml(scr, f.item, s.x + s.item[0], s.y + s.item[1], 1, q);
  (s.props || []).forEach(function (p) { out += propHtml(scr, p[0], s.x + p[1], s.y + p[2], p[3], q); });
  return out;
}
function shadeHtml(scr, x, q) {
  var s = Object.assign({}, x.s, { x: seatX(scr, x.s, x.k) });
  var hb = ST.persp[scr].h * depth(scr, s.y), zw = hb * 0.62, zh = zw * 52 / 120;
  return '<i class="shade" data-shade="' + x.k + '" style="left:' + q(s.x - zw * 0.26) + ';top:' + q(s.y - zh * 0.46) + ';width:' + q(zw * 1.46) + ';height:' + q(zh * 1.16) + '"></i>';
}
var ART_TO_KEY = {};
Object.keys(PAL).forEach(function (k) { if (PAL[k].art) ART_TO_KEY[PAL[k].art] = k; });
function figNames(ks) { return ks.map(function (a) { return sameName(ART_TO_KEY[a]); }).join('、'); }
// v16.19：縁側の絵（ST.order は絵の名前、家族の席は参加者の鍵）に、まとめた席が二重に出ないようにする
function seatedKey(k) { return !!k && (ST.order.indexOf(PAL[k] && PAL[k].art) >= 0 && !!ST.figs[PAL[k].art] || (PUB.veranda.indexOf(k) >= 0 && !!figOf(k))); }
function artCast(list) { return list.filter(function (a) { var k = ART_TO_KEY[a]; return !k || sameSeatOk(k, seatedKey); }); }
// Keep the five original characters in place. The back row has room at either end.
var familySlots = [{ id: 'left', x: 48, y: 103, scale: 1 }, { id: 'right', x: 264, y: 86, scale: 1 }];
function familyPlan() {
  // v16.18：同じAIにまとめた席は、表に出ている方（見た目を貸した方）が縁側にいる時だけ、二人目として座らせない
  // （表に出ている方が縁側にいない時は外さない。そのAIが縁側から消えないように。中継レビュー）。v16.19：sameSeatOk にまとめた
  var cast = PUB.veranda.filter(function (k) { return k !== S.viewer && sameSeatOk(k, seatedKey); });
  if (isMemberKey(S.viewer)) cast.unshift(S.viewer);
  return pubHomeSeats(cast, familySlots.length).map(function (k, i) { return { k: k, s: familySlots[i] }; });
}
var heroDrawn = '';
function renderHero() {
  if (S.pub) return pubHero();   // v15：公開版の皮（人物の絵を読まない）
  var cast = artCast(ST.order);   // v16.19：まとめたら表に出ている方だけ
  var speaker = lastSpeakerArt();
  var family = familyPlan();
  var sig = cast.join() + '|' + speaker + '|' + JSON.stringify(family.map(function (x) { return pubSeatKey(x.k); }));
  if (sig !== heroDrawn && S.viewer) {
    heroDrawn = sig;
    var plan = seatPlan('home', cast);
    $('hero-scene').src = CFG.art.hero;
    $('hero-shades').innerHTML = plan.map(function (x) { return shadeHtml('home', x, U); }).join('') +
      family.map(function (x) { return pubShade('home', x.s, U); }).join('');
    $('hero-figs').innerHTML = plan.map(function (x, i) { return seatHtml('home', x, i, U, x.k === speaker); }).join('') +
      family.map(function (x, i) { return pubSeat('home', x.s, x.k, i, U); }).join('');
  }
  var newLobby = unread('lobby', S.lobbyLast) && !(wide && roomKey() === 'lobby');
  $('hero-new').hidden = !newLobby;
  var sp = speaker ? sameName(ART_TO_KEY[speaker]) : '';
  $('hero-sub').textContent = '縁側の座布団・' + (sp ? 'さっき ' + sp + ' が話したよ' : 'スレッドに入らない話');
  var names = [figNames(cast)].concat(family.map(function (x) { return x.k === S.viewer ? 'あなた' : sameName(x.k); }));
  $('hero').setAttribute('aria-label', '雑談にすわる（' + (newLobby ? '新着あり・' : '') + '縁側に ' + names.join('、') + ' がすわっている' + (sp ? '・さっき ' + sp + ' が話した' : '') + '）');
  if (wide) $('hero').setAttribute('aria-pressed', String(roomKey() === 'lobby')); else $('hero').removeAttribute('aria-pressed');
  $('well').src = CFG.art.well;
}
// さいごに雑談で話した人（3分以内。自分は除く）
function lastSpeakerArt() {
  if (feedKey() !== 'lobby') return null;
  for (var i = S.posts.length - 1; i >= 0; i--) {
    var p = S.posts[i];
    if (p.kind === 'assign' || p.kind === 'status' || p.kind === 'settle') continue;
    var m = since(p.created_at);
    if (m == null || m > 3) return null;
    var a = pal(p.author_id).art;
    return a && p.author_id !== S.viewer ? a : null;
  }
  return null;
}
// 雑談の帯の2人：全身の絵がある人から、雑談をひらくたびに くじ引きで2人（前の席・奥の席）。
// 直前と同じ2人（順番ちがいも同じとみなす）は引かない。前の組はタブを閉じるまで覚えておく
function pairKey(p) { return p.slice().sort().join('+'); }
function drawPair() {
  var all = artCast(ST.order).filter(function (k) { return figOf(k); });   // v16.19：まとめたら表に出ている方だけ
  if (all.length < 2) return all.slice();
  var last = ''; try { last = sessionStorage.getItem('idobataPair') || ''; } catch (e) {}
  var pick;
  for (var n = 0; n < 20; n++) {
    var a = all[Math.floor(Math.random() * all.length)], b = a;
    while (b === a) b = all[Math.floor(Math.random() * all.length)];
    pick = [a, b];
    if (pairKey(pick) !== last) break;
  }
  try { sessionStorage.setItem('idobataPair', pairKey(pick)); } catch (e) {}
  return pick;
}
function chatPair() { if (!S.crestPair) S.crestPair = drawPair(); return S.crestPair; }
var PAPERS = '<svg viewBox="0 0 200 132" width="200" height="132" style="left:0;top:0" aria-hidden="true"><g fill="#fffdf8" stroke="#e3d3b6" stroke-width="1"><rect x="14" y="62" width="40" height="30" rx="4" transform="rotate(-10 34 77)"/><rect x="50" y="24" width="32" height="24" rx="4" transform="rotate(8 66 36)"/></g><g fill="none" stroke="#c9b08a" stroke-width="2.2" stroke-linecap="round"><path d="M23 76l20-3.5M25 83l13-2.3"/><path d="M57 33l16 2.3"/></g><circle cx="33" cy="64" r="3.6" fill="#ef8f6f"/><circle cx="67" cy="25" r="3.4" fill="#6fc3a0"/></svg>';
var crestDrawn = '';
function renderCrest(kind, t) {
  if (S.pub) return pubCrest(kind, t);   // v15
  var cast = kind === 'chat' ? chatPair() : kind === 'threads' ? [ST.keeper] : [];
  if (kind === 'thread' && t) { var k = t.waiting_on && pal(t.waiting_on).art ? t.waiting_on : t.assignee; if (k && pal(k).art) cast = [pal(k).art]; }
  var sig = kind + '|' + cast.join();
  if (sig === crestDrawn) return;
  crestDrawn = sig;
  var plan = seatPlan(kind, cast), ks = plan.map(function (x) { return x.k; });
  var shades = plan.map(function (x) { var w = ST.persp[kind].h * depth(kind, x.s.y) * 0.62, sx = seatX(kind, x.s, x.k); return '<i class="shade" style="left:' + PX(sx - w * 0.42) + ';top:' + PX(x.s.y - 11 * depth(kind, x.s.y)) + ';width:' + PX(w * 1.2) + ';height:' + PX(15 * depth(kind, x.s.y)) + '"></i>'; }).join('');
  var seats = plan.map(function (x, i) { return seatHtml(kind, x, i, PX); }).join('');
  var el = $('crest');
  if (kind === 'chat') {
    el.innerHTML = (ks.length ? '<img class="ledge" src="' + art('ledge') + '" alt="" draggable="false">' : '') + shades + seats;
    el.setAttribute('aria-label', ks.length ? '紙の縁の小さな縁側：' + figNames(ks) + ' がすわっている' : '障子ごしの木漏れ日');
  } else {
    el.innerHTML = (kind === 'threads' ? PAPERS : '') + shades + seats;   // スレッドの中は紙の飾りを置かない（題名の札と「操作」の場所）
    el.setAttribute('aria-label', !ks.length ? (kind === 'threads' ? '掲示板の紙' : '縁側の板') : (kind === 'threads' ? '掲示板の番：' : 'このスレッドの番：') + figNames(ks));
  }
}

