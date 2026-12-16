/* ── v10：見た（既読）。開いている部屋のいちばん下の投稿が画面に入ったら、少し待って POST /api/read。
      進めるだけ（同じ番号や小さい番号は送らない）・タブが見えている時だけ・表が無い時は送らない ── */
var readObs = null, readTarget = null, readVisible = false, readTimer = 0, readSent = {};
function roomParam(key) { return key === 'lobby' ? 'lobby' : tidOf(key) ? 'thread:' + tidOf(key) : null; }
function watchNewest() {
  if (!('IntersectionObserver' in window)) return;
  if (!readObs) readObs = new IntersectionObserver(function (es) {
    es.forEach(function (e) {
      if (e.target !== readTarget) return;
      var rb = e.rootBounds, h = e.intersectionRect.height;
      readVisible = e.isIntersecting && (e.intersectionRatio >= 0.35 || h >= 120 || (rb && h >= rb.height * 0.5));
      if (readVisible) queueRead(); else clearTimeout(readTimer);
    });
  }, { root: feed, threshold: [0, 0.35, 0.7, 1] });
  readObs.disconnect(); readTarget = null; readVisible = false; clearTimeout(readTimer);
  if (!S.rdReady || !roomVisible() || S.postsKey !== feedKey() || !roomParam(feedKey())) return;
  var last = feedin.lastElementChild;
  if (!last || !/^m\d+$/.test(last.id)) return;
  readTarget = last; readObs.observe(last);
}
function queueRead() { clearTimeout(readTimer); readTimer = setTimeout(sendRead, 900); }
function sendRead() {
  if (document.visibilityState !== 'visible' || !readVisible || !readTarget || !readTarget.isConnected || !S.rdReady) return;
  var room = roomParam(feedKey()), id = Number(readTarget.id.slice(1)), prev = readSent[room] || 0;
  if (!room || !id || id <= prev) return;
  readSent[room] = id;
  api('/api/read', { method: 'POST', body: JSON.stringify({ room: room, last_post_id: id }) })
    .then(function (r) { if (r && r.last_post_id > (readSent[room] || 0)) readSent[room] = r.last_post_id; })
    .catch(function () { if (readSent[room] === id) readSent[room] = prev; });
}

