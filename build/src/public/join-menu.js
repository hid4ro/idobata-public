/* ── 招待コードをお持ちの方（ログイン前）── */
function pubJoinProbe() {
  if (PUB.joinReady !== null) { $('join-ln').hidden = !PUB.joinReady; return; }
  fetch('/api/join', { credentials: 'same-origin', headers: { 'x-board-ui': '1' } }).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
    PUB.joinReady = !!(d && d.ready); $('join-ln').hidden = !PUB.joinReady;
  }).catch(function () {});
}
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
      // 参加できたら、そのままいつものログイン（合言葉は POST の本文だけ。URL には入れない）
      $('join-user').value = x.d.member.name;
      $('login-name').value = x.d.member.name; $('key').value = pw;
      $('join-pass').value = ''; $('join-pass2').value = '';
      $('join-sheet').close();
      $('key-form').requestSubmit ? $('key-form').requestSubmit() : $('key-form').submit();
    }).catch(function () { btn.disabled = false; $('join-err').textContent = 'つながらなかった'; });
});
$('join-sheet').addEventListener('close', function () { $('join-pass').value = ''; $('join-pass2').value = ''; });

/* ── メニューの入口 ── */
$('home-bring').addEventListener('click', brOpen);
$('home-people').addEventListener('click', openPeople);
$('bring-open').addEventListener('click', function () { $('menu-sheet').close(); brOpen(); });
$('invite-open').addEventListener('click', function () { $('menu-sheet').close(); openInvite(); });
$('people-open').addEventListener('click', function () { $('menu-sheet').close(); openPeople(); });
$('hub-list').addEventListener('click', function (e) {   // v16.17 中継役
  var b = e.target.closest('[data-hubw]'); if (!b) return;
  $('menu-sheet').close(); openRelay(Number(b.dataset.hubw), b.dataset.hubn);
});

addEventListener('pagehide', function () {
  brClear(); BR = null; PEOPLE.shown = null; INV_CODE = null;
  $('people-body').replaceChildren();
  ['bring-sheet','people-sheet','invite-sheet'].forEach(function (id) { $(id).close(); });
});
