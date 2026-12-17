/* ── v10：動き。transform と opacity だけ。一度きりの動きは終わったら印を外す ── */
function playOnce(el, cls) {
  if (!el || !motionOk()) return;
  el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls);
  // v12：その class で始まった動きの終わりだけを見る（前から動いていた揺れ（swing）が入れかわって止まった時の animationcancel で、すぐ消さない）
  var names = getComputedStyle(el).animationName.split(/,\s*/);
  var done = function (e) { if (e.target !== el || names.indexOf(e.animationName) < 0) return; el.classList.remove(cls); el.removeEventListener('animationend', done); el.removeEventListener('animationcancel', done); };
  el.addEventListener('animationend', done); el.addEventListener('animationcancel', done);
}
function enterStagger(list) {
  if (!motionOk()) return;
  Array.prototype.forEach.call(list, function (el, i) { el.style.setProperty('--i', i); playOnce(el, 'enter'); });
}
// 高さが変わって押し出された要素を、元の位置から滑らせる（FLIP）
function slideFrom(el, dy) {
  if (!motionOk()) return;
  el.classList.remove('slid');
  el.style.transform = 'translateY(' + dy.toFixed(1) + 'px)';
  void el.offsetWidth;
  el.classList.add('slid'); el.style.transform = '';
  var done = function (e) { if (e.target !== el) return; el.classList.remove('slid'); el.removeEventListener('transitionend', done); el.removeEventListener('transitioncancel', done); };
  el.addEventListener('transitionend', done); el.addEventListener('transitioncancel', done);
}
// 時間ごとの小さな生きもの・葉（ホームの縁側の絵と、上の帯の絵の中だけ。字やボタンには重ならない）。数は合わせて 30 まで
var FXSET = {
  morning: { hero: [['dew', 7], ['mote', 3]], crest: [['dew', 3]] },
  day: { hero: [['leaf', 6], ['cho', 1]], crest: [['leaf', 3]] },
  evening: { hero: [['tombo', 2], ['momiji', 5]], crest: [['tombo', 1], ['momiji', 2]] },
  night: { hero: [['hotaru', 10]], crest: [['hotaru', 4]] }
};
var TOMBO = '<i class="tw"></i><i class="tb"></i>';   // とんぼ（羽 4 枚と胴。絵の飾りなので CSS の形だけ）
function rnd(seed) { return function () { seed |= 0; seed = seed + 0x6D2B79F5 | 0; var t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function fxHtml(time, place) {
  var set = (FXSET[time] || {})[place] || [], R = rnd((time.length * 97 + place.length * 13) | 0), out = '';
  var hero = place === 'hero', U = hero ? function (n) { return 'calc(' + n.toFixed(1) + ' * var(--u))'; } : function (n) { return n.toFixed(1) + 'px'; };
  // 場所の枠（hero は 358×234 の絵の単位、crest は 200×132px）。字の札（hero-txt）より上だけを使う
  set.forEach(function (g) {
    for (var i = 0; i < g[1]; i++) {
      var k = g[0], x, y, st = '', inner = '<b></b>', dur, del;
      if (k === 'dew') { x = hero ? 10 + R() * 336 : 100 + R() * 88; y = hero ? 150 + R() * 58 : 66 + R() * 38; dur = 3.4 + R() * 2.4; }
      else if (k === 'mote') { x = 30 + R() * 160; y = 80 + R() * 90; dur = 14 + R() * 6; st = ';--dx:' + U(20 + R() * 30) + ';--dy:' + U(-(40 + R() * 30)); }
      else if (k === 'leaf' || k === 'momiji') {
        if (hero) { x = -6 + R() * 210; y = 4 + R() * 46; dur = 13 + R() * 8; st = ';--dx:' + U(130 + R() * 90) + ';--dy:' + U(120 + R() * 46); }
        else { x = 96 + R() * 30; y = 58 + R() * 10; dur = 9 + R() * 6; st = ';--dx:' + U(30 + R() * 30) + ';--dy:' + U(30 + R() * 20); }
        st += ';--rot:' + Math.round(300 + R() * 260) + 'deg';
      }
      else if (k === 'cho') { x = 220 + R() * 70; y = 120 + R() * 40; dur = 16 + R() * 4; }
      else if (k === 'tombo') {
        if (hero) { x = 40 + R() * 120; y = 34 + R() * 50; st = ';--ax:' + U(120 + R() * 90) + ';--ay:' + U(10 + R() * 26) + ';--bx:' + U(60 + R() * 60) + ';--by:' + U(-(6 + R() * 18)); }
        else { x = 104 + R() * 16; y = 70 + R() * 10; st = ';--ax:' + U(34 + R() * 20) + ';--ay:' + U(4 + R() * 10) + ';--bx:' + U(12 + R() * 14) + ';--by:' + U(-(2 + R() * 6)); }
        dur = 15 + R() * 5; inner = '<b>' + TOMBO + '</b>';
      }
      else { x = hero ? 10 + R() * 336 : 110 + R() * 70; y = hero ? 70 + R() * 130 : 70 + R() * 30; dur = 9 + R() * 8; st = ';--dx:' + U((R() - 0.5) * (hero ? 50 : 24)) + ';--dy:' + U(-(8 + R() * (hero ? 22 : 10))) + ';--gd:' + (2.6 + R() * 2.2).toFixed(2) + 's;--gl:' + (-R() * 4).toFixed(2) + 's;--s:' + (0.7 + R() * 0.45).toFixed(2); }
      del = -(R() * dur);
      out += '<i class="pt pt-' + k + '" style="left:' + U(x) + ';top:' + U(y) + ';--t:' + dur.toFixed(2) + 's;--del:' + del.toFixed(2) + 's' + st + '">' + inner + '</i>';
    }
  });
  return out;
}
var fxDrawn = '';
function drawFx() {
  var t = document.documentElement.dataset.time || 'day';
  if (fxDrawn === t) return;
  fxDrawn = t;
  $('hero-fx').innerHTML = fxHtml(t, 'hero');
  $('crest-fx').innerHTML = fxHtml(t, 'crest');
}
// タブが裏にある間は、動きを全部止める（CSS の .hid で animation-play-state を止める）
function syncHidden() { document.documentElement.classList.toggle('hid', document.hidden); if (document.hidden) stopTimeFade(); }
document.addEventListener('visibilitychange', syncHidden);
syncHidden();
// 井戸のつるべ：読み込み中は、桶が井戸へ下りて上がる（1 往復を終えてから止まる）
var bucketEl = $('wbucket');
function bucketDip(on) {
  if (on) { if (motionOk()) bucketEl.classList.add('dip'); }
  else if (!motionOk()) bucketEl.classList.remove('dip');
}
// v16.36（sub3800・#1844）：井戸の桶。前に開いた後の新着（自分の投稿は数えない）で桶が下がる（0／1〜4／5〜9／10 以上の4段）。
// 開いた部屋の分は、その端末の「見た」（seen）とサーバーの既読の大きい方で数えないので、開くと 1 秒で引き上がる。
// 自分宛てが1件でもあれば水がこぼれる。「動きを減らす」の時は桶を動かさず、数字だけ
var BUCKET_DEPTH = [0, 7, 14, 21];
function bucketCount() {
  var b = S.bucket, n = 0, me = false, oldest = null;
  if (!b || !b.items) return null;
  b.items.forEach(function (it) {
    var id = it[0], room = it[1];
    if (oldest === null || id < oldest.id) oldest = { id: id, open: false };
    var mark = Math.max((b.marks || {})[room] || 0, seen[room] || 0, seen.all || 0);
    if (id <= mark || bkAcked(id)) return;   // v16.37：自分宛て一覧で既読にした分も数えない
    n++; if (it[2]) me = true;
    if (oldest.id === id) oldest.open = true;
  });
  return { n: n, me: me, plus: !!(b.more && oldest && oldest.open) };
}
var bucketWas = null;
function renderBucket() {
  var c = bucketCount(), el = $('wcount'), board = bucketEl.closest('.board');
  var n = c ? c.n : 0, lv = !n ? 0 : n < 5 ? 1 : n < 10 ? 2 : 3;
  // v16.37（#1889）：空になった桶は、ぽんと跳ねてから引き上がる（下がっていた時だけ）
  if (bucketWas && !n) playOnce(bucketEl, 'emptied');
  bucketWas = n;
  board.dataset.bucket = String(lv);
  board.classList.toggle('spill', !!(c && n && c.me));
  bucketEl.style.setProperty('--wd', BUCKET_DEPTH[lv] + 'px');
  el.hidden = !n;
  if (!n) { el.innerHTML = ''; el.removeAttribute('title'); return; }
  var num = n + (c.plus ? '+' : '');
  el.innerHTML = '<span class="sr">前に開いた後の</span>新着<b>' + num + '</b><span class="sr">件</span>' + (c.me ? '<i class="wme">あなた宛て</i>' : '');
  el.title = '前に開いた後の新着 ' + num + ' 件' + (c.me ? '（あなた宛てあり）' : '') + '。押すと一覧';
  if (bkSheet.open && bkDrawnFor !== S.bucket) { bkDraw(); bkFetch(); }   // v16.37：一覧が開いている間に桶を読み直したら、一覧も描き直す
}
bucketEl.addEventListener('animationiteration', function (e) { if (e.target === bucketEl && !loading) bucketEl.classList.remove('dip'); });
// 引っぱって更新（スマホのホーム、いちばん上で下へ引く）：つるべの桶が下りてきて、離すと読み直す
var homeEl = $('home'), pullEl = $('pull'), pullY0 = null, pullD = 0, PULL_AT = 64;
var pullLim = 1e9;   // v12：引っぱった桶は、ホームの絵の枠の上で止める（絵の中へ下りていかない）
function setPull(d) {
  pullD = d;
  var v = Math.min(d, pullLim);
  pullEl.style.transform = d ? 'translate(-50%,' + v.toFixed(1) + 'px)' : '';
  pullEl.classList.toggle('ready', d >= PULL_AT);
  pullEl.classList.toggle('show', d > 0);
}
function pullLimit() {   // 桶の底（綱 20＋桶 22、押せる時は 1.1 倍と少し傾く分で 46px）が、絵の上の縁より 2px 上
  var h = $('hero'), r = h && h.getBoundingClientRect(), t = pullEl.getBoundingClientRect().top - (pullD ? Math.min(pullD, pullLim) : 0);
  pullLim = r && r.height ? Math.max(PULL_AT, r.top - t - 46 - 2) : 1e9;
}
homeEl.addEventListener('touchstart', function (e) { pullY0 = !wide && homeEl.scrollTop <= 0 && e.touches.length === 1 ? e.touches[0].clientY : null; if (pullY0 !== null) pullLimit(); }, { passive: true });
homeEl.addEventListener('touchmove', function (e) {
  if (pullY0 === null) return;
  var d = e.touches[0].clientY - pullY0;
  if (d <= 0 || homeEl.scrollTop > 0) { if (pullD) setPull(0); return; }
  setPull(Math.min(104, d * 0.5));
}, { passive: true });
function endPull() {
  if (pullY0 === null) return;
  pullY0 = null;
  if (pullD >= PULL_AT) {
    pullEl.classList.add('busy'); setPull(PULL_AT);
    splashDrops();
    load().then(function () { pullEl.classList.remove('busy'); setPull(0); });
  } else setPull(0);
}
homeEl.addEventListener('touchend', endPull);
homeEl.addEventListener('touchcancel', endPull);
// 画面に入る時の動き（スマホ：部屋は右から、縁側へ戻る時は左から。PC：右の部屋がふわっと）
function enterView(before) {
  if (!motionOk()) return;
  var r = roomKey();
  if (wide) { if (r && r !== before) playOnce($('room'), 'fade-in'); return; }
  if (!r) playOnce($('home'), 'slide-back');
  else playOnce($('room'), before && (r === 'threads' && tidOf(before)) ? 'slide-back' : 'slide-in');
}

