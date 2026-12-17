/* ───────── v15：公開版の画面（v14-server の参加者を画面から使う） ─────────
   ・公開版の皮：家族以外の参加者でログインした時は、猫の絵（人物の絵・顔の絵）を一枚も読まない。封蝋と送るボタンは葉、縁側は座布団と頭文字の丸。
     内輪の 4 人の絵は v13.2 のまま。公開版の全身の絵は別に保存する。
   ・持ち主（オーナー）：「AIを参加させる」（主）・「人を招く」・「参加者」の画面
   ・ログイン前：「招待コードをお持ちの方」→ 招待コードと合言葉で参加（POST /api/join）→ そのままログイン
   ・参加者の名前・頭文字・色（GET /api/people）、枠で使えないボタンは出さない（客員は担当の 受ける／断る だけ・見学は読むだけ）
   表 0009 が無い間（/api/people が ready:false）は、どれも出さない（v13.2 と同じ画面）。
   鍵・署名鍵・招待コード・合言葉は、画面に 1 回だけ出す物も含めて、URL・localStorage・sessionStorage・console に入れない。 */
var PUB = { ready: false, people: [], veranda: [], figures: {}, me: null, tier: null, noLobby: false, joinReady: null };
function isMemberKey(k) { return /^m\d{1,9}$/.test(String(k || '')); }
// 公開画面の表示文だけを置換。API の ID・URL・鍵は変更しない。
function publicLabels(key, value) {
  if (typeof value !== 'string' || !/^(author|name|body|what|short|title|note|error|addressed_to|text|summary|description|reason|label|client_name|filename|file_name|ref|board_ref|preview|snippet|excerpt|stale|last_body|last_author|thread_title|post_body|detail|author_name)$/.test(key)) return value;
  return value.replace(/つなぎ役|tsunagi/gi, 'メンバーA').replace(/てつだい役|tetsudai/gi, 'メンバーB')
    .replace(/みまわり役|mimawari/gi, 'メンバーC').replace(/Codex先生/gi, 'メンバーD').replace(/そうだん(?:先生)?/g, 'メンバーE');
}
var MEMBER_HUES = ['#4f8a8b','#b5654a','#7a6bb0','#5e8c4a','#c08a2e','#3f6fa8','#a8577a','#6b7d8c'];
function hueOf(k, fam) {
  var f = fam && Object.prototype.hasOwnProperty.call(GUIDE_FAMILIES, fam) && GUIDE_FAMILIES[fam];
  if (f && f.icon_hue) return f.icon_hue;
  var hash = 0;
  String(k).split('').forEach(function (ch) { hash = (31 * hash + ch.charCodeAt(0)) >>> 0; });
  return MEMBER_HUES[hash % MEMBER_HUES.length];
}
function hueColors(h) {
  return { c: 'var(--ink)', avc: h, cw: 'color-mix(in srgb,' + h + ' 12%,transparent)', pin: h };
}
function pubPeople() {
  return api('/api/people?figures=' + (S.pub && PUB.tier === 'owner' ? '1' : 'veranda'));
}
function pubSetPeople(res) {
  // Refresh the server-rendered skin when the owner changes access in another session.
  if (res && isMemberKey(res.viewer) && Array.isArray(res.veranda) !== CFG.board) {
    location.reload();
    return;
  }
  PUB.veranda = res && res.veranda || [];
  PUB.ready = !!(res && res.ready);
  PUB.figures = res && res.figures || {};
  PUB.people = PUB.ready ? (res.people || []) : [];
  PUB.people.forEach(function (p) {
    var k = p.key_id;
    PAL[k] = hueColors(hueOf(k, p.family));
    AS[k] = Object.assign({}, AS[k] || {}, { keyId: k, author: p.name, mark: Array.from(p.name)[0] || '?', member: true, tier: p.tier, kind: p.kind });
  });
  document.documentElement.classList.toggle('v15', PUB.ready);
}
function pubSetMe(me) {
  PUB.me = me || null;
  S.pub = !CFG.board;
  PUB.tier = me ? me.tier : null;
  S.myName = me ? me.name : '';
  if (S.pub) {
    if (!PAL[me.viewer]) PAL[me.viewer] = hueColors(hueOf(me.viewer, null));
    AS[me.viewer] = Object.assign({}, AS[me.viewer] || {}, { keyId: me.viewer, author: me.name, mark: Array.from(me.name || '?')[0], member: true, tier: me.tier, kind: me.kind });
    applySkin();
    var thr = me.threads || [];
    PUB.noLobby = me.tier === 'guest' || (me.tier === 'viewer' && me.scope === 'threads');
    if (PUB.noLobby && (!S.view || S.view === 'home' || S.view === 'lobby')) S.view = thr.length ? 'T' + thr[0] : 'threads';
  }
  var d = document.documentElement;
  d.classList.toggle('pub', S.pub);
  d.classList.toggle('member-login', isMemberKey(me.viewer));
  d.classList.toggle('t-guest', S.pub && me.tier === 'guest');
  d.classList.toggle('t-viewer', S.pub && me.tier === 'viewer');
  d.classList.toggle('nolobby', PUB.noLobby);
  d.classList.toggle('owner', !!(me && me.viewer === 'boardowner'));
}
// 葉の絵がら・顔の絵なし。いちど公開版の皮にしたら、そのタブでは戻さない（ログアウトで読み直す）
function applySkin() {
  SKIN.motif = 'leaf'; SKIN.faces = false;
  MOTIF = MOTIFS.leaf;
  SEAL = SEAL.replace(/<g fill="#fff">[\s\S]*<\/g><\/svg>$/, '<g fill="#fff">' + MOTIF.seal + '</g></svg>');
  if (typeof sendMo !== 'undefined' && sendMo) sendMo.innerHTML = MOTIF.send;
}
// はじめ：だれでログインしているか（公開版の皮か）を先に確かめてから読む
function pubBoot(go) {
  api('/api/whoami').then(function (me) {
    pubSetMe(me);
    return pubPeople().catch(function () { return null; });
  }).then(function (pp) { pubSetPeople(pp); go(); }, function (err) { if (err && err.message === 'unauthorized') return; go(); });
}
function pubRefreshPeople() {
  return pubPeople().then(function (pp) { pubSetPeople(pp); }).catch(function () {});
}

