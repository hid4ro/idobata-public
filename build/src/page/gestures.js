/* ── v11：さわると楽しい動き。どれも飾りだけ（本当の操作は押した瞬間に 1 回だけ動く。動きを待たない）。
      transform（scale・translate・rotate を含む）と opacity だけ。「動きを止める」と prefers-reduced-motion では呼ばない（fxAnim が null を返す）。
      rAF の繰り返しは使わない（Web Animations の一度きりの動きと、CSS の transition だけ） ── */
function fxAnim(el, kf, o) {
  if (!el || !el.animate || !motionOk()) return null;
  try { return el.animate(kf, o); } catch (e) { return null; }
}
// 止めた時：JS で始めた動き（Web Animations）を全部消す。CSS の動きは CSS の最後の決まりで消える
function stopJsAnims() {
  if (!document.getAnimations) return;
  document.getAnimations().forEach(function (a) { if (!(window.CSSAnimation && a instanceof CSSAnimation) && !(window.CSSTransition && a instanceof CSSTransition)) a.cancel(); });
  document.querySelectorAll('.hnote, .sring.tap').forEach(function (e) { e.remove(); });
}
// 押すと ぷにっと縮んで、離すと少し行き過ぎて戻る（どのボタンも同じ 1 つの決まり。指・マウス・Enter/Space で同じ）
var PRESS_SEL = 'button, a.btn, a.file, label.pill';
var pressEl = null, pressAt = 0, pressTimer = 0;
function pressScale(el) { var r = el.getBoundingClientRect(), w = Math.max(r.width, r.height, 1); return 1 - Math.min(0.06, 7 / w); }   // 小さいボタン .94・大きい札ほど控えめ（縮むのは 7px まで）
function pressDown(el) {
  if (pressEl) pressUp();
  if (!el || el.disabled || el.classList.contains('toast') || !motionOk()) return;
  pressEl = el; pressAt = performance.now(); el.__ps = pressScale(el);
  if (el.__pa) el.__pa.cancel();
  el.__pa = fxAnim(el, [{ scale: '1' }, { scale: String(el.__ps) }], { duration: 90, easing: 'cubic-bezier(.3,.7,.4,1)', fill: 'forwards' });
  clearTimeout(pressTimer); pressTimer = setTimeout(pressUp, 1200);
}
function pressUp() {
  var el = pressEl; if (!el) return;
  pressEl = null; clearTimeout(pressTimer);
  var wait = Math.max(0, 60 - (performance.now() - pressAt));   // すばやく押しても、縮んだのが見えるように（操作はもう済んでいる）
  setTimeout(function () {
    if (el.__pa) el.__pa.cancel();
    var s = el.__ps || 0.94, d = 1 - s;
    el.__pa = fxAnim(el, [{ scale: String(s) }, { scale: String(1 + d * 0.45), offset: 0.42 }, { scale: String(1 - d * 0.12), offset: 0.72 }, { scale: '1' }], { duration: 280, easing: 'ease-out' });
  }, wait);
}
document.addEventListener('pointerdown', function (e) { if (e.button > 0 || !e.target.closest) return; var el = e.target.closest(PRESS_SEL); if (el) pressDown(el); }, { capture: true, passive: true });
document.addEventListener('pointerup', pressUp, { capture: true, passive: true });
document.addEventListener('pointercancel', pressUp, { capture: true, passive: true });
document.addEventListener('keydown', function (e) {
  if (e.repeat || (e.key !== 'Enter' && e.key !== ' ') || !e.target.closest || e.isComposing) return;
  var el = e.target.closest(PRESS_SEL);
  if (!el || (e.key === 'Enter' && el.matches('label.pill'))) return;
  pressDown(el);
}, true);
document.addEventListener('keyup', function (e) { if (e.key === 'Enter' || e.key === ' ') pressUp(); }, true);
// iOS Safari は touchstart を聞いていないと :active が付かない（カードが少し浮く動きのため）
feed.addEventListener('touchstart', function () {}, { passive: true });

// 送る：書き始めた時（空 → 何か）に絵がらが 1 回ゆれる。送った時は ぎゅっと押されて、部品が順に ぽん
var sendMo = $('send-mo');
sendMo.innerHTML = MOTIF.send;
var wasEmpty = true;
function pawWiggle() {
  var empty = !bodyEl.value.trim();
  if (wasEmpty && !empty) fxAnim(sendMo, [{ rotate: '0deg' }, { rotate: '-16deg', offset: 0.25 }, { rotate: '12deg', offset: 0.55 }, { rotate: '-5deg', offset: 0.8 }, { rotate: '0deg' }], { duration: 380, easing: 'ease-in-out' });
  wasEmpty = empty;
}
function pawStamp() {
  if (!fxAnim(sendMo, [{ scale: '1', translate: '0 0' }, { scale: '1.25', translate: '0 -3px', offset: 0.3 }, { scale: '.8', translate: '0 1px', offset: 0.55 }, { scale: '1', translate: '0 0' }], { duration: 360, easing: 'ease-out' })) return;
  sendMo.querySelectorAll('.pd').forEach(function (pd, i) {
    fxAnim(pd, [{ scale: '1' }, { scale: '.35', offset: 0.3 }, { scale: '1.3', offset: 0.65 }, { scale: '1' }], { duration: 300, delay: 120 + i * 55, easing: 'ease-out' });
  });
  wasEmpty = true;
}
// 封蝋を押すと、ゆらっとして もう一度「ぽん」。小さな輪が 1 つ（本文の字にかからない大きさ）
function sealPon(btn) {
  var sv = btn.querySelector('.seal');
  fxAnim(sv, [{ scale: '1', rotate: '0deg' }, { scale: '.84', rotate: '-14deg', offset: 0.25 }, { scale: '1.14', rotate: '9deg', offset: 0.55 }, { scale: '.97', rotate: '-4deg', offset: 0.8 }, { scale: '1', rotate: '0deg' }], { duration: 380, easing: 'ease-out' });
  if (sv) fxAnim(sv.querySelectorAll('.pd')[0], [{ scale: '1' }, { scale: '1.25', offset: 0.5 }, { scale: '1' }], { duration: 300, delay: 120 });
  if (!motionOk() || partCount() >= PART_MAX) return;
  var bub = btn.parentNode, old = bub.querySelector('.sring.tap');
  if (old) old.remove();
  var ring = document.createElement('i');
  ring.className = 'sring tap'; ring.setAttribute('aria-hidden', 'true');
  bub.appendChild(ring);
  var gone = function () { ring.remove(); };
  ring.addEventListener('animationend', gone); ring.addEventListener('animationcancel', gone); setTimeout(gone, 900);
}
// 粒（飾りの生きもの・湯気・輪・♪）は画面に合わせて 30 まで（v10 と同じ上限）
var PART_MAX = 30;
// v12：見えている物だけ数える（裏の画面の飾りは数えない）。新しい粒（.fxl）も入れる。v13：空の飾りと縁側の小物（.amb-i）も 1 つずつ数える
function partCount() { var n = 0; document.querySelectorAll('.fx .pt, .steam > i, .sring, .hnote, .fxl > i, .amb-i').forEach(function (e) { if (e.getClientRects().length) n++; }); return n; }
// 返事：矢印がくるっと振り返る。あとで：時計の針が 1 周
function swingReply(b) { fxAnim(b.querySelector('svg'), [{ translate: '0 0', rotate: '0deg' }, { translate: '-4px 0', rotate: '-24deg', offset: 0.4 }, { translate: '1px 0', rotate: '6deg', offset: 0.75 }, { translate: '0 0', rotate: '0deg' }], { duration: 360, easing: 'ease-out' }); }
function spinHand(b) { fxAnim(b.querySelector('.hand'), [{ rotate: '0deg' }, { rotate: '360deg' }], { duration: 380, easing: 'cubic-bezier(.4,.1,.3,1)' }); }
// あとでを付けた・外した後：札とボタンが新しい形へ ふわっと変わる
var laterFx = null;
function morphLater() {
  if (!laterFx) return;
  var m = $('m' + laterFx); laterFx = null;
  if (!m) return;
  m.querySelectorAll('.tag.wait, [data-later]').forEach(function (e) {
    fxAnim(e, [{ scale: '.72 .9', opacity: 0.4 }, { scale: '1.06 1.04', opacity: 1, offset: 0.6 }, { scale: '1 1', opacity: 1 }], { duration: 360, easing: 'ease-out' });
  });
}
// 見た：目がまばたき（縦に 1 回つぶれる）。押すと、だれがいつ見たかをお知らせに出す
function seenStates(key) {
  var out = {};
  if (feedin.dataset.key !== key) return out;
  feedin.querySelectorAll('[data-sk]').forEach(function (b) { out[b.dataset.sk] = b.classList.contains('ok'); });
  return out;
}
function blink(b) { fxAnim(b.querySelector('svg'), [{ scale: '1 1' }, { scale: '1 .1', offset: 0.45 }, { scale: '1 1' }], { duration: 280, easing: 'ease-in-out' }); }
function blinkNewSeen(prev) {
  feedin.querySelectorAll('.seenb.ok[data-sk]').forEach(function (b) { if (prev[b.dataset.sk] === false) blink(b); });
}
function seenTap(b) {
  var k = b.dataset.sk.split(':'), w = ((S.waitsByPost || {})[k[0]] || []).filter(function (x) { return x.keyId === k[1]; })[0];
  if (!w) return;
  if (w.seen) { blink(b); toast(w.name + 'が ' + hhmm(w.seen) + ' までに見たよ（#' + k[0] + '）'); }
  else if (w.seen_relay) toast(w.name + 'は #' + k[0] + ' をまだ見ていないよ。中継が ' + hhmm(w.seen_relay) + ' までに見たよ');
  else toast(w.name + 'は #' + k[0] + ' をまだ見ていないよ');
}
// 当番の行：押すと顔がぴょんと跳ねて、くわしい当番の知らせ
function dutyTap(el) {
  var d = S.rdReady ? S.duty : null; if (!d) return;
  var face = el.querySelector('.av');
  if (!face || !face.offsetParent) face = Array.prototype.filter.call(el.querySelectorAll('b'), function (x) { return !x.closest('.av'); })[0];   // 顔を外している幅では、名前が跳ねる（v12：水彩の丸の頭文字の <b> ではなく、名前の <b>）
  fxAnim(face, [{ translate: '0 0' }, { translate: '0 -7px', offset: 0.35 }, { translate: '0 0', offset: 0.65 }, { translate: '0 -2px', offset: 0.82 }, { translate: '0 0' }], { duration: 380, easing: 'ease-out' });
  toast(dutyText(d));
}
$('ws-duty').addEventListener('click', function () { dutyTap(this); });
$('room-duty').addEventListener('click', function () { dutyTap(this); });
if (document.fonts && document.fonts.ready) document.fonts.ready.then(fitDuty);
// オーナーの当番の順番：上へ・下へで、行が入れかわる所を見せる（FLIP：前の位置から transform で滑る）
function rowTops() { var o = {}; $('duty-order').querySelectorAll('li').forEach(function (li) { o[li.dataset.k] = li.getBoundingClientRect().top; }); return o; }
function flipRows(before) {
  if (!motionOk()) return;
  $('duty-order').querySelectorAll('li').forEach(function (li) {
    var dy = (before[li.dataset.k] || 0) - li.getBoundingClientRect().top;
    if (Math.abs(dy) > 0.5) fxAnim(li, [{ translate: '0 ' + dy.toFixed(1) + 'px' }, { translate: '0 0' }], { duration: 280, easing: 'cubic-bezier(.3,1.35,.5,1)' });
  });
}
// 下のタブ：えらんだ印（小さな丸い札）がタブの間を滑り、えらばれたアイコンが跳ねる
var navCur = null;
function syncNavPill(noAnim) {
  var pill = $('npill'), cur = document.querySelector('#nav [aria-current="page"]');
  if (!cur || !cur.offsetParent) { pill.classList.remove('on'); navCur = null; return; }
  var x = cur.offsetLeft + cur.offsetWidth / 2 - pill.offsetWidth / 2;
  var jump = noAnim || !pill.classList.contains('on');
  if (jump) pill.style.transition = 'none';
  pill.style.transform = 'translateX(' + x.toFixed(1) + 'px)';
  if (jump) { void pill.offsetWidth; pill.style.transition = ''; }
  pill.classList.add('on');
  if (navCur && navCur !== cur && !noAnim) fxAnim(cur.querySelector('svg'), [{ translate: '0 0', scale: '1' }, { translate: '0 -6px', scale: '1.12', offset: 0.35 }, { translate: '0 0', scale: '.96', offset: 0.65 }, { translate: '0 -1.5px', scale: '1', offset: 0.82 }, { translate: '0 0', scale: '1' }], { duration: 380, easing: 'ease-out' });
  navCur = cur;
}
// 新着の印・件数：出た時は ぽん、数が変わった時は ふくらむ（はじめに描いた時は動かさない）
var lastVal = {};
var POP = [{ scale: '.3', opacity: 0 }, { scale: '1.2', opacity: 1, offset: 0.6 }, { scale: '1', opacity: 1 }];
var BUMP = [{ scale: '1' }, { scale: '1.2', offset: 0.4 }, { scale: '1' }];
function watchVal(key, el, val, kf) {
  var had = Object.prototype.hasOwnProperty.call(lastVal, key), prev = lastVal[key];
  lastVal[key] = val;
  if (had && prev !== val && el && el.offsetParent && val !== '' && val !== false) fxAnim(el, kf, { duration: 360, easing: 'ease-out' });
}
function bumpBadges() {
  if (!S.viewer) return;
  watchVal('ws', $('ws-count'), $('ws-count').textContent, BUMP);
  watchVal('bd', $('bd-count'), $('bd-count').textContent, BUMP);
  watchVal('st', $('bd-stuck'), $('bd-stuck').hidden ? false : $('bd-stuck').textContent, BUMP);
  watchVal('hn', $('hero-new'), !$('hero-new').hidden, POP);
  watchVal('nl', $('nd-lobby'), !$('nd-lobby').hidden, POP);
  watchVal('nt', $('nd-threads'), !$('nd-threads').hidden, POP);
  var bc = document.querySelector('#band .cn');
  watchVal('band', bc, bc ? bc.textContent : false, BUMP);
  document.querySelectorAll('#slips .slip').forEach(function (b) { var bd = b.querySelector('.badge'); watchVal('s' + b.dataset.go, bd, !!bd, POP); });
}
// ホームの絵：人を押すと、ぴょんと跳ねて、小さな ♪ かハートが上へ（絵の枠の中だけ。字の札より上。押せる物の邪魔をしない）
var noteN = 0;
function figHit(e) {
  var best = null;
  document.querySelectorAll('#hero-figs .fw').forEach(function (fw) {
    var r = fw.getBoundingClientRect();
    // 当たりは上半身（上から 55%）・左右は 18% 内側。足もと・座布団・景色を押せば、今までどおり雑談へ
    if (e.clientX > r.left + r.width * 0.18 && e.clientX < r.right - r.width * 0.18 && e.clientY > r.top && e.clientY < r.top + r.height * 0.55) best = fw;
  });
  return best;
}
function hopFig(fw) {
  if (!fw || !motionOk()) return;
  fxAnim(fw, [{ translate: '0 0' }, { translate: '0 -9%', offset: 0.35 }, { translate: '0 0', offset: 0.65 }, { translate: '0 -2.5%', offset: 0.82 }, { translate: '0 0' }], { duration: 380, easing: 'ease-out' });
  var pop = $('hero-pop');
  if (pop.childElementCount >= 3 || partCount() >= PART_MAX) return;
  var hr = pop.getBoundingClientRect(), r = fw.getBoundingClientRect();
  var n = document.createElement('i');
  n.className = 'hnote' + (noteN++ % 2 ? ' heart' : '');
  n.setAttribute('aria-hidden', 'true');
  n.innerHTML = '<b>' + (n.className.indexOf('heart') > 0 ? '' : '♪') + '</b>';
  n.style.left = (r.left + r.width * (0.58 + (noteN % 3) * 0.06) - hr.left).toFixed(1) + 'px';
  n.style.top = Math.max(18, r.top + r.height * 0.12 - hr.top).toFixed(1) + 'px';
  pop.appendChild(n);
  var a = fxAnim(n, [{ translate: '0 0', scale: '.5', opacity: 0 }, { translate: '3px -10px', scale: '1.1', opacity: 1, offset: 0.25 }, { translate: '-2px -22px', scale: '1', opacity: 0.9, offset: 0.7 }, { translate: '2px -30px', scale: '.9', opacity: 0 }], { duration: 900, easing: 'ease-out' });
  if (!a) { n.remove(); return; }
  a.onfinish = a.oncancel = function () { n.remove(); };
}
$('hero').addEventListener('click', function (e) {
  if (!motionOk()) return;
  var night = document.documentElement.dataset.time === 'night';
  if (e.detail === 0) { var f = document.querySelector('#hero-figs .fw'); if (night) sleepFig(f); else hopFig(f); return; }   // Enter/Space：今までどおり雑談へ。顔も 1 人跳ねる（夜は Zzz）
  var fw = figHit(e);
  if (!fw) return;
  e.preventDefault(); e.stopPropagation();
  if (night) sleepFig(fw); else hopFig(fw);   // v12：夜は ねむっている。押すと Zzz
});

