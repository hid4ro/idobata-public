/* ── v16.21（オーナー #1452「戻るボタンでログイン画面に戻るんじゃなくて前の画面に戻りたい」）
      画面の移り変わりを履歴に積み、端末の戻るで1つ前の画面へ。開いているシートや窓は、戻るで閉じる。
      履歴に置くのは画面の名前（home・lobby・all・threads・T<番号>）だけ。URL は変えない（合言葉・鍵・投稿の中身は入れない）。
      履歴の1つ分＝{ idb: 1, v: 画面, p: その前の画面, n: 何番目か, dlg: 開いているシートの id, dup: 閉じたシートの抜け殻（前と同じ画面） } ── */
var NAV = { pop: false, self: false, up: false, cur: null };
function navTop(v) { return v === 'home' || v === 'lobby' || v === 'all' || v === 'threads'; }
function navOurs(st) { return !!(st && st.idb === 1); }
function navPut(st, push) {
  try { if (push) history.pushState(st, ''); else history.replaceState(st, ''); NAV.cur = st; } catch (e) {}
}
// はじめて画面が出た時：今の履歴の1つ分を、この画面にする（前のページは、そのまま後ろに残る）
function navStart() {
  if (!S.viewer) return;
  var st = history.state;
  if (navOurs(st) && st.v === S.view && !st.dlg) { NAV.cur = st; return; }
  navPut({ idb: 1, v: S.view, p: null, n: navOurs(st) ? st.n : 0 }, false);
}
// goTo で画面が変わった時に呼ぶ。戻る・進むで来た時（NAV.pop）は積まない
function navAfter(before) {
  if (NAV.pop || !S.viewer || S.view === before) return;
  var st = history.state;
  if (!navOurs(st)) { navStart(); return; }
  if (st.v === S.view && !st.dlg && !st.dup) return;
  var plain = !st.dlg && !st.dup;
  // 1つ前の画面へ戻るのと同じ動き（部屋から一覧へ、一覧から縁側へ）は、履歴を増やさずに戻る
  if (plain && st.n > 0 && st.p === S.view) { NAV.self = true; history.back(); return; }
  // 抜け殻の上：抜け殻をこの画面に使い直す
  if (st.dup) { navPut({ idb: 1, v: S.view, p: st.v, n: st.n }, false); return; }
  // 部屋の「スレッド一覧」「縁側」（navBack）で上の画面へ行く時と、下のメニューで縁側以外の大きな画面どうし（雑談⇄スレッド一覧）を
  // 行き来する時は、積まずに置き換える（戻るで部屋や前のタブに戻らず、縁側へ）
  if (plain && (NAV.up || (navTop(S.view) && navTop(st.v) && st.v !== 'home' && S.view !== 'home'))) {
    navPut({ idb: 1, v: S.view, p: st.p, n: st.n }, false); return;
  }
  navPut({ idb: 1, v: S.view, p: st.v, n: st.n + 1 }, true);
}
// シートや窓を開いた時：戻るで閉じられるように、同じ画面のまま1つ積む（抜け殻の上なら使い直す）
function navDialogOpen(d) {
  if (NAV.pop || !S.viewer || !d.id) return;
  var st = history.state;
  if (!navOurs(st) || st.dlg === d.id) return;
  if (st.dup) navPut({ idb: 1, v: S.view, p: st.p, n: st.n, dlg: d.id }, false);
  else navPut({ idb: 1, v: S.view, p: st.v, n: st.n + 1, dlg: d.id }, true);
}
// シートを「閉じる」などで閉じた時：積んだ分を抜け殻に替える（戻ると前と同じ画面なので、そこから戻る時は1つ飛ばす）
function navDialogClose(d) {
  var st = history.state;
  if (!navOurs(st) || st.dlg !== d.id) return;
  navPut({ idb: 1, v: st.v, p: st.p, n: st.n, dup: true }, false);
}
(function () {
  var D = window.HTMLDialogElement && HTMLDialogElement.prototype;
  if (!D || !D.showModal) return;
  var show = D.showModal;
  D.showModal = function () {
    var r = show.apply(this, arguments);
    if (!this.__nav) { this.__nav = true; this.addEventListener('close', function () { navDialogClose(this); }); }
    navDialogOpen(this);
    return r;
  };
})();
window.addEventListener('popstate', function (e) {
  var st = e.state, was = NAV.cur;
  NAV.cur = navOurs(st) ? st : null;
  if (NAV.self) {   // navAfter が自分で戻した分。画面はもう出ている
    NAV.self = false;
    if (navOurs(st) && st.v === S.view) return;
  }
  if (!S.viewer || !navOurs(st)) return;
  NAV.pop = true;
  var again = false;
  try {
    // 開いているシートは、行き先の1つ分のシート以外を閉じる（戻るを押した数だけ閉じていく）
    var closed = false;
    Array.prototype.forEach.call(document.querySelectorAll('dialog[open]'), function (d) { if (d.id !== st.dlg) { d.close(); closed = true; } });
    if (closed) return;
    // 閉じてしまったシートの分に来た時は、抜け殻として扱う
    if (st.dlg && !($(st.dlg) && $(st.dlg).open)) { st = { idb: 1, v: st.v, p: st.p, n: st.n, dup: true }; navPut(st, false); }
    if (st.v && st.v !== S.view) { goTo(st.v, {}); return; }
    // 抜け殻から戻って、画面が何も変わらなかった時は、もう1つ戻る（同じ画面で2回押させない）
    again = !!(was && was.dup && st.n < was.n);
  } finally { NAV.pop = false; }
  if (again) history.back();
});
// 部屋の「スレッド一覧」「縁側」：1つ前がその画面なら、履歴を戻る（積まない）。違えば置き換えて進む
function navBack(target) {
  var st = history.state;
  if (navOurs(st) && st.n > 0 && st.p === target && !st.dlg && !st.dup) { history.back(); return; }
  NAV.up = true;
  try { goTo(target); } finally { NAV.up = false; }
}
