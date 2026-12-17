/* ── v12：もっと遊ぶ動き。どれも飾り（押した操作はもう済んでいる）。transform と opacity だけ・終わると消える・画面の粒は合わせて 30 まで・裏では出さない ── */
var fxl = $('fxl');
// 粒の残り（数えるのは 1 回の動きにつき 1 回だけ。数える度にレイアウトを読まないため）
function partLeft() { return motionOk() && !document.hidden ? Math.max(0, PART_MAX - partCount()) : 0; }
function spawn(cls, x, y, html, kf, o) {
  if (!motionOk() || document.hidden) return null;
  var i = document.createElement('i');
  i.className = cls; i.innerHTML = html || '';
  i.style.left = x.toFixed(1) + 'px'; i.style.top = y.toFixed(1) + 'px';
  fxl.appendChild(i);
  var a = fxAnim(i, kf, o);
  if (!a) { i.remove(); return null; }
  a.onfinish = a.oncancel = function () { i.remove(); };
  return a;
}
function center(el) { var r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, ok: r.width > 0 }; }
// 反応を付けた：スタンプが 1 つふわっと上がって、小さなスタンプが 8 つ散る（合わせて 9。12 まで）。初めての反応なら、時間の色の紙吹雪
var CONF = { morning: ['#f2a7b8', '#8cc6e6', '#f2cf63', '#a9d27f'], day: ['#7fb36a', '#f2c14e', '#5fbf9a', '#f08a5d'], evening: ['#e0632a', '#f2a25a', '#c4402f', '#f5c36b'], night: ['#f7e27a', '#c8e86b', '#9fb8f0', '#fff3b0'] };
function rxCheer(id, kind, at, first) {
  if (!motionOk()) return;
  var el = typeof at === 'function' ? at() : at;
  if (!el || !el.isConnected) el = $('m' + id) && $('m' + id).querySelector('.rxc[data-k="' + kind + '"]');
  wiggleAv(id);
  if (!el) return;
  if (el.querySelector && el.querySelector('.stp-i')) fxAnim(el.querySelector('.stp-i'), [{ scale: '1' }, { scale: '1.45', offset: 0.35 }, { scale: '.9', offset: 0.7 }, { scale: '1' }], { duration: 420, easing: 'ease-out' });
  var c = center(el.querySelector && el.querySelector('.stp-i') || el);
  if (!c.ok) return;
  var ic = rxIcon(kind), left = partLeft();
  if (!left) return;
  spawn('rxfly', c.x, c.y, ic, [{ translate: '0 0', scale: '.6', opacity: 0 }, { translate: '0 -26px', scale: '1.25', opacity: 1, offset: 0.35 }, { translate: '0 -50px', scale: '1', opacity: 0 }], { duration: 820, easing: 'cubic-bezier(.2,.7,.3,1)' });
  for (var i = 0; i < Math.min(8, left - 1); i++) {
    var ang = (i / 8) * Math.PI * 2 + (i % 2 ? 0.2 : -0.15), d = 30 + (i % 3) * 7;
    spawn('rxp', c.x, c.y, ic, [{ translate: '0 0', scale: '.3', opacity: 1 }, { translate: (Math.cos(ang) * d).toFixed(1) + 'px ' + (Math.sin(ang) * d).toFixed(1) + 'px', scale: '1', opacity: 1, offset: 0.6 }, { translate: (Math.cos(ang) * d * 1.2).toFixed(1) + 'px ' + (Math.sin(ang) * d * 1.2 + 6).toFixed(1) + 'px', scale: '.6', opacity: 0 }], { duration: 640, easing: 'cubic-bezier(.2,.8,.3,1)' });
  }
  if (first) confetti(c.x, c.y, left - 9);
}
function confetti(x, y, left) {
  var cols = CONF[document.documentElement.dataset.time] || CONF.day, R = rnd(Date.now() & 0xffff);
  for (var i = 0; i < Math.min(14, left); i++) {
    var dx = (R() - 0.5) * 150, up = 40 + R() * 50, fall = 70 + R() * 70, rot = (R() - 0.5) * 720;
    spawn('conf', x, y, '<b style="--cc:' + cols[i % cols.length] + '"></b>', [
      { translate: '0 0', rotate: '0deg', opacity: 1 },
      { translate: (dx * 0.55).toFixed(1) + 'px ' + (-up).toFixed(1) + 'px', rotate: (rot * 0.4).toFixed(0) + 'deg', opacity: 1, offset: 0.32 },
      { translate: dx.toFixed(1) + 'px ' + fall.toFixed(1) + 'px', rotate: rot.toFixed(0) + 'deg', opacity: 0 }
    ], { duration: 1100 + R() * 400, easing: 'cubic-bezier(.25,.6,.45,1)' });
  }
}
// ダブルタップ：押した所に大きなスタンプが どん
function thump(x, y) {
  if (partLeft()) spawn('thump', x, y, rxIcon('いいね'), [{ scale: '.2', opacity: 0, rotate: '-14deg' }, { scale: '1.3', opacity: 1, rotate: '6deg', offset: 0.3 }, { scale: '1', opacity: 1, rotate: '0deg', offset: 0.55 }, { scale: '1.08', opacity: 0, rotate: '0deg' }], { duration: 760, easing: 'cubic-bezier(.3,1.2,.5,1)' });
}
// 新しい投稿が来た時：上の絵の、その人の姿がぴょん（紙が落ちてくるのは CSS の .pdrop）
function figHopFor(list) {
  if (!motionOk() || !list.length) return;
  var done = {};
  list.forEach(function (p) {
    var a = S.pub || isMemberKey(p.author_id) ? (figOf(p.author_id) && p.author_id) : pal(p.author_id).art;
    if (!a || done[a]) return;
    done[a] = 1;
    document.querySelectorAll('#crest .fig[data-fig="' + a + '"], #hero-figs .fig[data-fig="' + a + '"]').forEach(function (f) {
      var fw = f.parentNode;
      if (fw.getClientRects().length) fxAnim(fw, [{ translate: '0 0' }, { translate: '0 -9%', offset: 0.35 }, { translate: '0 0', offset: 0.65 }, { translate: '0 -2.5%', offset: 0.82 }, { translate: '0 0' }], { duration: 420, delay: 200, easing: 'ease-out' });
    });
  });
}
// 書いている間：返信先の人の顔（無ければ上の絵の人）が「うんうん」とうなずく（1.4 秒に 1 回まで）
var nodAt = 0;
function typingNod() {
  var now = Date.now();
  if (now - nodAt < 1400 || !motionOk() || !bodyEl.value.trim()) return;
  nodAt = now;
  var t = document.querySelector('#rline:not([hidden]) .rto .av');
  var list = t ? [t] : Array.prototype.filter.call(document.querySelectorAll('#crest .fw'), function (f) { return f.getClientRects().length && getComputedStyle($('crest')).visibility !== 'hidden'; });
  list.forEach(function (el) { fxAnim(el, [{ rotate: '0deg', translate: '0 0' }, { rotate: '5deg', translate: '0 2px', offset: 0.3 }, { rotate: '0deg', translate: '0 0', offset: 0.55 }, { rotate: '4deg', translate: '0 1.5px', offset: 0.75 }, { rotate: '0deg', translate: '0 0' }], { duration: 620, easing: 'ease-in-out' }); });
}
// 引っぱって更新：桶から水が はねる（6 粒）
function splashDrops() {
  var r = pullEl.getBoundingClientRect();
  if (!r.width) return;
  var x = r.left + r.width / 2, y = r.bottom - 6, n = Math.min(6, partLeft());
  for (var i = 0; i < n; i++) {
    var dx = (i - 2.5) * 13, up = 22 + (i % 3) * 9;
    spawn('splash', x, y, '<b></b>', [{ translate: '0 0', scale: '.6', opacity: 0 }, { translate: (dx * 0.6).toFixed(1) + 'px ' + (-up) + 'px', scale: '1', opacity: 1, offset: 0.4 }, { translate: dx.toFixed(1) + 'px 18px', scale: '.8', opacity: 0 }], { duration: 700, delay: i * 25, easing: 'cubic-bezier(.3,.7,.4,1)' });
  }
}
// 夜は人がねむっている：押すと Zzz（跳ねずに、ゆっくり ゆれる）
function sleepFig(fw) {
  if (!fw || !motionOk()) return;
  fxAnim(fw, [{ rotate: '0deg' }, { rotate: '-3deg', offset: 0.4 }, { rotate: '1.5deg', offset: 0.75 }, { rotate: '0deg' }], { duration: 1400, easing: 'ease-in-out' });
  var r = fw.getBoundingClientRect();
  if (partLeft()) spawn('zzz', r.left + r.width * 0.62, r.top + r.height * 0.18, '<b>Zzz</b>', [{ translate: '0 0', scale: '.6', opacity: 0 }, { translate: '6px -10px', scale: '1', opacity: 1, offset: 0.25 }, { translate: '14px -26px', scale: '1', opacity: 0.9, offset: 0.75 }, { translate: '18px -34px', scale: '.9', opacity: 0 }], { duration: 1600, easing: 'ease-out' });
}
// 封蝋を長押し：絵がらの足あとが、カードの上を順に ぽん ぽん（絵がらは motif の差し込み口から。公開用は葉）
function pawRow(seal) {
  if (!motionOk()) return;
  var r = seal.getBoundingClientRect(), bub = seal.parentNode.getBoundingClientRect();
  var dir = r.left + r.width / 2 < bub.left + bub.width / 2 ? 1 : -1;
  var x0 = r.left + r.width / 2, y0 = r.top + r.height / 2, n = Math.min(5, partLeft());
  for (var i = 1; i <= n; i++) {
    var x = x0 + dir * i * 26, y = y0 + (i % 2 ? -6 : 6) + 6;
    if (x < bub.left + 6 || x > bub.right - 6) break;
    spawn('pawp', x, y, '<svg viewBox="0 0 24 21">' + MOTIF.send + '</svg>', [{ scale: '0', opacity: 0, rotate: (dir * 70) + 'deg' }, { scale: '1.25', opacity: 1, rotate: (dir * 80) + 'deg', offset: 0.12 }, { scale: '1', opacity: 1, rotate: (dir * 80) + 'deg', offset: 0.2 }, { scale: '1', opacity: 1, rotate: (dir * 80) + 'deg', offset: 0.8 }, { scale: '.9', opacity: 0, rotate: (dir * 80) + 'deg' }], { duration: 1700, delay: i * 130, easing: 'ease-out' });
  }
  sealPon(seal);
}
// 井戸を 5 回押すと、桶がくるっと 1 回転（井戸は押せる物ではないので、押した所が井戸の絵の上で、ほかのボタンでない時だけ数える）
var wellTaps = [];
$('home').addEventListener('click', function (e) {
  if (!e.target.closest || interactive(e.target) || e.target.closest('[data-go],[data-wait],.hero')) return;
  var r = $('well').getBoundingClientRect();
  if (!r.width || e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return;
  if (bucketCount() && bucketCount().n) { wellTaps = []; bkOpen(); return; }   // v16.37：桶に新着がある時は、押すと一覧がこぼれ出る（空の時は今までどおり 5 回でくるっと）。動きを止めていても一覧は開く
  if (!motionOk()) return;
  var now = Date.now();
  wellTaps = wellTaps.filter(function (t) { return now - t < 3000; });
  wellTaps.push(now);
  fxAnim($('well'), [{ scale: '1' }, { scale: '1.05 1', offset: 0.4 }, { scale: '1' }], { duration: 260, easing: 'ease-out' });   // v12：横にだけ ぽよん（屋根の高さは動かさない）
  if (wellTaps.length >= 5) { wellTaps = []; playOnce(bucketEl, 'loop'); }
});
// 待ち姿：対応待ちが無い時・書き込みが無い時に、しっぽ（公開用は葉）がときどき ぴくっ。CSS の動き（裏では止まる・止めると出ない）
function idleTail() { return '<span class="idle-tail" aria-hidden="true"><svg viewBox="0 0 34 22">' + (MOTIF.idle || '') + '</svg></span>'; }
$('ws-none').insertAdjacentHTML('afterbegin', idleTail());
// 裏に回ったら、飛んでいる粒と札を片づける
document.addEventListener('visibilitychange', function () {
  if (!document.hidden) return;
  fxl.querySelectorAll('i').forEach(function (i) { i.getAnimations ? i.getAnimations().forEach(function (a) { a.cancel(); }) : 0; i.remove(); });
  rxClose(false);
});

