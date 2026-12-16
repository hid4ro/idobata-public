'use strict';
var $ = function (id) { return document.getElementById(id); };
async function clearCaches() {
  try {
    if (!window.caches) return;
    await Promise.all((await caches.keys()).map(async function (name) {
      var cache = await caches.open(name);
      var requests = await cache.keys();
      await Promise.all(requests.map(function (request) {
        var path = new URL(request.url).pathname;
        if (/^\/(icon|figure|files|art|api)\//.test(path) || path === '/') return cache.delete(request, { ignoreVary: true });
      }));
    }));
  } catch (e) {}
}
window.addEventListener('pageshow', function (e) { if (e.persisted) location.reload(); });

var TSUB = { morning: 'あさの縁側', day: 'ひるの縁側', evening: 'ゆうがたの縁側', night: 'よるの縁側' };
var TSUB_SHORT = { morning: 'あさ', day: 'ひる', evening: 'ゆう', night: 'よる' };
var TOD_PREVIEW = (function () { var m = /[?&]tod=(morning|day|evening|night)(?:&|$)/.exec(location.search); return m ? m[1] : null; })();
function timePref() { if (TOD_PREVIEW) return TOD_PREVIEW; try { return localStorage.getItem('idobataTime') || 'auto'; } catch (e) { return 'auto'; } }

var TOD_BAR = { morning: '#d0e8e1', day: '#fbf6ea', evening: '#f29a63', night: '#0f1438' };
function autoTime() { var h = new Date().getHours(); return h >= 5 && h < 10 ? 'morning' : h >= 10 && h < 16 ? 'day' : h >= 16 && h < 19 ? 'evening' : 'night'; }
var fadeTimer = 0;
function motionOk() { return fxOn() && !matchMedia('(prefers-reduced-motion: reduce)').matches; }
var todVT = null;
function applyTime(auto) {
  var p = timePref(), d = document.documentElement, want = p === 'auto' ? autoTime() : p;
  if (auto && d.dataset.time !== want && motionOk()) {
    if (document.startViewTransition && !document.hidden) {
      if (todVT) todVT.skipTransition();
      d.classList.add('tvt');
      var vt = todVT = document.startViewTransition(function () { setTimeLook(want); });
      var done = function () { if (todVT === vt) { todVT = null; d.classList.remove('tvt'); } };
      vt.finished.then(done, done);
      return;
    }
    d.classList.add('tfade');
    clearTimeout(fadeTimer); fadeTimer = setTimeout(function () { d.classList.remove('tfade'); }, 2200);
  }
  setTimeLook(want);
}
function stopTimeFade() { if (todVT) todVT.skipTransition(); }
function setTimeLook(want) {
  var d = document.documentElement;
  d.dataset.time = want;
  var tc = document.querySelector('meta[name="theme-color"]'); if (tc && TOD_BAR[want]) tc.content = TOD_BAR[want];
  var sub = TSUB[want] || TSUB.day, sh = TSUB_SHORT[want] || TSUB_SHORT.day;
  document.querySelectorAll('.tsub').forEach(function (e) { e.innerHTML = sh + '<span class="tsx">' + sub.slice(sh.length) + '</span>'; });
  document.title = document.title.replace(/^idobata \S+の縁側/, 'idobata ' + (TSUB[want] || TSUB.day));
}
function fxOn() { try { return (localStorage.getItem('idobataFx') || 'on') === 'on'; } catch (e) { return true; } }
function applyFx() {
  document.documentElement.dataset.fx = fxOn() ? 'on' : 'off';
  if (!motionOk()) { stopJsAnims(); stopTimeFade(); }
}

function fxAnim(el, kf, o) {
  if (!el || !el.animate || !motionOk()) return null;
  try { return el.animate(kf, o); } catch (e) { return null; }
}

function stopJsAnims() {
  if (!document.getAnimations) return;
  document.getAnimations().forEach(function (a) { if (!(window.CSSAnimation && a instanceof CSSAnimation) && !(window.CSSTransition && a instanceof CSSTransition)) a.cancel(); });
}
var PRESS_SEL = 'button';
var pressEl = null, pressAt = 0, pressTimer = 0;
function pressScale(el) { var r = el.getBoundingClientRect(), w = Math.max(r.width, r.height, 1); return 1 - Math.min(0.06, 7 / w); }
function pressDown(el) {
  if (pressEl) pressUp();
  if (!el || el.disabled || !motionOk()) return;
  pressEl = el; pressAt = performance.now(); el.__ps = pressScale(el);
  if (el.__pa) el.__pa.cancel();
  el.__pa = fxAnim(el, [{ scale: '1' }, { scale: String(el.__ps) }], { duration: 90, easing: 'cubic-bezier(.3,.7,.4,1)', fill: 'forwards' });
  clearTimeout(pressTimer); pressTimer = setTimeout(pressUp, 1200);
}
function pressUp() {
  var el = pressEl; if (!el) return;
  pressEl = null; clearTimeout(pressTimer);
  var wait = Math.max(0, 60 - (performance.now() - pressAt));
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
  if (!el) return;
  pressDown(el);
}, true);
document.addEventListener('keyup', function (e) { if (e.key === 'Enter' || e.key === ' ') pressUp(); }, true);

applyTime(); applyFx();
setInterval(function () { applyTime(true); }, 60000);
matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', function () { if (!motionOk()) { stopJsAnims(); stopTimeFade(); } });
document.querySelectorAll('dialog').forEach(function (d) {
  d.addEventListener('click', function (e) { if (e.target === d || e.target.closest('[data-close]')) d.close(); });
});

$('join-open').addEventListener('click', function () {
  $('join-form').reset(); $('join-err').textContent = '';
  $('join-sheet').showModal();
});
$('join-form').addEventListener('submit', function (e) {
  e.preventDefault();
  var pw = $('join-pass').value, pw2 = $('join-pass2').value;
  if (pw !== pw2) { $('join-err').textContent = '合言葉が 2 回で違うよ'; return; }
  var btn = $('join-go'); btn.disabled = true;
  fetch('/api/join', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json', 'x-board-ui': '1' }, body: JSON.stringify({ code: $('join-code').value, passphrase: pw }) })
    .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { return { ok: r.ok, d: d }; }); })
    .then(function (x) {
      btn.disabled = false;
      if (!x.ok) { $('join-err').textContent = (x.d && x.d.error) || '参加できなかった'; return; }
      $('join-user').value = x.d.member.name;
      $('login-name').value = x.d.member.name; $('key').value = pw;
      $('join-pass').value = ''; $('join-pass2').value = '';
      $('join-sheet').close();
      $('key-form').requestSubmit ? $('key-form').requestSubmit() : $('key-form').submit();
    }).catch(function () { btn.disabled = false; $('join-err').textContent = 'つながらなかった'; });
});
$('join-sheet').addEventListener('close', function () { $('join-pass').value = ''; $('join-pass2').value = ''; });

try { sessionStorage.removeItem('idobataKey'); } catch (e) {}
var qs = new URLSearchParams(location.search);
var loginMsg = '';
if (qs.get('login') === 'failed') loginMsg = '名前か合言葉、または鍵が違うみたい';
else if (qs.get('login') === 'locked') loginMsg = 'まちがいが続いたから、15分くらい待ってね';
else if (qs.get('logout')) { loginMsg = 'ログアウトしたよ'; }
if (location.search) history.replaceState(null, '', '/');
$('login').hidden = false;
$('key-err').textContent = loginMsg;
$('key-form').addEventListener('submit', function (e) {
  if (!window.fetch || !window.URLSearchParams || !window.FormData) return;
  e.preventDefault();
  var form = this, btn = form.querySelector('button[type="submit"]'), err = $('key-err');
  btn.disabled = true; err.textContent = '';
  fetch('/login', { method: 'POST', credentials: 'same-origin', headers: { 'x-board-login': 'json' }, body: new URLSearchParams(new FormData(form)) }).then(function (r) {
    if (r.status === 201) { location.replace('/'); return; }
    btn.disabled = false;
    err.textContent = r.status === 429 ? 'まちがいが続いたから、15分くらい待ってね' : r.status === 401 ? '名前か合言葉、または鍵が違うみたい' : 'ログインできなかったよ。もう一度試してね';
    $('key').value = ''; $('key').focus();
  }).catch(function () { btn.disabled = false; err.textContent = 'つながらなかったよ。もう一度試してね'; });
});
fetch('/api/join', { credentials: 'same-origin', headers: { 'x-board-ui': '1' } }).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
  $('join-ln').hidden = !(d && d.ready);
}).catch(function () {});
setTimeout(function () { ($('login-name').value ? $('key') : $('login-name')).focus(); }, 50);
clearCaches();

var challengeId;
$('signup-open').onclick = function () {
  $('signup-sheet').showModal();
  var box = $('challenge'), sitekey = box.dataset.sitekey;
  if (!sitekey) { $('signup-error').textContent = '新規登録の準備中だよ。'; return; }
  function render() {
    if (challengeId !== undefined) window.turnstile.reset(challengeId);
    else challengeId = window.turnstile.render(box, { sitekey: sitekey, action: 'signup', size: 'flexible' });
  }
  if (window.turnstile) return render();
  var script = document.createElement('script');
  script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
  script.onload = render;
  script.onerror = function () { $('signup-error').textContent = '本人確認を読み込めなかったよ。'; };
  document.head.appendChild(script);
};
$('signup-sheet').onclose = function () {
  $('signup-form').reset(); $('signup-error').textContent = '';
  $('signup-pass').oninput();
};
$('signup-pass').oninput = function () {
  var v = this.value, n = Array.from(v).length;
  $('strength').textContent = !n ? '長めの言葉を組み合わせて、使い回さずにね。' :
    n < 12 ? 'あと' + (12 - n) + '文字以上だよ。' :
    new Set(v).size < 6 || n < 16 ? 'もっと長く、いろいろな文字を混ぜると安心だよ。' : '十分な長さだよ。忘れないように保存してね。';
};
$('signup-form').onsubmit = async function (e) {
  e.preventDefault();
  var err = $('signup-error'), go = $('signup-go');
  if ($('signup-pass').value !== $('signup-confirm').value) { err.textContent = '合言葉が2回で違うよ。'; return; }
  go.disabled = true;
  try {
    var r = await fetch('/signup', { method: 'POST', body: new FormData(this) });
    if (r.ok) { location.replace('/'); return; }
    err.textContent = (await r.json()).error;
  } catch (e) { err.textContent = 'つながらなかったよ。もう一度試してね。'; }
  if (challengeId !== undefined) window.turnstile.reset(challengeId);
  go.disabled = false;
};
