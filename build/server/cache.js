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

// v16.28（#1654/#1658、あるじ決定「1案」）: 最新番号とスレッド更新時刻は既存 FILES KV の
// sys:latest-marker に置く。投稿・スレッド変更の時にここを更新し、見回り（GET /api/latest）は
// 12秒のメモリ/Cache API → KV の順で読んで D1 に触らない。KV が無い・壊れている時だけ
// D1 から1回だけ種を作る。KV は同じキーへ1秒に1回しか書けないので、連投で間引いた分は
// dirty にして次の latest / 定時処理で流す。直接 SQL で書かれた分は10分ごとの突き合わせで拾う。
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
async function readLatestMarker(env) {
  if (!env.FILES) return null;
  try {
    const raw = await env.FILES.get(LATEST_KEY);
    return raw ? validLatest(JSON.parse(raw)) : null;
  } catch { return null; }
}
async function storeLatestMarker(env, value, skipKv = false) {
  const marker = validLatest(value);
  if (!marker) return null;
  memoStore.latestMarker = mergeLatest(memoStore.latestMarker, marker);
  await cacheFor("latest", { ok: true, ...memoStore.latestMarker }, 12);
  if (!env.FILES || skipKv) return memoStore.latestMarker;
  const now = Date.now();
  if (memoStore.latestKvAt && now - memoStore.latestKvAt < 1100) {
    memoStore.latestDirty = true;
    return memoStore.latestMarker;
  }
  try {
    await env.FILES.put(LATEST_KEY, JSON.stringify(memoStore.latestMarker));
    memoStore.latestKvAt = now;
    memoStore.latestDirty = false;
  } catch {
    memoStore.latestDirty = true;
  }
  return memoStore.latestMarker;
}
async function flushLatestMarker(env) {
  if (memoStore.latestDirty && memoStore.latestMarker) await storeLatestMarker(env, memoStore.latestMarker);
}
async function publishLatest(env, patch) {
  let base = mergeLatest(memoStore.latestMarker, await cached("latest"));
  base = mergeLatest(base, await readLatestMarker(env));
  if (!base) base = await boardTop(env);
  // スレッド時刻だけの変更は KV へ書かない（古い latest_id で上書きしないため）。
  // 投稿が続く場合はその投稿が、単独の場合は10分ごとの突き合わせが KV へ流す。
  return storeLatestMarker(env, mergeLatest(base, patch), !(patch && patch.latest_id > 0));
}
async function refreshLatestMarker(env) {
  const top = await boardTop(env);
  const value = mergeLatest(top, memoStore.latestMarker);
  const kv = await readLatestMarker(env);
  if (!kv || mergeLatest(kv, value).latest_id !== kv.latest_id ||
      mergeLatest(kv, value).threads_updated_at !== kv.threads_updated_at) {
    await storeLatestMarker(env, value);
  } else {
    memoStore.latestMarker = mergeLatest(memoStore.latestMarker, kv);
    await flushLatestMarker(env);
  }
}
async function boardChanged(env, patch) {
  memoStore.waitMemo = null;
  memoStore.boardVersion++;
  if (patch && env) {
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
  if (hit) {
    await flushLatestMarker(env);
    return json(hit);
  }
  const kv = await readLatestMarker(env);
  if (kv) {
    const value = mergeLatest(kv, memoStore.latestDirty ? memoStore.latestMarker : null);
    memoStore.latestMarker = mergeLatest(memoStore.latestMarker, value);
    await cacheFor("latest", { ok: true, ...value }, 12);
    await flushLatestMarker(env);
    return json({ ok: true, ...value });
  }
  // KV に印が無い時だけ D1 から種を作る（初回・KV 消失時のみ）
  const value = mergeLatest(await boardTop(env), memoStore.latestMarker);
  await storeLatestMarker(env, value);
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

