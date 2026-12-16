/* ── メニュー ── */
var TIMES = { auto: '自動', morning: '朝', day: '昼', evening: '夕方', night: '夜' };
// 見出しの小さな字は空の時間に合わせる（あさ・ひる・ゆうがた・よるの縁側）。タブの題名も同じ
var TSUB = { morning: 'あさの縁側', day: 'ひるの縁側', evening: 'ゆうがたの縁側', night: 'よるの縁側' };
// v13：上の帯の時間の札は、狭い所では短い字（あさ・ひる・ゆう・よる）だけ見せる（残りは読み上げ用に残す）
var TSUB_SHORT = { morning: 'あさ', day: 'ひる', evening: 'ゆう', night: 'よる' };
function timeSub() { return TSUB[document.documentElement.dataset.time] || TSUB.day; }
// v13：見本の切り替え（かくし）。URL に ?tod=morning|day|evening|night を付けた時だけ、その時間の着せかえで開く（保存しない・ふだんの開き方は変わらない）。
// メニューの「空の色」を押すと見本は終わって、押した物になる
var TOD_PREVIEW = (function () { var m = /[?&]tod=(morning|day|evening|night)(?:&|$)/.exec(location.search); return m ? m[1] : null; })();
function timePref() { if (TOD_PREVIEW) return TOD_PREVIEW; try { return localStorage.getItem('idobataTime') || 'auto'; } catch (e) { return 'auto'; } }
// v13：ブラウザの上の帯の色（theme-color）も時間に合わせる（昼は今までと同じ #fbf6ea）
var TOD_BAR = { morning: '#d0e8e1', day: '#fbf6ea', evening: '#f29a63', night: '#0f1438' };
function autoTime() { var h = new Date().getHours(); return h >= 5 && h < 10 ? 'morning' : h >= 10 && h < 16 ? 'day' : h >= 16 && h < 19 ? 'evening' : 'night'; }
var fadeTimer = 0;
function motionOk() { return fxOn() && !matchMedia('(prefers-reduced-motion: reduce)').matches; }
var todVT = null;
function applyTime(auto) {
  var p = timePref(), d = document.documentElement, want = p === 'auto' ? autoTime() : p;
  if (auto && d.dataset.time !== want && motionOk()) {
    // 自動で時間帯が変わった時だけ、空と光を 1.8 秒でとけ合わせる（メニューで選んだ時・動きを止めた時は一瞬で）
    // v13：画面ぜんぶの色が変わるので、ブラウザが持っていれば View Transition（前の画面の写しを opacity で薄くする。合成だけで重くない）。
    // 持っていない時は v9 からの色の値のとけ合い（tfade）。どちらも「動きを止める」・OS の「動きを減らす」・裏のタブでは使わない
    if (document.startViewTransition && !document.hidden) {
      if (todVT) todVT.skipTransition();
      d.classList.add('tvt');
      var vt = todVT = document.startViewTransition(function () { setTimeLook(want, p); });
      var done = function () { if (todVT === vt) { todVT = null; d.classList.remove('tvt'); } };
      vt.finished.then(done, done);
      return;
    }
    d.classList.add('tfade');
    clearTimeout(fadeTimer); fadeTimer = setTimeout(function () { d.classList.remove('tfade'); }, 2200);
  }
  setTimeLook(want, p);
}
function stopTimeFade() { if (todVT) todVT.skipTransition(); }
function setTimeLook(want, p) {
  var d = document.documentElement;
  d.dataset.time = want;
  var tc = document.querySelector('meta[name="theme-color"]'); if (tc && TOD_BAR[want]) tc.content = TOD_BAR[want];
  var sub = TSUB[want] || TSUB.day, sh = TSUB_SHORT[want] || TSUB_SHORT.day;
  document.querySelectorAll('.tsub').forEach(function (e) { e.innerHTML = sh + '<span class="tsx">' + sub.slice(sh.length) + '</span>'; });
  document.title = document.title.replace(/^idobata \S+の縁側/, 'idobata ' + (TSUB[want] || TSUB.day));
  if (S.viewer) drawFx();
  $('timepick').innerHTML = Object.keys(TIMES).map(function (k) { return '<button type="button" data-time-set="' + k + '" aria-pressed="' + (p === k) + '">' + TIMES[k] + '</button>'; }).join('');
}
function fxOn() { try { return (localStorage.getItem('idobataFx') || 'on') === 'on'; } catch (e) { return true; } }
function applyFx() {
  document.documentElement.dataset.fx = fxOn() ? 'on' : 'off';
  $('fxbtn').textContent = fxOn() ? '動きを止める' : '動きをつける';
  $('fxbtn').setAttribute('aria-pressed', String(!fxOn()));
  if (!motionOk()) { stopJsAnims(); stopTimeFade(); }
}
document.addEventListener('click', function (e) {
  var ts = e.target.closest('[data-time-set]');
  if (ts) { TOD_PREVIEW = null; try { localStorage.setItem('idobataTime', ts.dataset.timeSet); } catch (er) {} applyTime(); return; }
  if (e.target.closest('#fxbtn')) { try { localStorage.setItem('idobataFx', fxOn() ? 'off' : 'on'); } catch (er) {} applyFx(); }
});
applyTime(); applyFx();
matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', function () { if (!motionOk()) { stopJsAnims(); stopTimeFade(); } });
document.querySelectorAll('dialog').forEach(function (d) {
  d.addEventListener('click', function (e) { if (e.target === d || e.target.closest('[data-close]')) d.close(); });
});
$('me-btn').addEventListener('click', function () {
  $('menu-sheet').showModal();
  api('/api/me').then(function (me) {
    var until = me.expires_at ? new Date(me.expires_at).toLocaleDateString('ja-JP', { month: 'numeric', day: 'numeric' }) : '';
    $('session-info').textContent = whoName(me.viewer) + 'でログイン中' + (until ? '。この端末は ' + until + ' まで（使うたびに延びるよ）' : '');
    if (me.icons) setIcons(me.icons, false, true);
    drawIconNow();
  }).catch(function () { $('session-info').textContent = ''; });
  drawIconNow();
  if (!S.pub && !isMemberKey(S.viewer)) { loadNotify(); loadOutbox(); }
  renderDutyMenu();
  loadDutyInfo().then(renderDutyMenu);
});
var OB_STATE = { waiting: '出待ち', working: '処理中', rejected: '出せなかった', expired: '古くなって閉じた', cancelled: '取り下げ', done: '出たよ' };
var OB_ACTION = { post: '投稿', thread: 'スレッド作成', assign: '担当の操作', status: '状態の変更' };
function loadOutbox() {
  if (S.pub) return;
  var box = $('outbox-box');
  api('/api/outbox').then(function (o) {
    var shown = o.items.filter(function (d) { return d.state !== 'done' && d.state !== 'cancelled'; }).slice(0, 5);
    box.hidden = !o.items.length;
    $('outbox-sum').textContent = 'みまわり役の下書き置き場。出待ち ' + o.waiting + '件' + (shown.length ? '' : '。止まっている下書きはないよ');
    $('outbox-list').innerHTML = shown.map(function (d) {
      var what = (OB_ACTION[d.action] || d.action) + (d.op ? '（' + d.op + '）' : '') + (d.thread_id ? ' T' + d.thread_id : '') + (d.reply_to_id ? ' ↩#' + d.reply_to_id : '');
      var text = d.title || d.head || '';
      return '<li><span class="os">' + esc(OB_STATE[d.state] || d.state) + ' ・ ' + esc(what) + ' ・ ' + hhmm(d.created_at) + '</span>' +
        (text ? '<span>' + esc(text) + '</span>' : '') + (d.reason ? '<span class="why">' + esc(d.reason) + '</span>' : '') + '</li>';
    }).join('');
  }).catch(function () { box.hidden = true; });
}

