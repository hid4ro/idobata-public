var HF = { set: null, busy: false, sel: '.send,.tl-h,.dsheet h2,.btn,.mark,.ibtn,.h-title,.h-cta,.ws-head h2,.board-head h2,.more,.nav button,.keycard h2,.back,.ct h1,.newpill,.tbar-btn,.bsum .bh,.rep,.stk-bw b,.brbody h3,.pbody h3' };
function hfRanges() {
  if (HF.set) return HF.set;
  var r = [], all = false;
  if (document.fonts && document.fonts.forEach) document.fonts.forEach(function (f) {
    if (String(f.family).replace(/["']/g, '') !== 'Hachi Maru Pop') return;
    String(f.unicodeRange || '').split(',').forEach(function (p) {
      var m = /U\+([0-9A-Fa-f]+)(?:-([0-9A-Fa-f]+))?/.exec(p);
      if (!m) return;
      var a = parseInt(m[1], 16), b = parseInt(m[2] || m[1], 16);
      if (a === 0 && b >= 0xffff) all = true;
      r.push([a, b]);
    });
  });
  if (r.length && !all) HF.set = r;
  return HF.set;
}
function hfCovered(t, r) {
  for (var i = 0; i < t.length; i++) {
    var c = t.codePointAt(i);
    if (c > 0xffff) i++;
    if (!/[\p{L}\p{N}]/u.test(String.fromCodePoint(c))) continue;
    var ok = false;
    for (var j = 0; j < r.length; j++) if (c >= r[j][0] && c <= r[j][1]) { ok = true; break; }
    if (!ok) return false;
  }
  return true;
}
function hfRun() {
  HF.busy = false;
  var r = hfRanges();
  if (!r) return;
  var els = document.querySelectorAll(HF.sel), need = [], i;
  for (i = 0; i < els.length; i++) els[i].classList.remove('nohand');
  for (i = 0; i < els.length; i++) {
    var w = document.createTreeWalker(els[i], NodeFilter.SHOW_TEXT), n, t = '';
    while ((n = w.nextNode())) if (n.nodeValue.trim() && n.parentElement && /Hachi/.test(getComputedStyle(n.parentElement).fontFamily)) t += n.nodeValue;
    if (t && !hfCovered(t, r)) need.push(els[i]);
  }
  for (i = 0; i < need.length; i++) need[i].classList.add('nohand');
}
function hfQueue() { if (HF.busy) return; HF.busy = true; requestAnimationFrame(hfRun); }
if (window.MutationObserver) new MutationObserver(hfQueue).observe(document.body, { childList: true, subtree: true, characterData: true });
if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { HF.set = null; hfQueue(); });
hfQueue();
