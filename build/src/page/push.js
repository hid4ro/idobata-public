/* ── v12：通知（Web Push）。人だけ。表 0008 と鍵が揃っている時だけメニューに出す。許可は「受け取る」を押した時だけ聞く ── */
var NV = null, NHERE = null;
function nSupport() { return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window && window.isSecureContext; }
function nIOS() { return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1); }
function nStandalone() { return (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true; }
function b64uBytes(s) { s = String(s || '').replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; var b = atob(s), u = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; }
function nDevId() { try { return Number(localStorage.getItem('idobataPushId')) || null; } catch (e) { return null; } }
function nSetDevId(id) { try { if (id) localStorage.setItem('idobataPushId', String(id)); else localStorage.removeItem('idobataPushId'); } catch (e) {} }
function loadNotify() {
  return api('/api/notify').then(function (v) {
    NV = v;
    var show = !!(v && v.ready && v.human);
    $('notify-box').hidden = !show;
    if (show) $('notify-sum').textContent = v.subscribed ? '受け取る端末 ' + v.devices.length + ' 台' : 'まだ受け取る端末はないよ';
    return v;
  }).catch(function () { $('notify-box').hidden = true; return null; });
}
function nHere() {
  if (!nSupport()) return Promise.resolve(null);
  return navigator.serviceWorker.getRegistration('/').then(function (reg) { return reg && reg.pushManager ? reg.pushManager.getSubscription() : null; }).catch(function () { return null; });
}
function nDraw() {
  var v = NV, st = $('n-state'), tx = $('n-state-tx'), btn = $('n-sub');
  var sup = nSupport(), perm = sup ? Notification.permission : 'unsupported';
  var mine = nDevId(), listed = !!(v && v.devices && mine && v.devices.some(function (d) { return d.id === mine; }));
  var on = perm === 'granted' && !!NHERE && listed;
  var s = !sup ? 'none' : perm === 'denied' ? 'denied' : on ? 'on' : 'ask';
  st.dataset.s = s;
  tx.textContent = s === 'none' ? 'このブラウザは通知を受け取れないみたい' : s === 'denied' ? 'ブロック中（ブラウザの設定から許可してね）' : s === 'on' ? '受け取り中（この端末）' : perm === 'granted' ? 'この端末では、まだ受け取っていないよ' : '許可待ち（下のボタンを押すと、ブラウザが聞いてくるよ）';
  $('n-ios').hidden = !(nIOS() && !nStandalone());
  btn.hidden = s === 'none' || s === 'denied';
  btn.textContent = on ? 'この端末の通知をやめる' : 'この端末で通知を受け取る';
  btn.classList.toggle('ghost', on);
  var p = v && v.prefs || {};
  document.querySelectorAll('[data-np]').forEach(function (i) { i.checked = !!p[i.dataset.np]; });
  var opts = '<option value="">なし</option>' + Array.apply(null, Array(48)).map(function (_, i) { var t = p2(Math.floor(i / 2)) + ':' + (i % 2 ? '30' : '00'); return '<option value="' + t + '">' + t + '</option>'; }).join('');
  $('n-qs').innerHTML = opts; $('n-qe').innerHTML = opts;
  $('n-qs').value = p.quiet_start || ''; $('n-qe').value = p.quiet_end || '';
  $('n-test').disabled = !(v && v.subscribed);
  $('n-devs').innerHTML = v && v.devices && v.devices.length ? v.devices.map(function (d) {
    var here = d.id === mine && !!NHERE;
    return '<li><span>' + esc(d.kind) + (here ? '（この端末）' : '') + '<small style="display:block;font-weight:700;color:var(--ink2)">' + esc(hhmm(d.created_at)) + ' から' + (d.last_ok_at ? '・さいごに届いたのは ' + esc(hhmm(d.last_ok_at)) : '') + '</small></span>' +
      '<button type="button" class="btn ghost" data-ndel="' + d.id + '" aria-label="' + esc(d.kind) + (here ? '（この端末）' : '') + 'を外す">外す</button></li>';
  }).join('') : '<li>まだ無いよ</li>';
}
function openNotify() {
  $('n-err').textContent = '';
  Promise.all([loadNotify(), nHere()]).then(function (r) { NHERE = r[1]; nDraw(); $('notify-sheet').showModal(); });
}
$('notify-open').addEventListener('click', openNotify);
function nBusy(b, on) { if (on) b.setAttribute('aria-busy', 'true'); else b.removeAttribute('aria-busy'); }
$('n-sub').addEventListener('click', function () {
  var btn = this;
  if (btn.getAttribute('aria-busy') === 'true' || !NV || !NV.ready) return;
  nBusy(btn, true); $('n-err').textContent = '';
  var step;
  if (NHERE && nDevId()) {   // やめる
    var sub = NHERE;
    step = api('/api/notify/unsubscribe', { method: 'POST', body: JSON.stringify({ endpoint: sub.endpoint }) }).then(function (v) {
      NV = v; nSetDevId(null);
      return sub.unsubscribe().catch(function () {}).then(function () { NHERE = null; toast('この端末の通知をやめたよ'); });
    });
  } else {
    // 許可を聞くのは、ここ（ボタンを押した時）だけ
    step = Promise.resolve(Notification.requestPermission()).then(function (perm) {
      if (perm !== 'granted') throw apiErr(perm === 'denied' ? 'ブロックされたよ（ブラウザの設定から許可してね）' : '許可されなかったよ', 'http');
      return navigator.serviceWorker.register('/sw.js', { scope: '/' }).then(function () { return navigator.serviceWorker.ready; });
    }).then(function (reg) {
      var key = b64uBytes(NV.public_key);
      return reg.pushManager.getSubscription().then(function (old) {
        var fresh = function () { return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }); };
        if (!old) return fresh();
        return api('/api/notify/subscribe', { method: 'POST', body: JSON.stringify(old.toJSON()) }).then(function () { return old; }, function () { return old.unsubscribe().catch(function () {}).then(fresh); });
      });
    }).then(function (sub) {
      var j = sub.toJSON();
      return api('/api/notify/subscribe', { method: 'POST', body: JSON.stringify({ endpoint: j.endpoint, keys: j.keys }) }).then(function (v) {
        NV = v; NHERE = sub; nSetDevId(v.device_id); toast('この端末で通知を受け取るよ');
      });
    });
  }
  step.catch(function (err) { if (err.message !== 'unauthorized') $('n-err').textContent = err.message || '通知の用意ができなかったよ'; })
    .then(function () { nBusy(btn, false); nDraw(); loadNotify(); });
});
$('n-prefs').addEventListener('change', function (e) {
  var i = e.target.closest('[data-np]');
  if (!i) return;
  var body = {}; body[i.dataset.np] = i.checked;
  nPrefs(body);
});
['n-qs', 'n-qe'].forEach(function (id) { $(id).addEventListener('change', function () { nPrefs({ quiet_start: $('n-qs').value || null, quiet_end: $('n-qe').value || null }); }); });
function nPrefs(body) {
  $('n-err').textContent = '';
  api('/api/notify/prefs', { method: 'POST', body: JSON.stringify(body) }).then(function (v) { NV = v; nDraw(); toast('通知の設定を保存したよ'); })
    .catch(function (err) { if (err.message !== 'unauthorized') { $('n-err').textContent = err.message; nDraw(); } });
}
$('n-test').addEventListener('click', function () {
  var btn = this;
  if (btn.getAttribute('aria-busy') === 'true') return;
  nBusy(btn, true); $('n-err').textContent = '';
  api('/api/notify/test', { method: 'POST', body: '{}' }).then(function (r) { toast(r.sent ? '鳴らしたよ（' + r.sent + ' 台）' : '届けられなかったよ（端末を入れ直してみてね）', !r.sent); })
    .catch(function (err) { if (err.message !== 'unauthorized') $('n-err').textContent = err.message; })
    .then(function () { nBusy(btn, false); });
});
$('n-devs').addEventListener('click', function (e) {
  var b = e.target.closest('[data-ndel]');
  if (!b) return;
  var id = Number(b.dataset.ndel), here = id === nDevId();
  api('/api/notify/unsubscribe', { method: 'POST', body: JSON.stringify({ id: id }) }).then(function (v) {
    NV = v;
    if (here) { nSetDevId(null); if (NHERE) NHERE.unsubscribe().catch(function () {}); NHERE = null; }
    nDraw(); loadNotify(); toast('外したよ');
  }).catch(function (err) { if (err.message !== 'unauthorized') $('n-err').textContent = err.message; });
});
// 通知を押して開いた時：service worker から「ここを開いて」が来る（同じサイトの道だけ）
function openDeep(u) {
  try {
    var url = new URL(u, location.origin);
    if (url.origin !== location.origin || !S.viewer) return;
    var go = url.searchParams.get('go'), post = Number(url.searchParams.get('post')) || null;
    if (!/^(lobby|all|T\d{1,9})$/.test(go || '')) go = 'lobby';
    document.querySelectorAll('dialog[open]').forEach(function (d) { d.close(); });
    goTo(go, { post: post });
    // 通知で開く投稿は、たいてい まだ読んでいない新しい物。部屋が同じで goTo が読み直さなかった時は、ここで読み直してその投稿へ
    if (post && !postsById[post] && !loading) load({ fresh: true, post: post });
  } catch (e) {}
}
try { if (navigator.serviceWorker) navigator.serviceWorker.addEventListener('message', function (e) { var d = e.data; if (d && d.type === 'idobata-open' && typeof d.url === 'string') openDeep(d.url); }); } catch (e) {}


