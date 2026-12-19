/* idobata ひるの縁側 v10 — 画面の動き（本物の API につなぐ）。v9: 朝・昼・夕・夜の空、広い会話の欄（待っている人は 1 行・帯は細くなる）、ホーム画面に置ける形（manifest＋service worker）
   v10: 見た（既読）・あとで・当番の表示と操作（表 0005 が無い間は出さない）、動きを増やした（時間ごとの葉・露・とんぼ・蛍、湯気、入る・送る時の動き）。
        動きは transform と opacity だけ。タブが裏にある間は止め、prefers-reduced-motion と「動きを止める」では全部止める（rAF の回し続けは使わない）
   v12: 自分の投稿は右（顔は右端・LINE の形）、人も顔（登録したアイコン、無ければ水彩の丸に頭文字）から話す。アイコンの登録、反応（6 つのスタンプ）、通知（Web Push）、もっと遊ぶ動き
   決まり: 人が書いた物（本文・名前・題名・ファイル名）は必ず esc() してから入れる。
           人物の絵は、ログインできてから初めて読む（ログインの画面には出さない）。 */
'use strict';
var $ = function (id) { return document.getElementById(id); };
var ID = {}, AS = {};
CFG.ids.forEach(function (i) { ID[i.keyId] = i; });
CFG.assignees.forEach(function (a) { AS[a.keyId] = a; });
var BY_NAME = {};
CFG.ids.forEach(function (i) { BY_NAME[i.author] = i; });
// 見た目の色（v4/v5 の色表）。名前の色はどれも紙の上で 4.5:1 以上
var PAL = {
  boardowner: { c: '#2759a3', avc: '#3867ab', cw: 'rgba(56,103,171,.12)', pin: '#8fb0dd' },
  tsunagi: { c: '#6a4eb0', avc: '#6a4eb0', cw: 'rgba(116,88,184,.14)', pin: '#a993d6', art: 'tsunagi' },
  tetsudai: { c: '#1f6e4e', avc: '#1f6e4e', cw: 'rgba(60,160,120,.15)', pin: '#6fc3a0', art: 'tetsudai' },
  mimawari: { c: '#9e480b', avc: '#9e480b', cw: 'rgba(242,153,74,.17)', pin: '#f2a25a', art: 'mimawari' },
  soudan: { c: '#b03d25', avc: '#b03d25', cw: 'rgba(239,127,106,.16)', pin: '#ef8f6f', art: 'soudan' },
  codex: { c: '#1f6a90', avc: '#1f6a90', cw: 'rgba(121,184,217,.2)', pin: '#79b8d9', art: 'codex' }
};
var GRAY = { c: '#5c4d42', avc: '#7a6a58', cw: 'transparent', pin: '#c9b08a' };
var ST_COLOR = { new: '#6b5d52', planning: '#8a5200', doing: '#2759a3', checking: '#1f6e4e', asking: '#ad2c2a', done: '' };
var RELAY_COLOR = { pending: '#ad2c2a', relayed: '#2759a3', awaiting: '#8a5200', done: '#5c4d42' };
var ICO = {
  chev: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 3l5 5-5 5" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  reply: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 6L4 12l6 6M4.5 12H14a6 6 0 0 1 6 6v1" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  check: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.5l3.2 3.2L13 5" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  arr: '<svg class="arr" viewBox="0 0 14 14" aria-hidden="true"><path d="M2 7h9M8 3.5L11.5 7 8 10.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  doc: '<svg viewBox="0 0 24 28" aria-hidden="true"><path d="M3 2h12l6 6v18H3z" fill="#fdf3e2" stroke="#ad4d17" stroke-width="1.8" stroke-linejoin="round"/><path d="M15 2v6h6" fill="none" stroke="#ad4d17" stroke-width="1.8" stroke-linejoin="round"/><path d="M7 14h10M7 18h10M7 22h6" stroke="#ad4d17" stroke-width="1.8" stroke-linecap="round"/></svg>',
  cv: '<svg class="cv" viewBox="0 0 12 12" aria-hidden="true"><path d="M2 4l4 4 4-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  eye: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M1.5 8s2.4-4.3 6.5-4.3S14.5 8 14.5 8 12.1 12.3 8 12.3 1.5 8 1.5 8z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><circle cx="8" cy="8" r="2.1" fill="currentColor"/></svg>',
  clock: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8.4" r="5.9" fill="none" stroke="currentColor" stroke-width="2"/><path class="hand" d="M8 5.4v3.2l2.2 1.4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>'
};
var GO = '<span class="go" aria-hidden="true">' + ICO.chev + '</span>';
/* v11：送るボタンと封蝋の絵がら（motif）。内輪用は肉球（paw）、公開用を作る時は SKIN.motif を 'leaf' にすれば葉に替わる。
   肉球の形はここ以外に置かない。.pd は「順に ぽん と出る」部品（いちばん大きい物が先） */
var SKIN = { motif: 'paw' };
var MOTIFS = {
  paw: { name: '肉球',
    send: '<g fill="currentColor"><ellipse class="pd" cx="12" cy="15" rx="6" ry="4.9"/><circle class="pd" cx="4.6" cy="8.8" r="2.6"/><circle class="pd" cx="9.2" cy="4.4" r="2.6"/><circle class="pd" cx="14.8" cy="4.4" r="2.6"/><circle class="pd" cx="19.4" cy="8.8" r="2.6"/></g>',
    idle: '<path class="tl" d="M2 20c7 0 11-2.6 13.4-7.6S20.6 3 25.8 3c3.2 0 5.4 2 5.4 4.4" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round"/>',
    seal: '<ellipse class="pd" cx="42" cy="49" rx="10" ry="8.2"/><circle class="pd" cx="30" cy="38" r="4.2"/><circle class="pd" cx="37.5" cy="31.5" r="4.2"/><circle class="pd" cx="46.5" cy="31.5" r="4.2"/><circle class="pd" cx="54" cy="38" r="4.2"/>' },
  leaf: { name: '葉',
    idle: '<path class="tl" d="M4 20C6 10.5 14 4.2 29 3.2c-1 10.4-9 16-21 16.2z" fill="currentColor"/>',
    send: '<g fill="currentColor"><path class="pd" d="M3.5 18.5C3.5 9.5 9.5 3.5 20.5 3.2c.3 10.8-6 15.6-14.6 15.6-1 0-1.8-.1-2.4-.3z"/><circle class="pd" cx="20" cy="15.5" r="1.7"/><circle class="pd" cx="22" cy="11.2" r="1.3"/><circle class="pd" cx="16.8" cy="19" r="1.3"/></g>',
    seal: '<path class="pd" d="M30 53C30 40 37 32 54 30C54 45 47 53 34 54L47 37Z"/>' }
};
var MOTIF = MOTIFS[SKIN.motif] || MOTIFS.leaf;
var SEAL = '<svg class="seal" viewBox="0 0 84 84" aria-hidden="true"><circle cx="42" cy="42" r="41" fill="#fff"/><path fill="#cf4446" d="M42 7c5 0 7 4 12 5s9-2 12 3-1 8 1 12 6 6 5 12-5 6-6 10 2 9-3 12-8 0-12 2-6 6-12 6-7-4-11-5-9 2-12-3 1-8-1-12-6-6-5-12 5-6 6-10-2-9 3-12 8 0 12-2 6-6 11-6z"/><path fill="#a3302f" d="M67 30c4 4 5 6 4 9-1 6-5 6-6 10s2 9-3 12-8 0-12 2-6 6-12 6c-4 0-7-3-9-4 16 1 33-9 38-35z" opacity=".5"/><g fill="#fff">' + MOTIF.seal + '</g></svg>';

/* ── 状態 ── */
var S = { pub: !CFG.board, view: 'home', viewer: null, threads: [], lobbyLast: 0, waits: [], waitsTotal: 0, waitsByPost: {}, posts: [], postsKey: null, topId: 0,
  replyTo: null, crestPair: null, sealed: null, sealAnim: false, tpanel: false, wsAll: false, bandAll: false, compact: false, loaded: false,
  duty: null, dutyInfo: null, rdReady: false, icons: {}, rxReady: false, sameAi: null };
var postsById = {};
var loading = false, again = false, sending = false;
var mq = matchMedia('(min-width:1000px)');
var wide = mq.matches;
var seen = {};
try { seen = JSON.parse(localStorage.getItem('idobataSeen') || '{}') || {}; } catch (e) { seen = {}; }
function saveSeen() { try { localStorage.setItem('idobataSeen', JSON.stringify(seen)); } catch (e) {} }
var composer = $('post-form'), bodyEl = $('body'), sendBtn = $('send'), feed = $('feed'), feedin = $('feedin'), replyInput = $('reply-to');

/* ── 小さな道具 ── */
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
function pal(k) { k = lookKey(k); return PAL[k] || GRAY; }
// v16.16（#1362）：中継の印（relay_from）が付いていても、本文がその先生への呼びかけなら付け間違い。サーバーの realRelay と同じ見分け方
// v16.17：同じAIにまとめた経路の名前・「。」「〜」「空白」・名前だけの行も見る。最後の行の名前だけは署名（サーバーの relayVocRe と同じ）
var RELAY_VOC_RE = {};
function relayVoc(body, k) {
  var names = [], a = AS[k] || ID[k], p = sameKey(k);
  if (a && a.author) names.push(a.author);
  if (S.sameAi) Object.keys(S.sameAi).forEach(function (r) {
    var g = S.sameAi[r];
    if (g.primary === p || r === k) { names.push(g.route_name || r); names.push(g.name || g.primary); }
  });
  names = names.filter(function (n, i) { return n && names.indexOf(n) === i; });
  if (!names.length) return false;
  var alts = names.map(function (n) { return n.replace(/先生$/, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }).filter(Boolean)
    .sort(function (x, y) { return y.length - x.length; }).map(function (s) { return s + '(?:先生)?'; }).join('|');
  var re = RELAY_VOC_RE[alts] || (RELAY_VOC_RE[alts] = {
    call: new RegExp('(?:' + alts + ')(?:[、，,♡！!？?〜～]|へ(?=[、。，,♡！!\\s]|$))|(?:^|\\n)[ 　]*(?:(?:' + alts + ')[。]|(?:' + alts.split('(?:先生)?').join('先生') + ')[ 　]|(?:' + alts + ')[ 　]*\\n)', 'i'),
    sig: new RegExp('(?:^|\\n)[ 　]*[—―\\-－〜～]*[ 　]*(?:' + alts + ')[、。♡！!〜～ 　]*$', 'i') });
  return re.call.test(String(body || '').replace(/\s+$/, '').replace(re.sig, ''));
}
function relayKind(p) { return !!p && (p.kind === 'relay' || p.kind === 'relay_sum') && !!p.relay_from; }
function relayReal(p) { return relayKind(p) && !relayVoc(p.body, p.relay_from); }
function whoName(k) { return (ID[k] || AS[k] || {}).author || (isMemberKey(k) ? '参加者' : k) || '?'; }
// v16.15（#1296）同じAI：S.sameAi = { 経路の鍵: { primary, name（まとめ先の名前）, route_name } }。まとめが無ければ null（今までと同じ）
function sameKey(k) { var s = S.sameAi && k && S.sameAi[k]; return s ? s.primary : k; }
// v16.18：同じAIにまとめた時の見た目（顔・色・縁側の立ち絵）。表が絵の無い席（MCP の参加者など）でも、まとめの中で絵や
// アイコンを持っている方（元の先生・元の席）から引き継ぐ。持ち主が「見た目」を選んでいればその方（look）。
// おまかせなら、表が先、次に経路の鍵の順で最初に見つかった方。選んだ方が絵もアイコンも無くした時もおまかせに戻る。公開版の皮では変えない
function lookHas(x) { return !isMemberKey(x) && !!((PAL[x] && PAL[x].art) || (S.icons && S.icons[x])); }
function lookKey(k) {
  if (!S.sameAi || !k || S.pub) return k;
  var p = sameKey(k);
  if (p === k && !sameGrouped(k)) return k;
  var rs = Object.keys(S.sameAi).filter(function (r) { return S.sameAi[r].primary === p; }).sort();
  var ks = [p].concat(rs);
  var chosen = rs.length && S.sameAi[rs[0]].look;
  if (chosen && ks.indexOf(chosen) >= 0 && lookHas(chosen)) return chosen;
  for (var i = 0; i < ks.length; i++) if (lookHas(ks[i])) return ks[i];
  return k;
}
// v16.45（オーナー #2384・#2387）：人を指す所に出す名前。同じAIにまとめた席は、まとめた表示の名前（sameName）で出す
// （スレッドの担当・待ち・提案・中継・リアクション・縁側など）。席そのものを選ぶ所（担当の候補・当番の順番・まとめの設定・
// ログイン中の席）と、宛先の一致を見る所は whoName のまま
function shownName(k) { return sameGrouped(k) ? sameName(k) : whoName(k); }
// 鍵の並びを人の名前の並びに。同じAIの席は1つにまとめ、まとめた名前で（反応の「✓済み（…）」など）
function shownNames(keys) {
  var seen = {};
  return (keys || []).filter(function (k) { var p = sameKey(k); if (seen[p]) return false; seen[p] = 1; return true; }).map(shownName);
}
// サーバーから来た待ち・当番の { keyId, name } の名前を、まとめた名前に置き換える（サーバーの答えの形は変えない）
function sameNames(v, d) {
  if (!S.sameAi || !v || typeof v !== 'object' || (d = d || 0) > 6) return v;
  if (Array.isArray(v)) { v.forEach(function (x) { sameNames(x, d + 1); }); return v; }
  if (typeof v.keyId === 'string' && typeof v.name === 'string' && sameGrouped(v.keyId)) v.name = shownName(v.keyId);
  for (var k in v) if (v[k] && typeof v[k] === 'object') sameNames(v[k], d + 1);
  return v;
}
// メニューの「メンバー」：同じAIの2つ目以降の席（data-k）を外す。自分の席があればそちらを残す。まとめが無ければ何もしない
function sameUniqMembers(ul) {
  if (!S.sameAi || !ul) return;
  var keep = {}, lis = Array.prototype.slice.call(ul.querySelectorAll('li[data-k]'));
  lis.forEach(function (li) { var k = li.getAttribute('data-k'); if (sameGrouped(k) && (k === S.viewer || !keep[sameKey(k)])) keep[sameKey(k)] = li; });
  lis.forEach(function (li) { var k = li.getAttribute('data-k'); if (sameGrouped(k) && keep[sameKey(k)] !== li) li.remove(); });
}
function sameIs(a, b) { return !!a && !!b && sameKey(a) === sameKey(b); }
function sameGrouped(k) {
  if (!S.sameAi || !k) return false;
  if (S.sameAi[k]) return true;
  for (var r in S.sameAi) if (S.sameAi[r].primary === k) return true;
  return false;
}
function sameName(k) {
  var p = sameKey(k), n = whoName(p);
  if (S.sameAi) for (var r in S.sameAi) {
    var g = S.sameAi[r];
    if (g.primary !== p) continue;
    if (g.display) return g.display;   // v16.19：持ち主が選んだ表示の名前（担当・返信待ちの届く先は表のまま）
    if (n === '参加者' || n === p) return g.name;
  }
  return n;
}
// v16.19（オーナー）：まとめたら、縁側と見出しの絵には「表に出ている方」1人だけを出す。
// 表に出ている方＝見た目を使っている席（lookKey）。どの席にも絵が無ければ表の席。公開版の皮ではまとめを当てない
function sameFace(k) {
  if (!S.sameAi || !k || S.pub || !sameGrouped(k)) return k;
  var p = sameKey(k), l = lookKey(p);
  return lookHas(l) ? l : p;
}
// 縁側・見出しの絵に出してよい鍵か。まとめていない鍵と、表に出ている方は出す。ほかの席は、表に出ている方が絵を持っている時だけ隠す
// （表に出ている方が座れない時に、そのAIが縁側から消えないように）
function sameSeatOk(k, seated) {
  var f = sameFace(k);
  return f === k || !seated(f);
}
function art(name) { return S.viewer && CFG.art[name] ? CFG.art[name] : null; }
function markOf(k, name) {
  var a = ID[k] || AS[k];
  if (a && a.mark) return a.mark;
  var m = Array.from(String(name || '?')).find(function (ch) { return /[\p{L}\p{N}]/u.test(ch); });
  return m || '?';
}
// 顔のアイコン（v12：どこでもこの 1 つ）。登録したアイコン → AI の顔の絵（全身の絵から切った顔）→ 水彩の丸に頭文字（パレットの色）。
// どれも同じ大きさ。data-av…は、アイコンが変わった時にその場で描き替えるための印（読み直さない）
var badIcon = {};
function avSrc(k) {
  k = lookKey(k);   // v16.18
  if (S.pub || isMemberKey(k)) return null;
  var ic = S.viewer && S.icons && S.icons[k];
  if (ic && !badIcon[ic] && /^\/icon\/[a-z0-9_-]+\.[0-9a-f]{10}\.(webp|png|jpg)(?:\?v=2)?$/.test(ic)) return { src: ic, icon: true };
  var p = pal(k), f = SKIN.faces !== false && p.art ? art('face-' + p.art) : null;
  return f ? { src: f, icon: false } : null;
}
function avPlain(k, size, name, cls) {
  var p = pal(k), m = markOf(k, name);
  var c = 'av wc' + (isMemberKey(k) ? ' member' : '') + (cls ? ' ' + cls : '') + (AS[k] && AS[k].external ? ' ext' : '');
  var fs = Array.from(m).length > 1 ? ';font-size:' + Math.round(size * 0.32) + 'px' : '';
  return '<span class="' + c + '"' + avData(k, size, name, cls) + ' style="--s:' + size + 'px;--avc:' + p.avc + fs + '" aria-hidden="true"><b>' + esc(m) + '</b></span>';
}
function avData(k, size, name, cls) { return ' data-av="' + esc(k || '') + '" data-avs="' + size + '"' + (name ? ' data-avn="' + esc(name) + '"' : '') + (cls ? ' data-avc="' + esc(cls) + '"' : ''); }
function av(k, size, name, cls) {
  var p = pal(k), s = avSrc(k);
  if (!s) return avPlain(k, size, name, cls);
  var c = 'av' + (s.icon ? ' icon' : '') + (cls ? ' ' + cls : '') + (AS[k] && AS[k].external ? ' ext' : '');
  return '<span class="' + c + '"' + avData(k, size, name, cls) + ' style="--s:' + size + 'px;--avc:' + p.avc + '"><img src="' + esc(s.src) + '" alt="" decoding="async"></span>';
}
function dur(m) { return m < 60 ? m + '分' : m < 1440 ? Math.floor(m / 60) + '時間' : Math.floor(m / 1440) + '日'; }
function since(iso) { var t = Date.parse(iso); return isNaN(t) ? null : Math.max(0, Math.floor((Date.now() - t) / 60000)); }
function hhmm(iso) {
  var d = new Date(iso);
  if (isNaN(d)) return esc(iso);
  var t = d.toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === new Date().toDateString() ? t : (d.getMonth() + 1) + '/' + d.getDate() + ' ' + t;
}
// 日本時間。「あとで」の時刻は日本時間で選んで、+09:00 をつけて送る（サーバーは時差の無い時刻を断る）
var JST_MS = 9 * 3600000;
function jstParts(ms) { var d = new Date(ms + JST_MS); return { y: d.getUTCFullYear(), mo: d.getUTCMonth() + 1, d: d.getUTCDate(), h: d.getUTCHours(), mi: d.getUTCMinutes() }; }
function p2(n) { return (n < 10 ? '0' : '') + n; }
function jstIso(ms) { var p = jstParts(ms); return p.y + '-' + p2(p.mo) + '-' + p2(p.d) + 'T' + p2(p.h) + ':' + p2(p.mi) + ':00+09:00'; }
function jstHM(v) { var t = typeof v === 'number' ? v : Date.parse(v); if (isNaN(t)) return ''; var p = jstParts(t); return p.h + ':' + p2(p.mi); }
function jstAt(baseMs, addDays, h, mi) { var p = jstParts(baseMs); return Date.UTC(p.y, p.mo - 1, p.d + addDays, h, mi) - JST_MS; }
function laterOn(x) { return !!(x && x.later && Date.parse(x.later) > Date.now()); }
function sizeText(n) { return n >= 1048576 ? (n / 1048576).toFixed(n >= 10485760 ? 0 : 1) + 'MB' : n >= 1024 ? Math.round(n / 1024) + 'KB' : n + 'B'; }
function threadOf(id) { id = Number(id); return S.threads.find(function (t) { return t.id === id; }); }
function tidOf(v) { return v && v[0] === 'T' ? Number(v.slice(1)) : null; }
// いま右（スマホでは画面いっぱい）に出ている部屋。PC の「縁側」は雑談を右に出す
function roomKey() { return S.view === 'home' ? (wide ? 'lobby' : null) : S.view; }
function feedKey() { var r = roomKey(); return r && r !== 'threads' ? r : 'lobby'; }
function roomVisible() { var r = roomKey(); return !!r && r !== 'threads'; }
function short(s, n) { s = String(s || ''); return s.length > n ? s.slice(0, n) + '…' : s; }

var toastTimer = 0;
function toast(msg, err) {
  var el = $('toast');
  el.innerHTML = (err ? '' : ICO.check) + esc(msg);
  el.classList.toggle('err', !!err);
  el.setAttribute('role', err ? 'alert' : 'status');
  el.classList.remove('off');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function () { el.classList.add('off'); }, err ? 6000 : 2800);
}
$('toast').addEventListener('click', function () { $('toast').classList.add('off'); });

// v11：失敗の種類を分ける。err.kind = 'http'（4xx で JSON の error がある＝本当に断られた）／'unknown'（つながらない・時間切れ・5xx・429・JSON でない・error の無い応答＝届いたか分からない）／'auth'
// GET は 15 秒で打ち切る（AbortController）。opts.timeout で道ごとに変えられる（投稿は 20 秒）。文言は data.error（Worker の言葉）をそのまま。無い時は「失敗しちゃった（番号）」・「つながらなかった」
// v12（#725）：上の段の「HH:MM に読んだよ」。時刻はいつも全部見せる（切らない）。399px 以下では後ろを小さな「既読」、359px 以下は時刻だけにし、読み上げは aria-label で「HH:MM に読んだよ」のまま
function readStatus(hm) {
  var st = $('status'), b = document.createElement('b'), tail = document.createElement('span'), short = document.createElement('span');
  b.className = 'st-time'; b.textContent = hm;
  tail.className = 'st-tail'; tail.textContent = ' に読んだよ';
  short.className = 'st-short'; short.textContent = '既読'; short.setAttribute('aria-hidden', 'true');
  st.textContent = ''; st.append(b, tail, short); st.classList.add('has-time');
  st.setAttribute('aria-label', hm + ' に読んだよ');
}
function apiErr(msg, kind, status) { var e = new Error(msg); e.kind = kind; e.status = status || 0; return e; }
function api(path, opts) {
  opts = Object.assign({}, opts || {});
  var method = String(opts.method || 'GET').toUpperCase();
  var ms = opts.timeout != null ? opts.timeout : method === 'GET' ? 15000 : 0;
  delete opts.timeout;
  var ctl = ms && window.AbortController ? new AbortController() : null, tm = 0, timedOut = false;
  var init = Object.assign({ headers: { 'content-type': 'application/json', 'x-board-ui': '1' }, credentials: 'same-origin' }, opts);
  if (ctl) { init.signal = ctl.signal; tm = setTimeout(function () { timedOut = true; ctl.abort(); }, ms); }
  return fetch(path, init).then(function (res) {
    return res.text().then(function (txt) {
      var data = null;
      try { data = txt ? JSON.parse(txt, CFG.board ? undefined : publicLabels) : null; } catch (e) { data = null; }
      if (data !== null && typeof data !== 'object') data = null;
      if (res.status === 401) { showLogin(); throw apiErr('unauthorized', 'auth', 401); }
      // Worker は失敗も必ず JSON の error で返す。error の無い失敗（途中の道・プロキシの 502・429 など）は、何が起きたか後で分かるように番号を添える（中身は出さない）
      if (!res.ok) throw apiErr((data && data.error) || '失敗しちゃった（' + res.status + '）', res.status >= 500 || res.status === 429 || !data || !data.error ? 'unknown' : 'http', res.status);
      if (!data) throw apiErr('失敗しちゃった（' + res.status + '）', 'unknown', res.status);
      return data;
    });
  }, function () {
    throw apiErr(timedOut ? '時間がかかりすぎて、つながらなかった' : 'つながらなかった', 'unknown', 0);
  }).then(function (d) { clearTimeout(tm); return d; }, function (e) {
    clearTimeout(tm);
    if (timedOut && e.kind !== 'auth') throw apiErr('時間がかかりすぎて、つながらなかった', 'unknown', 0);
    if (!e.kind) throw apiErr('つながらなかった', 'unknown', 0);   // 本文を読む途中で切れた
    throw e;
  });
}

/* v16.35（つなぎ役 #1818・みまわり役 #1816・てつだい役 #1811）：状態を変えるボタンは「押した → 反映中… → 反映したよ」を文字でも見せる。
   押したら止めて（連打させない）「反映中…」、返ってきたら「反映したよ」（読み直しで新しい画面に替わる）、だめなら元の文字に戻して理由を出す */
var syncing = {};   // 送っている間の操作（読み直しで描き直したボタンも止めたままにする）
function syncStart(b, key) {
  if (!b || b.dataset.sync || (key && syncing[key])) return false;
  if (key) syncing[key] = 'on';
  b.dataset.sync = 'on'; b.dataset.syncLabel = b.innerHTML; b.dataset.syncKey = key || '';
  b.disabled = true; b.setAttribute('aria-busy', 'true');
  b.innerHTML = '<span class="sync-dot" aria-hidden="true"></span>反映中…';
  return true;
}
function syncEnd(b, ok) {
  if (!b) return;
  var key = b.dataset.syncKey;
  b.removeAttribute('aria-busy');
  if (ok) { if (key) syncing[key] = 'done'; b.dataset.sync = 'done'; b.innerHTML = '✓ 反映したよ'; return; }   // 止めたまま。読み直しが終わったら syncFree(key) で放す
  if (key) delete syncing[key];
  b.innerHTML = b.dataset.syncLabel || b.innerHTML; b.disabled = false;
  delete b.dataset.sync; delete b.dataset.syncLabel; delete b.dataset.syncKey;
}
function syncFree(key) { if (key) delete syncing[key]; }
// 描き直したボタン：送っている途中の操作なら止めた「反映中…」、届いて読み直しを待つ間は止めた「✓ 反映したよ」で出す
// （v16.36・中継レビュー：v16.35 は届いた後の描き直しで「反映中…」に戻って見えた）
function syncAttr(key) { return syncing[key] === 'done' ? ' disabled data-sync="done"' : syncing[key] ? ' disabled aria-busy="true" data-sync="on"' : ''; }
function syncText(key, label) { return syncing[key] === 'done' ? '✓ 反映したよ' : syncing[key] ? '<span class="sync-dot" aria-hidden="true"></span>反映中…' : label; }
