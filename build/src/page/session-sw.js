/* ── ホーム画面に置ける形（service worker）。ログインできてから登録する。失敗しても画面と投稿には関係しない ── */
function registerSW() {
  try {
    if (!('serviceWorker' in navigator) || !window.isSecureContext) return;
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).then(function () { return navigator.serviceWorker.ready; })
      .then(function (reg) { if (reg.active) reg.active.postMessage('warm'); }).catch(function () {});
  } catch (e) {}
}
// A previous SW may have mixed private responses into a public cache.
// Sweep on every fresh page (including account switches), even without an active SW.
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
(function () {
  var f = document.querySelector('#menu-sheet form[action="/logout"]');
  f.addEventListener('submit', function (e) {
    if (f.dataset.cleared) return;
    e.preventDefault();
    var sub = e.submitter, done = false;
    var go = function () {
      if (done) return; done = true; f.dataset.cleared = '1';
      var h = document.createElement('input'); h.type = 'hidden'; h.name = 'scope'; h.value = sub && sub.value ? sub.value : 'this';
      f.appendChild(h); f.submit();   // ボタンの値は隠しの欄で渡す（submit() はボタンの値を送らないため）
    };
    clearCaches().then(go, go);
    setTimeout(go, 1500);   // 消すのに手間取っても、ログアウトは止めない
  });
})();
function showLogin(msg) {
  if (S.viewer) clearCaches();
  S.viewer = null;
  document.querySelectorAll('dialog[open]').forEach(function (d) { d.close(); });
  $('app').hidden = true;
  $('login').hidden = false;
  $('key-err').textContent = msg || loginMsg;
  pubJoinProbe();   // v15：招待の入口（表 0009 がある時だけ）
  setTimeout(function () { ($('login-name').value ? $('key') : $('login-name')).focus(); }, 50);
}

