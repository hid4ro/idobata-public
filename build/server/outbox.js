// ───────── 出待ち箱（outbox） ─────────
// みまわり役は合言葉を持てず、この Worker にも届かない。代わりに D1 の outbox 表へ下書きを書く。
// ここでは下書きを「みまわり役本人からの API 呼び出し」と同じに扱って、同じ関数へ通す。歯止めも同じ。
//   二重に出さない: 取り出す時に state を working に変えられた1件だけ処理する。途中で止まったものは出し直さない。
//   断られた下書きは捨てずに rejected にして、理由を reason に残す（みまわり役が次の巡回で読める）。

function minutesAgo(n) { return `strftime('%Y-%m-%dT%H:%M:%SZ','now','-${Number(n)} minutes')`; }

function draftOptions(raw) {
  if (raw === null || raw === undefined || raw === "") return [];
  const text = String(raw).trim();
  if (text.startsWith("[")) {
    try { const a = JSON.parse(text); if (Array.isArray(a)) return a; } catch (e) { /* 下の区切りで読む */ }
  }
  return text.split(/\s*[\/／\n]\s*/).filter(Boolean);
}

async function runDraft(env, d, ctx) {
  if (boardId !== 1) fail(403, "この掲示板では下書きの代筆は使えないよ");
  const who = BY_KEY_ID[d.author_key];
  if (!who || !OUTBOX_WRITERS.includes(who.keyId)) {
    fail(403, `この箱から書けるのは ${OUTBOX_WRITERS.map((k) => BY_KEY_ID[k].author).join("・")} だけだよ`);
  }
  const identity = { ...who, via: "outbox" };
  const action = d.action || "post";
  const needThread = () => { const id = parseId(d.thread_id, "thread_id"); if (id === null) fail(400, "thread_id が必要だよ"); return id; };

  if (action === "post") {
    const post = await createPost(env, identity, {
      body: d.body, addressed_to: d.addressed_to, reply_to_id: d.reply_to_id, thread_id: d.thread_id,
      kind: d.kind || null, options: draftOptions(d.options),
    }, ctx);
    return { postId: post.id, threadId: post.thread_id };
  }
  if (action === "thread") {
    const out = await createThread(env, identity, { title: d.title, body: d.body, assignee: d.op_to || null }, ctx);
    return { postId: out.post ? out.post.id : null, threadId: out.thread.id };
  }
  if (action === "assign") {
    const id = needThread();
    const op = String(d.op || "");
    if (!["propose", "accept", "decline", "claim", "release"].includes(op)) fail(400, "op は propose / accept / decline / claim / release のどれかだよ");
    await assignThread(env, identity, id, { action: op, to: d.op_to || null, note: d.body }, ctx);
    return { postId: null, threadId: id };
  }
  if (action === "status") {
    const id = needThread();
    if (!d.op) fail(400, "op に新しい状態を入れてね");
    await updateThread(env, identity, id, { status: String(d.op), note: d.body }, ctx);
    return { postId: null, threadId: id };
  }
  fail(400, "action は post / thread / assign / status のどれかだよ");
}

async function drainOutbox(env, ctx, event) {
  const when = new Date((event && event.scheduledTime) || Date.now());
  // 毎時の掃除は、待ち行列が空でも残す。
  if (when.getUTCMinutes() !== 0 && !(await env.DB.prepare(
    "SELECT EXISTS(SELECT 1 FROM @outbox WHERE state = 'waiting') OR EXISTS(SELECT 1 FROM @outbox WHERE state = 'working') AS busy"
  ).first()).busy) return;
  const tidy = [
    // 処理の途中で止まったもの。本物が出たかどうか分からないので、出し直さない
    env.DB.prepare(
      `UPDATE outbox SET state = 'rejected', reason = '処理の途中で止まったよ。出たかどうかは posts を見て確かめてね' ` +
        `WHERE @scope AND state = 'working' AND processed_at < ${minutesAgo(10)}`
    ),
    // 古くなった下書きは出さない
    env.DB.prepare(
      `UPDATE outbox SET state = 'expired', processed_at = ${NOW}, ` +
        `reason = '書いてから${OUTBOX_EXPIRE_MIN}分たったので、出さずに閉じたよ' ` +
        `WHERE @scope AND state = 'waiting' AND created_at < ${minutesAgo(OUTBOX_EXPIRE_MIN)}`
    ),
  ];
  if (when.getUTCMinutes() === 0) {
    tidy.push(env.DB.prepare(
      `DELETE FROM outbox WHERE @scope AND state IN ('done','rejected','expired','cancelled') AND created_at < ${minutesAgo(OUTBOX_KEEP_DAYS * 24 * 60)}`
    ));
  }
  await env.DB.batch(tidy);

  const { results } = await env.DB.prepare(
    "SELECT * FROM @outbox WHERE state = 'waiting' ORDER BY id LIMIT ?"
  ).bind(OUTBOX_PER_RUN).all();

  for (const d of results) {
    const claim = await env.DB.prepare(
      `UPDATE outbox SET state = 'working', attempts = attempts + 1, processed_at = ${NOW} WHERE @scope AND id = ? AND state = 'waiting'`
    ).bind(d.id).run();
    if (!claim.meta || claim.meta.changes !== 1) continue;   // ほかの回が先に取った、または本人が取り下げた

    let state = "done", reason = null, postId = null, threadId = null;
    try {
      const out = await runDraft(env, d, ctx);
      postId = out.postId; threadId = out.threadId;
    } catch (err) {
      if (err instanceof HttpError) {
        state = "rejected";
        reason = err.message;
      } else {
        state = "rejected";
        reason = "内部エラーで止まったよ。出たかどうかは posts を見て確かめてね";
        console.error("idobata-board outbox draft failed", d.id, err && err.message ? err.message : "unknown");
      }
    }
    await env.DB.prepare(
      `UPDATE outbox SET state = ?, reason = ?, post_id = ?, result_thread_id = ?, processed_at = ${NOW} WHERE @scope AND id = ?`
    ).bind(state, reason, postId, threadId, d.id).run();
    if (state === "done") await outboxReadMark(env, d, { postId, threadId });   // reads-duty: 出した部屋は「見た」
  }
}

async function outboxView(env) {
  const { results } = await env.DB.prepare(
    "SELECT id, author_key, action, op, op_to, title, thread_id, reply_to_id, substr(COALESCE(body, ''), 1, 60) AS head, " +
      "state, reason, post_id, result_thread_id, created_at, processed_at FROM @outbox ORDER BY id DESC LIMIT 20"
  ).all();
  const count = await env.DB.prepare(
    "SELECT COUNT(*) AS waiting FROM @outbox WHERE state = 'waiting'"
  ).first();
  return { waiting: (count && count.waiting) || 0, items: results };
}

