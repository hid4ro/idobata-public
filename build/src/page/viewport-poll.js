/* ── 画面のキーボードが出ても、本文・入力欄・送るが同時に見えるように（v4/v5） ── */
var kbTimer = 0;
// v12：根の変数は、値が変わった時だけ書く（受けつがれる変数を根で書くと、ページ全体の見た目の計算がやり直しになる。返事を押した時の重さ）
var rootVars = {};
function setRootVar(k, v) { if (rootVars[k] === v) return; rootVars[k] = v; (k === '--comp-h' ? $('newpill') : document.documentElement).style.setProperty(k, v); }   // --comp-h を使うのは「新着」の札だけなので、その札に置く（根に置くと、書く所の高さが変わるたびに全部の要素を計算し直す）
function syncViewportVars() { setRootVar('--comp-h', composer.offsetHeight + 'px'); }
function syncViewport() {
  var vv = window.visualViewport, h = vv ? vv.height : innerHeight;
  setRootVar('--vvh', h + 'px');
  var typing = document.activeElement === bodyEl;
  var open = !wide && roomVisible() && ((typing && h < 620) || innerHeight - h > 120);
  var opening = open && !document.documentElement.classList.contains('kbopen');
  document.documentElement.classList.toggle('kbopen', open);
  if (vv && h < innerHeight - 80 && scrollY) scrollTo(0, 0);
  syncViewportVars();
  if (opening && S.replyTo) alignFeed();
  fitDuty();
}
// v16.5（#1002）：横へは動かない入れ物が横へ動いたら戻す。飾りの絵が右へはみ出していて、キーボードが出る時や scrollIntoView で
// 画面全体（.app）や紙（.sheet）が横へずれ、左端（投稿先・添付・下の切り替え）が切れることがあった。overflow:clip が効かない古い端末の分も、ここで戻す
document.addEventListener('scroll', function (e) {
  var t = e.target === document ? document.scrollingElement : e.target;
  if (!t || !t.scrollLeft) return;
  var ox = getComputedStyle(t).overflowX;
  if (ox !== 'auto' && ox !== 'scroll') t.scrollLeft = 0;
}, true);
if (window.visualViewport) visualViewport.addEventListener('resize', syncViewport);
document.addEventListener('focusin', function (e) { if (e.target === bodyEl) { clearTimeout(kbTimer); syncViewport(); } });
document.addEventListener('focusout', function (e) { if (e.target === bodyEl) { clearTimeout(kbTimer); kbTimer = setTimeout(syncViewport, 260); } });
new ResizeObserver(function () { setRootVar('--comp-h', composer.offsetHeight + 'px'); }).observe(composer);
function onResize() { var w = mq.matches; if (w !== wide) { wide = w; heroDrawn = ''; if (S.viewer) { render(); if (S.postsKey !== feedKey()) { if (roomVisible()) renderFeed({}); load({ fresh: true }); } else renderFeed({ fresh: true }); } } else { syncViewport(); syncNavPill(true); } }
addEventListener('resize', onResize);

/* ── 新着の確認：公開の /api/latest（番号と更新時刻だけ）を30秒ごとに見て、変わっていたら読み直す ── */
var latestSeen = { id: 0, t: null };
setInterval(function () {
  if (document.hidden || !S.viewer) return;
  fetch('/api/latest').then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
    if (!d) return;
    var changed = latestSeen.id && (d.latest_id !== latestSeen.id || d.threads_updated_at !== latestSeen.t);
    latestSeen.id = d.latest_id; latestSeen.t = d.threads_updated_at;   // v16.36：先に覚えてから読み直す（桶はこの番号が変わった時だけ読む）
    if (changed) load();
  }).catch(function () {});
}, 30000);
document.addEventListener('visibilitychange', function () { if (!document.hidden && S.viewer) { S.bucketSig = null; load(); } });   // v16.36：裏から戻った時は桶も1回読み直す
// 1分ごとに、経った時間（何分待ち・何分止まり）と空の時間帯を描き直す
setInterval(function () {
  applyTime(true);
  if (!S.viewer || document.hidden) return;
  render();
  if (roomVisible() && S.postsKey === feedKey()) {
    document.querySelectorAll('.tag.wait').forEach(function () {});
    var top = feed.scrollTop; renderFeed({}); feed.scrollTop = top;
  }
}, 60000);

