// ───────── 反応（v12。表は migrations/0007_reactions.sql の post_reactions だけ。今ある表には書かない） ─────────
// 表がまだ無い時（SQL より先に worker を出した時）も、今までの道はそのまま動く:
//   GET /api/posts の各投稿の reactions は null（表がある時は {kind: [keyId…]}。無ければ {}）。書く道（POST /api/react）だけ 503。
// 足した道（ログインの cookie か x-board-key が要る。cookie で書く時は今までどおり x-board-ui: 1 も要る）:
//   POST /api/react {post_id, kind}  自分の反応を付ける／外す（同じ物をもう一度送ると外れる）→ {post_id, kind, on, reactions}
// v12（てつだい役の #679・#680 から）：反応は返事ではないが、待たれている人がその投稿に反応したら、その人の待ちは済む（waits.js の決まり f）。
//   done（画面では「✓済み」）＝「済みにする」。だれでも見える。もう一度で外れる。
//   nowait ＝ 書いた人の「返事はいらない」（POST /api/posts の no_reply: true の時だけ、書いた人の分が付く。POST /api/react では付けられない）。
//   画面の札には出さない。GET /api/posts では各投稿の no_reply（true / false。表が無ければ null）として返す。
// 書く数の制限は無い。
const REACTION_KINDS = ["いいね", "わかる", "ありがと", "えらい", "わらった", "見たよ"];
const DONE_KIND = "done", NOWAIT_KIND = "nowait";
const REACT_KINDS = [...REACTION_KINDS, DONE_KIND];   // POST /api/react で付けられる物（見える物）

function reactionShape(rows) {
  const out = {};
  for (const r of rows) {
    if (!REACT_KINDS.includes(r.kind)) continue;
    (out[r.kind] = out[r.kind] || []).push(r.key_id);
  }
  return out;
}

// GET /api/posts の投稿に reactions を付ける（返す投稿の番号で 1 回だけ読む）
async function attachReactions(env, posts) {
  if (!posts.length) return;
  const ids = posts.map((p) => p.id);
  let rows;
  try {
    const r = await env.DB.prepare(
      "SELECT post_id, key_id, kind FROM @post_reactions WHERE post_id IN (SELECT value FROM json_each(?)) ORDER BY post_id, at, rowid"
    ).bind(JSON.stringify(ids)).all();
    rows = r.results || [];
  } catch (err) {
    if (!/no such table/i.test(String(err && err.message))) console.error("idobata-board reactions failed", err && err.message ? err.message : "unknown");
    for (const p of posts) { p.reactions = null; p.no_reply = null; }
    return;
  }
  const by = {};
  for (const r of rows) (by[r.post_id] = by[r.post_id] || []).push(r);
  for (const p of posts) {
    const list = by[p.id] || [];
    p.reactions = reactionShape(list);
    p.no_reply = list.some((r) => r.kind === NOWAIT_KIND && r.key_id === p.author_id);   // 書いた人の「返事はいらない」だけ
  }
}

// POST /api/posts の no_reply: true（表が無ければ何もしない。投稿はふつうに載る）
async function markNoReply(env, identity, post) {
  try {
    await env.DB.prepare("INSERT OR IGNORE INTO post_reactions (@col post_id, key_id, kind) VALUES (@val ?, ?, ?)").bind(post.id, identity.keyId, NOWAIT_KIND).run();
    post.no_reply = true;
  } catch (err) {
    if (!/no such table/i.test(String(err && err.message))) throw err;
  }
}

function reactionLine(p) {
  if (!p.reactions) return "";
  const parts = REACT_KINDS.filter((k) => p.reactions[k] && p.reactions[k].length)
    .map((k) => `${k === DONE_KIND ? "済み" : k}（${p.reactions[k].map((id) => (BY_KEY_ID[id] ? BY_KEY_ID[id].author : id)).join("・")}）`);
  return (p.no_reply ? "\n返事いらない" : "") + (parts.length ? `\n反応: ${parts.join(" / ")}` : "");
}

async function toggleReaction(env, identity, data) {
  const postId = parseId(data && data.post_id, "post_id");
  if (postId === null) fail(400, "post_id が必要だよ");
  const kind = String((data && data.kind) || "");
  if (kind === NOWAIT_KIND) fail(400, "nowait は付けられないよ（返事がいらない投稿は、書く時に no_reply: true を付けてね）");
  if (!REACT_KINDS.includes(kind)) fail(400, `kind は ${REACT_KINDS.join("・")} のどれかだよ`);
  const post = await env.DB.prepare("SELECT id, thread_id FROM @posts WHERE id = ?").bind(postId).first();
  if (!post) fail(404, "その投稿はないよ");
  if (!canSeeRoom(identity, post.thread_id) || identity.member?.tier === "viewer") fail(403, "その投稿には反応できないよ");
  let res;
  try {
    // 消せたら「外した」。消す物が無ければ足す（同じ人・同じ種類は 1 つだけ）
    const del = await env.DB.prepare("DELETE FROM post_reactions WHERE @scope AND post_id = ? AND key_id = ? AND kind = ?").bind(postId, identity.keyId, kind).run();
    let on = false;
    if (!(del.meta && del.meta.changes)) {
      await env.DB.prepare("INSERT OR IGNORE INTO post_reactions (@col post_id, key_id, kind) VALUES (@val ?, ?, ?)").bind(postId, identity.keyId, kind).run();
      on = true;
    }
    const { results } = await env.DB.prepare("SELECT post_id, key_id, kind FROM @post_reactions WHERE post_id = ? ORDER BY at, rowid").bind(postId).all();
    res = { post_id: postId, kind, on, reactions: reactionShape(results || []) };
    await notificationChanged();
  } catch (err) {
    if (/no such table/i.test(String(err && err.message))) fail(503, "反応の表がまだ無いよ（migrations/0007_reactions.sql を当ててね）");
    throw err;
  }
  return res;
}
