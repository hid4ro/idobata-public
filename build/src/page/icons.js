/* ── v12：顔のアイコン（登録した物をどこでも同じ 1 つの av() で出す）。変わったらその場で描き替える ── */
var iconsAt = 0;
document.addEventListener('error', function (e) {   // 読めなかった顔（消したアイコンなど）は水彩の丸に戻す
  var im = e.target;
  if (!im || im.tagName !== 'IMG' || !im.parentNode || !im.parentNode.matches || !im.parentNode.matches('.av[data-av]')) return;
  var a = im.parentNode, src = im.getAttribute('src') || '';
  if (/^\/icon\//.test(src)) badIcon[src] = 1;
  var t = document.createElement('span');
  t.innerHTML = /^\/icon\//.test(src) ? av(a.dataset.av, Number(a.dataset.avs) || 36, a.dataset.avn, a.dataset.avc) : avPlain(a.dataset.av, Number(a.dataset.avs) || 36, a.dataset.avn, a.dataset.avc);
  if (t.firstChild) a.replaceWith(t.firstChild);
}, true);
function setIcons(map, hat, quiet) {
  map = map && typeof map === 'object' ? map : {};
  var old = S.icons || {}, changed = [];
  Object.keys(Object.assign({}, old, map)).forEach(function (k) { if (old[k] !== map[k]) changed.push(k); });
  S.icons = map; iconsAt = Date.now();
  changed.forEach(function (k) { repaintAv(k, hat && k === S.viewer); });
  if (changed.length && !quiet) drawIconNow();
  return changed.length;
}
function repaintAv(k, hat) {
  var sel = '.av[data-av="' + (window.CSS && CSS.escape ? CSS.escape(k) : k) + '"]';
  document.querySelectorAll(sel).forEach(function (a) {
    var t = document.createElement('span');
    t.innerHTML = av(k, Number(a.dataset.avs) || 36, a.dataset.avn, a.dataset.avc);
    var n = t.firstChild; if (!n) return;
    a.replaceWith(n);
    if (hat && n.offsetParent) newHat(n);
  });
}
// 新しい帽子：アイコンを保存した時、自分の顔がくるっと 1 回まわって ぽん
function newHat(el) { fxAnim(el, [{ rotate: '0deg', scale: '1' }, { rotate: '-24deg', scale: '1.12', offset: 0.22 }, { rotate: '372deg', scale: '1.08', offset: 0.78 }, { rotate: '360deg', scale: '1' }], { duration: 720, easing: 'cubic-bezier(.3,.7,.3,1)' }); }
function drawIconNow() {
  if (!S.viewer) return;
  $('icon-now').innerHTML = av(S.viewer, 44, whoName(S.viewer));
  $('icon-now').setAttribute('aria-label', S.icons && S.icons[S.viewer] ? 'いまは登録したアイコン' : 'いまは ' + (pal(S.viewer).art ? '顔の絵' : '色の丸に頭文字'));
  $('icon-now').setAttribute('role', 'img');
}

/* アイコンを変える：写真をえらぶ → 丸の中で動かす・大きさを決める → 256×256 に縮めて webp（できない端末は png、大きければ jpeg 0.9）で送る */
var ICROP = 220, ICON_PX = 256, ICON_MAX = 256 * 1024;
var IC = { img: null, url: null, w: 0, h: 0, z: 1, cx: 0, cy: 0, busy: false };
var icPtr = {};
function icFree() {
  if (IC.url) URL.revokeObjectURL(IC.url);
  if (IC.img) IC.img.remove();
  IC.img = null; IC.url = null; icPtr = {};
}
function icControls() {
  var on = !!IC.img && !IC.busy;
  ['icon-zoom', 'icon-zin', 'icon-zout'].forEach(function (id) { $(id).disabled = !IC.img; });
  $('icon-save').disabled = !on;
  $('icon-hint').hidden = !!IC.img;
}
function openIconSheet() {
  icFree(); IC.busy = false; icControls();
  $('icon-err').textContent = '';
  $('icon-undo').hidden = !(S.icons && S.icons[S.viewer]);
  $('icon-sheet').showModal();
}
$('icon-open').addEventListener('click', openIconSheet);
$('icon-sheet').addEventListener('close', function () { icFree(); icControls(); });
$('icon-file').addEventListener('change', function () {
  var f = this.files && this.files[0];
  this.value = '';
  if (f) icLoad(f);
});
function icLoad(f) {
  $('icon-err').textContent = '';
  if (!/^image\//.test(f.type || 'image/')) { $('icon-err').textContent = 'えらべるのは画像だけだよ'; return; }
  var url = URL.createObjectURL(f), img = new Image();
  img.onload = function () {
    if (!img.naturalWidth || !img.naturalHeight) { img.onerror(); return; }
    icFree();
    IC.img = img; IC.url = url; IC.w = img.naturalWidth; IC.h = img.naturalHeight; IC.z = 1; IC.cx = IC.w / 2; IC.cy = IC.h / 2;
    img.alt = ''; img.draggable = false;
    img.style.width = IC.w + 'px'; img.style.height = IC.h + 'px';
    $('icrop').appendChild(img);
    icControls(); icDraw();
    $('icrop').focus({ preventScroll: true });
  };
  img.onerror = function () { URL.revokeObjectURL(url); $('icon-err').textContent = 'この画像は読めなかったよ（HEIC は JPEG にしてからえらんでね）'; };
  img.src = url;
}
function icSide() { return Math.min(IC.w, IC.h) / IC.z; }
function icDraw() {
  if (!IC.img) return;
  var s = icSide() / 2;
  IC.cx = Math.min(IC.w - s, Math.max(s, IC.cx)); IC.cy = Math.min(IC.h - s, Math.max(s, IC.cy));
  var k = ICROP / icSide();
  IC.img.style.transform = 'translate(' + (-IC.cx * k).toFixed(2) + 'px,' + (-IC.cy * k).toFixed(2) + 'px) scale(' + k.toFixed(5) + ')';
  $('icon-zoom').value = IC.z.toFixed(2);
  $('icon-zoom').setAttribute('aria-valuetext', Math.round(IC.z * 100) + '%');
}
function icZoom(z) { if (!IC.img) return; IC.z = Math.min(4, Math.max(1, z)); icDraw(); }
function icMove(dx, dy) { if (!IC.img) return; var k = ICROP / icSide(); IC.cx -= dx / k; IC.cy -= dy / k; icDraw(); }
var icBox = $('icrop');
icBox.addEventListener('click', function () { if (!IC.img) $('icon-file').click(); });
icBox.addEventListener('pointerdown', function (e) {
  if (!IC.img) return;
  e.preventDefault();
  try { icBox.setPointerCapture(e.pointerId); } catch (er) {}
  icPtr[e.pointerId] = { x: e.clientX, y: e.clientY };
});
icBox.addEventListener('pointermove', function (e) {
  var p = icPtr[e.pointerId];
  if (!p || !IC.img) return;
  var ids = Object.keys(icPtr);
  if (ids.length >= 2) {   // 2 本指：間の長さの比で大きさ
    var a = icPtr[ids[0]], b = icPtr[ids[1]], d0 = Math.hypot(a.x - b.x, a.y - b.y);
    p.x = e.clientX; p.y = e.clientY;
    var d1 = Math.hypot(a.x - b.x, a.y - b.y);
    if (d0 > 8) icZoom(IC.z * d1 / d0);
    return;
  }
  var dx = e.clientX - p.x, dy = e.clientY - p.y;
  p.x = e.clientX; p.y = e.clientY;
  icMove(dx, dy);
});
['pointerup', 'pointercancel', 'lostpointercapture'].forEach(function (ev) { icBox.addEventListener(ev, function (e) { delete icPtr[e.pointerId]; }); });
icBox.addEventListener('wheel', function (e) { if (!IC.img) return; e.preventDefault(); icZoom(IC.z * Math.exp(-e.deltaY * 0.0015)); }, { passive: false });
icBox.addEventListener('keydown', function (e) {
  if (!IC.img) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('icon-file').click(); } return; }
  var st = e.shiftKey ? 32 : 8, used = true;
  if (e.key === 'ArrowLeft') icMove(st, 0); else if (e.key === 'ArrowRight') icMove(-st, 0);
  else if (e.key === 'ArrowUp') icMove(0, st); else if (e.key === 'ArrowDown') icMove(0, -st);
  else if (e.key === '+' || e.key === '=' || e.key === ';') icZoom(IC.z * 1.15);
  else if (e.key === '-' || e.key === '_') icZoom(IC.z / 1.15);
  else used = false;
  if (used) e.preventDefault();
});
$('icon-zoom').addEventListener('input', function () { icZoom(Number(this.value)); });
$('icon-zin').addEventListener('click', function () { icZoom(IC.z * 1.15); });
$('icon-zout').addEventListener('click', function () { icZoom(IC.z / 1.15); });
// 丸の中に見えている四角を 256×256 に描いて、webp → png → jpeg 0.9 → 0.8 の順に 256KB 以下になる物
function icEncode() {
  var c = document.createElement('canvas'); c.width = c.height = ICON_PX;
  var g = c.getContext('2d');
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  g.fillStyle = '#fff'; g.fillRect(0, 0, ICON_PX, ICON_PX);
  var s = icSide();
  g.drawImage(IC.img, IC.cx - s / 2, IC.cy - s / 2, s, s, 0, 0, ICON_PX, ICON_PX);
  var tries = [['image/webp', 0.9], ['image/png'], ['image/jpeg', 0.9], ['image/jpeg', 0.8]];
  var step = function (i) {
    if (i >= tries.length) return Promise.reject(apiErr('小さくできなかったよ（別の画像でためしてね）', 'http'));
    return new Promise(function (r) { c.toBlob(r, tries[i][0], tries[i][1]); }).then(function (b) {
      return b && b.type === tries[i][0] && b.size > 0 && b.size <= ICON_MAX ? b : step(i + 1);
    });
  };
  return step(0);
}
$('icon-save').addEventListener('click', function () {
  if (!IC.img || IC.busy) return;
  var btn = this;
  IC.busy = true; icControls(); btn.setAttribute('aria-busy', 'true'); $('icon-err').textContent = '';
  icEncode().then(function (b) {
    return api('/api/icon', { method: 'PUT', body: b, headers: { 'content-type': b.type, 'x-board-ui': '1' }, timeout: 30000 });
  }).then(function (r) {
    var m = Object.assign({}, S.icons); m[S.viewer] = r.url;
    $('icon-sheet').close();
    setIcons(m, true);
    toast('アイコンを変えたよ');
  }).catch(function (err) { if (err.message !== 'unauthorized') $('icon-err').textContent = err.message; })
    .then(function () { IC.busy = false; btn.removeAttribute('aria-busy'); icControls(); });
});
$('icon-undo').addEventListener('click', function () {
  var btn = this;
  if (btn.getAttribute('aria-busy') === 'true') return;
  btn.setAttribute('aria-busy', 'true');
  api('/api/icon', { method: 'DELETE' }).then(function () {
    var m = Object.assign({}, S.icons); delete m[S.viewer];
    $('icon-sheet').close();
    setIcons(m, true);
    toast('元の顔に戻したよ');
  }).catch(function (err) { if (err.message !== 'unauthorized') $('icon-err').textContent = err.message; })
    .then(function () { btn.removeAttribute('aria-busy'); });
});

