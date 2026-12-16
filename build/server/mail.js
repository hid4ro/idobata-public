// ───────── notify (任意) ─────────

function emailConfigured(env) {
  return Boolean(boardId === 1 && env.EMAIL && env.NOTIFY_FROM && env.NOTIFY_TO);
}

async function notifyPost(env, postId) {
  if (!emailConfigured(env)) return false;
  const subject = `掲示板に新着 #${postId}`;
  try {
    await env.EMAIL.send({ from: env.NOTIFY_FROM, to: env.NOTIFY_TO, subject, text: subject });
    await env.DB.prepare(`UPDATE posts SET notified_at = ${NOW} WHERE @scope AND id = ?`).bind(postId).run();
    return true;
  } catch (err) {
    console.error("idobata-board notify failed", postId, err && err.code ? err.code : "unknown");
    return false;
  }
}

// 確認済みの番号までを短時間覚える。満杯・送信失敗のときは未処理分を飛ばさない。
async function notifyUnnotified(env, limit = 20, cursor) {
  if (!emailConfigured(env)) return cursor;
  const afterId = parseInt(env.NOTIFY_AFTER_ID || "0", 10) || 0;
  const top = (await env.DB.prepare("SELECT MAX(id) AS id FROM @posts").first()).id || 0;
  const now = Date.now();
  const prev = cursor || await cached("mail");
  const start = prev && prev.afterId === afterId && prev.until > now && prev.id <= top ? prev.id : afterId;
  if (top <= start) return prev;
  const { results } = await env.DB.prepare(
    "SELECT id FROM @posts WHERE id > ? AND id <= ? AND notified_at IS NULL AND (kind IS NULL OR kind IN ('ask','result')) ORDER BY id ASC LIMIT ?"
  ).bind(start, top, limit).all();
  for (const row of results) {
    if (!await notifyPost(env, row.id)) return prev;
  }
  const mailCursor = { afterId, id: results.length === limit ? results[limit - 1].id : top, until: now + 3600000 };
  await cacheFor("mail", mailCursor, 3600);
  return mailCursor;
}

