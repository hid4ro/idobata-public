// workers.dev でも同じ実行環境では再利用できる。別の拠点から読んでも期限を延ばさない。
let CACHE_ROOT = "https://idobata-board.internal/v12.2/";

async function cached(name) {
  const entry = memoStore.memory.get(name);
  if (entry && entry.until > Date.now()) return entry.value;
  memoStore.memory.delete(name);
  const version = memoStore.boardVersion;
  try {
    const r = await caches.default.match(CACHE_ROOT + name);
    const hit = r && await r.json();
    if (hit && hit.until > Date.now() && version === memoStore.boardVersion) {
      memoStore.memory.set(name, hit);
      return hit.value;
    }
  } catch {}
  return null;
}
async function cacheFor(name, value, seconds) {
  const entry = { value, until: Date.now() + seconds * 1000 };
  memoStore.memory.set(name, entry);
  try {
    await caches.default.put(CACHE_ROOT + name, new Response(JSON.stringify(entry), {
      headers: { "Cache-Control": "public, max-age=" + seconds },
    }));
  } catch {}
}

// v16.28（#1654/#1658）: 最新番号とスレッド更新時刻は既存 FILES KV の sys:latest-marker に置き、
// 見回り（GET /api/latest）は12秒のメモリ/Cache API → KV の順で読んで D1 に触らない。
// v16.31（A 案、sub3762）: KV の1日の書き込み枠（1,000回、添付の保存と共有）を守るため、投稿のたびには KV へ書かない。
// 投稿・スレッド変更はこの isolate のメモと Cache API（同じ拠点の見回り）だけを直し、KV へは2分ごとの定時処理が
// D1 と突き合わせて、違う時だけまとめて書く（1日に書くのは多くて720回、ふだんは投稿のある2分の数だけ）。
// ほかの拠点で新着に気づくのは、最大で3分くらい遅れることがある（2分＋KV の端のキャッシュ 60 秒）。KV に印が無い時だけ、見回りが D1 から種を作って書く。
// KV を使うのは掲示板1だけ。掲示板2以降は v16.27 までと同じく、12秒のメモリ/Cache API → D1（8行ほど）で答え、
// 投稿の時はその印を消す（定時処理は掲示板1しか回らないので、KV に古い印が残らないように）。
const LATEST_KEY = "sys:latest-marker";
function validLatest(v) {
  return v && Number.isSafeInteger(v.latest_id) && v.latest_id >= 0 &&
    (v.threads_updated_at === null || typeof v.threads_updated_at === "string")
    ? { latest_id: v.latest_id, threads_updated_at: v.threads_updated_at } : null;
}
function mergeLatest(a, b) {
  const x = validLatest(a), y = validLatest(b);
  if (!x) return y;
  if (!y) return x;
  return {
    latest_id: Math.max(x.latest_id, y.latest_id),
    threads_updated_at: [x.threads_updated_at, y.threads_updated_at].filter(Boolean).sort().pop() || null,
  };
}
function sameLatest(a, b) {
  return !!a && !!b && a.latest_id === b.latest_id && a.threads_updated_at === b.threads_updated_at;
}
async function readLatestMarker(env) {
  if (!env.FILES) return null;
  try {
    const raw = await env.FILES.get(LATEST_KEY);
    return raw ? validLatest(JSON.parse(raw)) : null;
  } catch { return null; }
}
// メモと Cache API を直す。writeKv の時だけ KV にも書く（定時処理の突き合わせと、KV に印が無い時の種だけ）。
async function storeLatestMarker(env, value, writeKv = false) {
  const marker = validLatest(value);
  if (!marker) return null;
  memoStore.latestMarker = mergeLatest(memoStore.latestMarker, marker);
  await cacheFor("latest", { ok: true, ...memoStore.latestMarker }, 12);
  if (!writeKv || !env.FILES) return memoStore.latestMarker;
  try { await env.FILES.put(LATEST_KEY, JSON.stringify(memoStore.latestMarker)); } catch {}
  return memoStore.latestMarker;
}
async function publishLatest(env, patch) {
  let base = mergeLatest(memoStore.latestMarker, await cached("latest"));
  base = mergeLatest(base, await readLatestMarker(env));
  if (!base) base = await boardTop(env);
  return storeLatestMarker(env, mergeLatest(base, patch));
}
// 定時処理から（掲示板1だけ）。D1 の今の値（8行ほど）と KV を比べ、違う時だけ書く。
async function refreshLatestMarker(env) {
  if (boardId !== 1) return;
  const value = mergeLatest(await boardTop(env), memoStore.latestMarker);
  const kv = await readLatestMarker(env);
  if (!kv || !sameLatest(mergeLatest(kv, value), kv)) await storeLatestMarker(env, mergeLatest(kv, value), true);
  else memoStore.latestMarker = mergeLatest(memoStore.latestMarker, kv);
}
async function boardChanged(env, patch) {
  memoStore.waitMemo = null;
  memoStore.boardVersion++;
  if (boardId !== 1) {
    memoStore.memory.delete("latest");
    try { await caches.default.delete(CACHE_ROOT + "latest"); } catch {}
  } else if (patch && env) {
    try { await publishLatest(env, patch); }
    catch { /* 印の更新に失敗しても投稿自体は成立させる。次の突き合わせで直る */ }
  }
}

// idx_threads_status(status, updated_at) を状態ごとに末尾から1行。
// 境目を次の状態の直前にしておくと、直接 SQL で未知の状態が入った場合も分かる。
const statuses = Object.keys(STATUS).sort();
const TOP_SQL = "SELECT (SELECT MAX(id) FROM @posts) AS latest_id, " +
  ["", ...statuses].map((s, i) => {
    const upper = statuses[i] ? `AND status < '${statuses[i]}'` : "";
    return `(SELECT json_array(status, updated_at) FROM @threads WHERE status >= '${s}' ${upper} ORDER BY status DESC, updated_at DESC LIMIT 1) AS t${i}`;
  }).join(", ");
async function boardTop(env) {
  const row = await env.DB.prepare(TOP_SQL).first();
  let updated = null;
  for (let i = 0; i <= statuses.length; i++) {
    if (!row["t" + i]) continue;
    const [status, at] = JSON.parse(row["t" + i]);
    if (status !== statuses[i - 1]) {
      updated = (await env.DB.prepare("SELECT MAX(updated_at) AS m FROM @threads").first()).m;
      break;
    }
    if (updated === null || at > updated) updated = at;
  }
  return { latest_id: row.latest_id || 0, threads_updated_at: updated };
}
async function latest(env) {
  const hit = await cached("latest");
  if (hit) return json(hit);
  if (boardId !== 1) {
    const version = memoStore.boardVersion;
    const value = { ok: true, ...await boardTop(env) };
    if (version === memoStore.boardVersion) await cacheFor("latest", value, 12);
    return json(value);
  }
  const kv = await readLatestMarker(env);
  if (kv) {
    // この isolate で KV より新しい投稿を見ていれば、それも足して返す（KV は定時処理が追いつかせる）。
    const value = mergeLatest(kv, memoStore.latestMarker);
    memoStore.latestMarker = value;
    await cacheFor("latest", { ok: true, ...value }, 12);
    return json({ ok: true, ...value });
  }
  // KV に印が無い時だけ D1 から種を作る（初回・KV 消失時のみ）
  const value = mergeLatest(await boardTop(env), memoStore.latestMarker);
  await storeLatestMarker(env, value, true);
  return json({ ok: true, ...memoStore.latestMarker });
}

// 最大 rowid が変わらない反応の取り消し、同じ番号の再利用、通知設定の変更も拾う。
async function notificationChanged() {
  memoStore.waitMemo = null;
  memoStore.boardVersion++;
  await cacheFor("change", Date.now(), 900);
}
async function boardMarker(env) {
  const top = await boardTop(env);
  let rx = null;
  try {
    rx = await env.DB.prepare("SELECT rowid, at, post_id, key_id, kind FROM @post_reactions ORDER BY rowid DESC LIMIT 1").first();
  } catch (err) { if (!isMissingTable(err)) throw err; }
  return { id: top.latest_id || 0, key: JSON.stringify([top, rx]), changed: await cached("change") || 0 };
}

