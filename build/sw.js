// idobata service worker（v12。v9 の決まりに push と notificationclick を足した）build __VERSION__
// 決まり：
//  ・Cache Storage に入れてよいのは、hash 入りの字（/font/）・favicon とアイコン・manifest だけ（下の PRECACHE。ログイン無しで読める物）。
//    入れるのは install と「warm」の時だけで、ふだんの読み込みの返事は一切しまわない。だから、ログインの要る物（画面の HTML・人物の絵・API・添付）は入らない。
//  ・GET 以外、/api/、公開の景色、/__*、よその origin は、respondWith しない（そのまま素通し）。
//  ・画面（/ への移動）はネットだけ。つながらない時だけ、中に持っている「つながらないよ」の紙を出す（名前も投稿も入っていない）。
//  ・v12：push（中身なし）を受けたら GET /api/notify/peek（cookie つき）で短い文をもらって、通知を 1 つだけ出す。
//    もらえない時（ログアウト・つながらない）も、決まった文「idobataに新しい知らせがあるよ」を必ず出す（iOS は出さないと止められる）。
//    peek の返事は Cache Storage に入れない。押すと、開いている画面へ行き先を渡す（無ければ開く）。行き先は同じ origin の / から始まる物だけ。
//  ・SW_OFF=1 の時は sw-kill.js に替わるので、push も受けない。
'use strict';
var CACHE = 'idobata-__VERSION__';
var PRECACHE = __PRECACHE__;
var OFFLINE = __OFFLINE__;
var PUBLIC_ART = __PUBLIC_ART__;
var ALLOWED = {};
PRECACHE.forEach(function (u) { ALLOWED[u] = true; });

function precache() {
  return caches.open(CACHE).then(function (c) {
    return Promise.all(PRECACHE.map(function (u) {
      return fetch(u, { credentials: 'omit', cache: 'no-cache' }).then(function (r) {
        if (r.ok && r.status === 200 && r.type === 'basic') return c.put(u, r);
      }).catch(function () {});
    }));
  });
}
function offlinePage() {
  return new Response(OFFLINE, { status: 503, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'" } });
}

self.addEventListener('install', function (e) {
  e.waitUntil(precache().catch(function () {}).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (ks) {
    return Promise.all(ks.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('message', function (e) {
  if (e.data === 'warm') e.waitUntil(precache());
});
self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  var p = url.pathname;
  // Ignore even a fresh immutable HTTP cache entry from an earlier release.
  if (/^\/(icon|figure|files)\//.test(p) || (p.startsWith('/art/') && PUBLIC_ART.indexOf(p) === -1)) {
    e.respondWith(fetch(req, { cache: 'no-store' }));
    return;
  }
  if (req.mode === 'navigate') {
    if (p !== '/') return;
    e.respondWith(fetch(req).catch(function () { return offlinePage(); }));   // HTML はしまわない
    return;
  }
  if (url.search || !ALLOWED[p]) return;                     // /api/ 公開の /art/ /__* などは素通し
  e.respondWith(caches.open(CACHE).then(function (c) { return c.match(p); }).then(function (hit) {
    return hit || fetch(req);                                 // 無い時はネットから（しまわない）
  }).catch(function () { return fetch(req); }));
});

// v12：通知
var GENERIC = { title: 'idobataに新しい知らせがあるよ', body: '', url: '/' };
function safeUrl(u) { return typeof u === 'string' && /^\/(?![\/\\])[^\s\\]*$/.test(u) ? u : '/'; }   // v13：「/\」（ブラウザは // と同じに読む）と \ を含む物も外へ出さない
function showNote(d) {
  return self.registration.showNotification(String(d.title || GENERIC.title).slice(0, 120), {
    body: String(d.body || '').slice(0, 240), tag: 'idobata', renotify: true, icon: '/icon-192.png', badge: '/favicon-32.png', data: { url: safeUrl(d.url) }
  });
}
function onPush() {
  return fetch('/api/notify/peek', { credentials: 'include', cache: 'no-store', headers: { 'x-board-ui': '1' } })
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (d) { return showNote(d && d.ok && d.ready ? d : GENERIC); }, function () { return showNote(GENERIC); });
}
self.addEventListener('push', function (e) { e.waitUntil(onPush()); });
function openFrom(url) {
  url = safeUrl(url);
  return self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
    for (var i = 0; i < list.length; i++) {
      var c = list[i];
      if (new URL(c.url).origin === self.location.origin) {
        c.postMessage({ type: 'idobata-open', url: url });
        return c.focus ? c.focus().catch(function () {}) : null;
      }
    }
    return self.clients.openWindow ? self.clients.openWindow(url) : null;
  });
}
self.addEventListener('notificationclick', function (e) {
  var n = e.notification, p = openFrom(n && n.data && n.data.url);
  try { n.close(); } catch (x) {}
  try { e.waitUntil(p); } catch (x) {}   // テストで作った事件の時は waitUntil が使えないので、黙って続ける
});
