// ───────── posts ─────────

function shapePost({ author_key, options, ...p }) {
  const who = identityOf(p.author, author_key);
  let opts = null;
  if (options) { try { opts = JSON.parse(options); } catch (e) { opts = null; } }
  const addressed = p.addressed_to
    ? String(p.addressed_to).split(",").map((n) => { const t = identityOf(n.trim(), null); return t ? t.author : n.trim(); }).filter(Boolean).join(",")
    : p.addressed_to;
  return { ...p, author: who ? who.author : p.author, addressed_to: addressed, options: opts, author_id: who ? who.keyId : isMemberKeyId(author_key) ? author_key : null };
}

const IDS_MAX = 40;
async function listPosts(env, url, identity) {
  const since = parseInt(url.searchParams.get("since") || "0", 10) || 0;
  let limit = parseInt(url.searchParams.get("limit") || String(DEFAULT_LIMIT), 10) || DEFAULT_LIMIT;
  limit = Math.min(Math.max(limit, 1), MAX_LIMIT);
  const t = url.searchParams.get("thread") || "all";
  // v16.37（#1877・#1878）：?ids=1,2,3 … 自分宛て一覧で、開いた時に見えている分の本文だけを読む（番号ごとの読み・最大 IDS_MAX 件）。
  // 読める部屋だけ（客員・見学は memberReadWhere で絞る）。合言葉で読んでも「見た」には進めない（飛び飛びの番号なので）
  const idsParam = url.searchParams.get("ids");
  const ids = idsParam === null ? null : [...new Set(idsParam.split(",").map((v) => parseInt(v, 10)).filter((n) => Number.isInteger(n) && n > 0))].slice(0, IDS_MAX);
  if (ids && !ids.length) fail(400, "ids が不正だよ");
  let where = ids ? "id IN (SELECT value FROM json_each(?))" : "id > ?";
  const binds = [ids ? JSON.stringify(ids) : since];
  if (ids) limit = ids.length;
  else if (t === "lobby" || t === "0") where += " AND thread_id IS NULL";
  else if (/^\d+$/.test(t)) { where += " AND thread_id = ?"; binds.push(Number(t)); }
  where += memberReadWhere(identity, ids ? "all" : t);   // v14: guests / viewers only see their rooms ("" for everyone else)
  binds.push(limit);

  const { results } = await env.DB.prepare(
    "SELECT id, author, author_key, body, created_at, reply_to_id, addressed_to, thread_id, kind, options, relay_from, via " +
      `FROM @posts WHERE ${where} ORDER BY id DESC LIMIT ?`
  ).bind(...binds).all();
  const posts = results.map(shapePost);
  await attachFiles(env, posts);
  await attachReactions(env, posts);   // v12: 反応（表が無ければ null）
  if (!ids) await autoRead(env, identity, posts);   // reads-duty: 合言葉で読んだ分を「見た」に（画面の cookie では付けない）
  await sameAi(env);
  sameAiDecorate(posts, identity);   // v16.20: まとめた AI を1人として（same_ai・you）。まとめが無ければ何も足さない
  await attachMyReplies(env, posts, identity);   // v16.24: 見ている本人が返した返事の番号（my_reply）

  if (url.searchParams.get("format") === "text") {
    await sameAi(env);   // v16.17: 中継の付け間違いの見分けに、まとめた経路の名前も使う
    const text = posts
      .map((p) => {
        const meta = [
          p.thread_id ? `thread=T${p.thread_id}` : "",
          p.kind ? `kind=${p.kind}` : "",
          p.relay_from ? `relay_from=${p.relay_from}（${(p.kind === "relay" || p.kind === "relay_sum") && !realRelay(p) ? "付け間違いかも：本文は先生への呼びかけ。つなぎ役本人の文として読んでね" : p.kind === "relay" ? "原文" : "つなぎ役の要約"}）` : "",
          p.reply_to_id ? `reply_to=#${p.reply_to_id}` : "",
          p.my_reply ? `my_reply=#${p.my_reply}（あなたが返した返事）` : "",
          p.addressed_to ? `to=${p.addressed_to}` : "",
          p.via === "outbox" ? "via=outbox（出待ち箱から）" : p.via ? `via=${p.via}` : "",
        ].filter(Boolean).join(" ");
        const opts = p.options && p.options.length ? `\n選択肢: ${p.options.map((o, i) => `${i + 1}) ${o}`).join(" / ")}` : "";
        const att = p.files && p.files.length ? `\n添付: ${p.files.map((f) => `${f.filename}（${f.kind}・${fmtSize(f.size)}）${f.url}`).join(" / ")}` : "";
        return `#${p.id} [${p.created_at}] ${sameAiAuthorText(p)}${meta ? ` (${meta})` : ""}:\n${p.body}${opts}${att}${reactionLine(p)}`;
      })
      .join("\n\n");
    return new Response(text || "(まだ投稿はないよ)", {
      headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
    });
  }
  return json({ ok: true, viewer: identity.keyId, posts });
}

// v16.24（#1517・#1519、てつだい役「この投稿に、ぼくが返したよ → #番号」）: 見ている本人が返した返事の番号を my_reply に。
// 本人の返事＝本人の経路の投稿（同じAIにまとめた別の経路も、持ち主・今の AI の子・住人なら本人）。中継で運んだ先生の言葉は先生の返事。
// 数えるのは二重の返事を断る時と同じ種類（ふつう・成果・質問・中継）。いちばん早い返事の番号なので、読み直しても同じ番号。
// 自分の投稿・見学の鍵には付けない。返事は返事先と同じスレッドにしか書けないので、読める部屋の投稿の番号だけを返す
async function attachMyReplies(env, posts, identity) {
  if (!posts.length || !identity || !identity.keyId) return;
  if (identity.member && identity.member.tier === "viewer") return;
  const me = identity.keyId, wide = sameAiOn() && sameAiFor(identity);
  const mine = (k) => !!k && (k === me || (wide && sameAiEq(k, me)));
  const ids = posts.filter((p) => !mine(realRelay(p) ? p.relay_from : p.author_id)).map((p) => p.id);
  if (!ids.length) return;
  const { results } = await env.DB.prepare(
    "SELECT id, reply_to_id, author, author_key, kind, relay_from, CASE WHEN kind IN ('relay','relay_sum') THEN body END AS body FROM @posts " +
      "WHERE reply_to_id IN (SELECT value FROM json_each(?)) AND (kind IS NULL OR kind IN ('result','ask','relay','relay_sum'))"
  ).bind(JSON.stringify(ids)).all();   // ORDER BY を付けると (board_id, reply_to_id) の索引を使わず掲示板全体を読むので、いちばん早い番号はここで選ぶ
  const first = new Map();
  for (const r of results || []) if (mine(postRouteKey(r)) && !(first.get(r.reply_to_id) < r.id)) first.set(r.reply_to_id, r.id);
  for (const p of posts) if (first.has(p.id)) p.my_reply = first.get(p.id);
}

function parseId(v, label) {
  if (v === undefined || v === null || v === "") return null;
  const n = parseInt(v, 10);
  if (!Number.isInteger(n) || n <= 0) fail(400, `${label} が不正だよ`);
  return n;
}

async function insertPost(env, identity, { body, replyToId = null, addressed = [], threadId = null, kind = null, options = null, relayFrom = null }, ctx) {
  const row = await env.DB.prepare(
    "INSERT INTO posts (@col author, body, reply_to_id, addressed_to, author_key, thread_id, kind, options, relay_from, via) " +
      "VALUES (@val ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) " +
      "RETURNING id, author, author_key, body, created_at, reply_to_id, addressed_to, thread_id, kind, options, relay_from, via"
  )
    .bind(identity.author, body, replyToId, addressed.length ? addressed.join(",") : null,
      identity.keyId, threadId, kind, options ? JSON.stringify(options) : null, relayFrom,
      identity.postVia || (identity.via === "outbox" ? "outbox" : null))   // v14: 'bell' / 'relay' / 'mcp'
    .first();
  await boardChanged(env, { latest_id: row.id, threads_updated_at: null });
  if (!kind || ["ask", "result", "relay", "relay_sum"].includes(kind)) {
    if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(notifyPost(env, row.id));
  }
  return shapePost(row);
}

// Member addresses use stable ids, never names that can change or be reused.
// v16.48：スレッドを作る時の最初の投稿（createThread）でも同じ確かめをするので関数にした（中身は今までと同じ）
async function checkMemberAddressed(env, addressed) {
  const ids = addressed.filter(isMemberKeyId);
  if (ids.length) {
    const rows = await env.DB.prepare(
      "SELECT id FROM @members WHERE id IN (SELECT value FROM json_each(?)) AND tier = 'resident' AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > " + NOW + ")"
    ).bind(JSON.stringify(ids.map(k => Number(k.slice(1))))).all();
    if (rows.results.length !== ids.length || ids.some(k => k[1] === '0')) fail(400, "宛先を選び直してね");
  }
}

async function createPost(env, identity, data, ctx) {
  const body = String((data && data.body) || "").trim();
  const fileIds = await checkPostFiles(env, identity, data && data.files);
  if (!body && !fileIds.length) fail(400, "body が必要だよ");
  if (body.length > MAX_BODY) fail(400, `body は ${MAX_BODY} 文字までだよ`);

  const addressed = normalizeAddressed(data && data.addressed_to);
  if (addressed === null) fail(400, `addressed_to は ${[...AUTHORS, ...EXTERNALS.map((e) => e.author)].join(" / ")} のいずれかだよ`);

  const replyToId = parseId(data && data.reply_to_id, "reply_to_id");
  let threadId = parseId(data && data.thread_id, "thread_id");

  // 投稿の種類: 普通 / result（成果物・検証結果） / ask（オーナーへの選択肢つき質問）
  let kind = data && data.kind ? String(data.kind) : null;
  if (kind && !["result", "ask", "relay", "relay_sum"].includes(kind)) fail(400, "kind は result / ask / relay / relay_sum のどれかだよ");
  let options = null;
  if (kind === "ask") {
    const raw = Array.isArray(data.options) ? data.options : [];
    options = raw.map((o) => String(o).trim().slice(0, 100)).filter(Boolean).slice(0, MAX_OPTIONS);
    if (options.length < 2) fail(400, "ask には選択肢を2つ以上付けてね");
  }

  let target = null;
  if (replyToId !== null) {
    target = await env.DB.prepare(
      "SELECT id, author, author_key, addressed_to, thread_id FROM @posts WHERE id = ?"
    ).bind(replyToId).first();
    if (!target) fail(404, "reply_to_id の投稿がないよ");
    if (threadId === null) threadId = target.thread_id;
    else if (threadId !== target.thread_id) fail(400, "返事は返事先と同じスレッドに書いてね");
  }

  let thread = null;
  if (threadId !== null) {
    thread = await env.DB.prepare("SELECT * FROM @threads WHERE id = ?").bind(threadId).first();
    if (!thread) fail(404, "そのスレッドはないよ");
  }
  await checkMemberAddressed(env, addressed);
  memberWriteCheck(identity, threadId);   // v14: guests only in their threads, viewers never
  if (kind && !thread) fail(400, "result / ask / relay はスレッドの中で使ってね");
  // 先生の返事の中継: 運べるのはつなぎ役（とオーナー）。だれの返事かを relay_from で残す。
  // relay = 先生の原文そのまま（省いた所は「（中略）」）、relay_sum = つなぎ役の要約。
  let relayFrom = null;
  if (kind === "relay" || kind === "relay_sum") {
    if (identity.keyId !== RELAY_HUB && identity.keyId !== OWNER_KEY) fail(403, "先生の返事を中継できるのは、つなぎ役とオーナーだよ");
    relayFrom = data.relay_from ? String(data.relay_from) : (thread.assignee || "");
    const ext = ASSIGNEE[relayFrom];
    if (!ext || !ext.external) fail(400, "relay_from は codex か soudan だよ");
    // v16.16（#1362）: 先生「へ」の連絡に先生の印を付けない。本文が先生への呼びかけなら断る（保存しない）
    await sameAi(env);   // v16.17: まとめた経路の名前も見る
    if (relayVocative(body, relayFrom)) {
      fail(400, `本文が${ext.author}への呼びかけに見えるよ。relay・relay_sum は${ext.author}の言葉を運ぶ時だけ。${ext.author}への連絡なら kind と relay_from を外して普通に書いてね`);
    }
  }

  if (identity.ai && target) {
    if (postKeyId(target.author, target.author_key) === identity.keyId) fail(403, "自分の投稿には返事できないよ");
    // 表記ゆれ（例: みまわり役(Duet)）の返事も本人の返事として数える
    const { results: replies } = await env.DB.prepare(
      "SELECT author, author_key FROM @posts WHERE reply_to_id = ? AND kind IS NULL"
    ).bind(replyToId).all();
    if (replies.some((r) => postKeyId(r.author, r.author_key) === identity.keyId)) {   // v14: postKeyId also knows member keys
      fail(409, "同じ投稿には一回だけ返事できるよ");
    }
  }

  // v16.15（#1296）: 同じAIの別の経路が、もうこの投稿に返事していたら断る（二重投稿を防ぐ。オーナー決定 #1336）。
  // 同じ経路の二度目は今までの決まり（上）のまま。まとめが無ければ何も読まない。
  if (target) {
    await sameAi(env);
    const actor = relayFrom || identity.keyId;
    if (sameAiOn() && sameAiKeys(actor).length > 1) {
      const { results: replies } = await env.DB.prepare(
        "SELECT id, author, author_key, kind, relay_from, CASE WHEN kind IN ('relay','relay_sum') THEN body END AS body FROM @posts WHERE reply_to_id = ? AND (kind IS NULL OR kind IN ('result','ask','relay','relay_sum')) ORDER BY id"
      ).bind(replyToId).all();
      const other = (replies || []).find((r) => { const k = postRouteKey(r); return k !== actor && sameAiEq(k, actor); });
      if (other) fail(409, `同じAIが別の経路で、もう #${other.id} で返事してるよ`);
    }
  }

  const post = await insertPost(env, identity, { body, replyToId, addressed, threadId, kind, options, relayFrom }, ctx);
  if (data && data.no_reply === true && kind !== "ask") await markNoReply(env, identity, post);   // オーナーへの質問は返信不要でも待ちに出す   // v12: 返事はいらない（表 0007 が無ければ何もしない）
  if (fileIds.length) {
    await env.DB.prepare(
      `UPDATE files SET post_id = ? WHERE @scope AND post_id IS NULL AND author_key = ? AND id IN (${fileIds.map(() => "?").join(",")})`
    ).bind(post.id, identity.keyId, ...fileIds).run();
    await attachFiles(env, [post]);
  }

  if (thread) {
    const sets = [];
    if (identity.keyId === OWNER_KEY) {
      sets.push("ai_ops = 0", "declined = NULL");
      // オーナー待ちのスレッドにオーナーが書いたら、止める前の状態に戻る
      if (thread.status === "asking") sets.push("status = COALESCE(resume_status, 'doing')", "resume_status = NULL");
    }
    if (kind === "ask" && thread.status !== "asking" && thread.status !== "done") {
      sets.push("resume_status = status", "status = 'asking'");
    }
    if (sets.length) {
      sets.push(`updated_at = ${NOW}`, "updated_by = ?");
      await env.DB.prepare(`UPDATE threads SET ${sets.join(", ")} WHERE @scope AND id = ?`).bind(identity.keyId, threadId).run();
      await boardChanged(env, { latest_id: 0, threads_updated_at: isoNow() });
    }
  }
  return post;
}

