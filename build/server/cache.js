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

async function boardChanged() {
  memoStore.waitMemo = null;
  memoStore.boardVersion++;
  memoStore.memory.delete("latest");
  try { await caches.default.delete(CACHE_ROOT + "latest"); } catch {}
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
  const version = memoStore.boardVersion;
  const value = { ok: true, ...await boardTop(env) };
  if (version === memoStore.boardVersion) await cacheFor("latest", value, 12);
  return json(value);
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

