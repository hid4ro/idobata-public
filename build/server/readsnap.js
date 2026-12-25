
// v16.52（2026-12-25、D1 無料枠の1日読み取り上限を超えた件。つなぎ役 #3239・#3241）：読み取りの写し（KV の sys:read-snap、掲示板1だけ）。
// 新しい isolate はメモが空なので、スレッドの数え直し（全スレの投稿、本番で約2,000行）と待ちの7日分（約2,500行）を毎回 D1 から読んでいた。
// workers.dev では Cache API が効かず isolate 同士で渡せないので、2つのメモを既存の FILES KV に1つの写しとして置き、新しい isolate は
// それを種にして写しより後ろの投稿だけを読む（ふつうは数十行）。写しは定時処理が1時間に1回だけ、変わった時に書く（KV の書き込みは1日24回まで）。
// 投稿は消えず、thread_id・kind・created_at も変わらない（posts への UPDATE は notified_at だけ）ので、写しが古くても正しい：
// 数えは「写しの番号より後ろを数え足す」、7日分は「境より古い物を外して後ろを読み足す」で、写し無しで読んだ時と同じ答えになる。
// 写しが無い・壊れている・掲示板2以降の時は、今までどおり D1 から読む。表は変えない。
const READ_SNAP_KEY = "sys:read-snap";
function validSnapCount(e) {
  const v = Array.isArray(e) && e[1];
  return Number.isSafeInteger(e?.[0]) && v && Number.isSafeInteger(v.top) && v.top > 0 && v.stats &&
    Number.isSafeInteger(v.stats.post_count) && v.stats.post_count >= 0 && (v.stats.last_post_at === null || typeof v.stats.last_post_at === "string");
}
function validSnapRecent(v) {
  return v && Number.isSafeInteger(v.top) && v.top >= 0 && Array.isArray(v.rows) && v.rows.length <= 5000 &&
    v.rows.every((p, i) => p && Number.isSafeInteger(p.id) && typeof p.created_at === "string" && (i === 0 || v.rows[i - 1].id < p.id) && p.id <= v.top);
}
async function readSnapKv(env) {
  if (boardId !== 1 || !env.FILES) return null;
  try {
    const raw = await env.FILES.get(READ_SNAP_KEY);
    const snap = raw && JSON.parse(raw);
    return snap && snap.v === 1 ? snap : null;
  } catch { return null; }
}
// isolate ごとに1回だけ読む（数えと7日分の両方の種。片方のメモが既にあれば、そちらは触らない）
async function seedReadSnap(env) {
  if (memoStore.readSnapSeeded) return memoStore.readSnapSeeded;
  memoStore.readSnapSeeded = (async () => {
    if (memoStore.mcpCounts.size && memoStore.waitRecent) return;
    const snap = await readSnapKv(env);
    if (!snap) return;
    if (!memoStore.mcpCounts.size && Array.isArray(snap.counts))
      for (const e of snap.counts) if (validSnapCount(e) && memoStore.mcpCounts.size < 1024) memoStore.mcpCounts.set(e[0], { top: e[1].top, stats: { last_post_at: e[1].stats.last_post_at, post_count: e[1].stats.post_count } });
    if (!memoStore.waitRecent && validSnapRecent(snap.recent)) memoStore.waitRecent = { top: snap.recent.top, rows: snap.recent.rows };
  })();
  return memoStore.readSnapSeeded;
}
// 定時処理から（掲示板1だけ、1時間に1回）。写しを種に今のメモまで進めて、写しと違う時だけ書く。
async function refreshReadSnap(env) {
  if (boardId !== 1 || !env.FILES) return false;
  const old = await readSnapKv(env);
  await seedReadSnap(env);
  const { results: rows } = await env.DB.prepare(
    "SELECT t.id, (SELECT MAX(p.id) FROM @posts p WHERE p.thread_id=t.id) AS last_post_id FROM @threads t"
  ).all();
  await fillThreadCounts(env, rows);
  const top = rows.reduce((m, t) => Math.max(m, t.last_post_id || 0), memoStore.latestMarker?.latest_id || 0);
  await waitRecent(env, top);
  const counts = rows.filter((t) => t.last_post_id && memoStore.mcpCounts.get(t.id)?.top === t.last_post_id).map((t) => [t.id, memoStore.mcpCounts.get(t.id)]);
  const recent = memoStore.waitRecent;
  const sig = (c, r) => JSON.stringify([c, r ? [r.top, r.rows.length, r.rows[0]?.id ?? 0] : null]);
  if (old && sig(old.counts, old.recent) === sig(counts, recent)) return false;
  try { await env.FILES.put(READ_SNAP_KEY, JSON.stringify({ v: 1, at: new Date().toISOString(), counts, recent: recent || null })); return true; }
  catch (err) { console.error("idobata-board read snapshot write failed", err?.message); return false; }
}
