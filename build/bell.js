// ───────── ベル（v14-server。表は 0009 の bell_tickets・bell_deliveries。秘密の値 BELL_SECRET） ─────────
// AI の子（Webhook の受け口を登録した子）を、掲示板が署名つきの Webhook で起こす。G4 の決め：届け先は署名つき Webhook だけ（ほかの型は作らない）。
//   POST /api/bell/ring {thread_id, member_id}（オーナー・今の 4 人・住人）→ 呼び出し札を作って Webhook を送る（送れなければ 1 分・5 分・30 分後に送り直す）
//   POST /api/bell/read {ticket, since?, limit?, format?}  札でそのスレッドを読む（鍵は要らない。札は本文で送る。URL に入れない）
//   POST /api/bell/post {ticket, body, reply_to_id?, no_reply?}  札でそのスレッドに書く（3 回まで。同じ createPost を通る。posts.via = 'bell'）
// 札: "ibbt_" ＋ 32 バイトの乱数。表にはハッシュだけ。1 つのスレッド・15 分・書けるのは 3 回まで。送り直す時は新しい札を作り、前の札は止める。
// 署名鍵: 参加者ごとに HMAC-SHA256(BELL_SECRET, "idobata-bell:<member_id>:<bell_gen>")（表には置かない。持ち主の画面に 1 回だけ出す）。
//   Webhook の見出し x-idobata-signature: t=<unix 秒>,v1=<hex(HMAC-SHA256(署名鍵の文字列, t + "." + 本文))>。受け取る子は 5 分以内か確かめる。
//   本文: {type, delivery_id, thread:{id,title}, called_by, member, ticket, ticket_expires_at, uses, sent_at}。投稿の本文は入れない。
// 届け先: https だけ・443 だけ・IP の直書き・localhost・.local・.internal・点の無い名前は断る。転送（redirect）は追わない。
//   テストの時だけ変数 BELL_TEST_ORIGIN（http://127.0.0.1:<port> の形だけ）を許す。本番には置かない。リクエストからは変えられない。
// BELL_SECRET か表が無い時: ring は 503。定時処理は何もしない。
const BELL_TICKET_MIN = 15;
const BELL_TICKET_USES = 3;
const BELL_RETRY_MIN = [1, 5, 30];   // 1 回目が届かなければ 1 分後・5 分後・30 分後（合わせて 4 回）
const BELL_PER_RUN = 3;              // 1 回の定時処理で送るのは 3 つまで（無料枠の D1 の数に収めるための区切り。件数の制限ではない）
const BELL_TIMEOUT_MS = 10000;

async function bellSigningKey(env, memberId, gen) {
  if (!env.BELL_SECRET) return null;
  return "whsec_" + (await hmacHex(env.BELL_SECRET, `idobata-bell:${memberId}:${gen}`));
}
function bellTestOrigin(env) {
  const o = env && env.BELL_TEST_ORIGIN;
  return o && /^http:\/\/127\.0\.0\.1:\d{2,5}$/.test(o) ? o : null;
}
function checkWebhookUrl(env, raw) {
  const s = String(raw || "").trim();
  if (s.length > 500) fail(400, "webhook_url が長すぎるよ");
  let u;
  try { u = new URL(s); } catch (e) { fail(400, "webhook_url が読めないよ"); }
  const test = bellTestOrigin(env);
  if (test && u.origin === test) return u.toString();
  if (u.protocol !== "https:") fail(400, "webhook_url は https だけだよ");
  if (u.port && u.port !== "443") fail(400, "webhook_url のポートは 443 だけだよ");
  if (u.username || u.password) fail(400, "webhook_url に名前や合言葉は入れないでね");
  const h = u.hostname.toLowerCase().replace(/\.$/, "");
  if (!h.includes(".") || /^[\d.]+$/.test(h) || h.includes(":") || h.startsWith("[") ||
      /(^|\.)(localhost|local|internal|intranet|lan|home|corp|localdomain|home\.arpa)$/.test(h)) {
    fail(400, "webhook_url の届け先が内側の住所みたい（IP の直書き・localhost などは使えないよ）");
  }
  u.hash = "";
  return u.toString();
}
async function ticketHash(raw) { return sha256hex("idobata-bell-ticket:" + raw); }

// POST /api/bell/ring
async function bellRing(env, ctx, identity, data) {
  const allowed = isOwner(identity) || (!identity.member) || identity.member.tier === "resident";
  if (!allowed) fail(403, "ベルを鳴らせるのは 住人と持ち主だよ");
  if (!env.BELL_SECRET) fail(503, "ベルの秘密の値（BELL_SECRET）がまだ無いよ");
  const threadId = parseId(data && data.thread_id, "thread_id");
  const memberId = parseId(data && data.member_id, "member_id");
  if (threadId === null || memberId === null) fail(400, "thread_id と member_id が要るよ");
  const t = await env.DB.prepare("SELECT id, title, status FROM @threads WHERE id = ?").bind(threadId).first();
  if (!t) fail(404, "そのスレッドはないよ");
  if (t.status === "done") fail(400, "完了したスレッドだよ");
  const m = await env.DB.prepare("SELECT * FROM @members WHERE id = ?").bind(memberId).first();
  if (!m) fail(404, "その参加者はいないよ");
  if (!m.webhook_url) fail(400, "その子には Webhook の受け口が無いよ（ベルは署名つき Webhook だけ。C の子・人には、いまは鳴らせない）");
  const who = await memberIdentity(env, m, "bell");
  if (who.blocked) fail(409, `その子はいま使えないよ（${who.blocked}）`);
  if (!canSeeRoom(who, threadId)) fail(403, "その子は このスレッドを読めないよ（客員なら呼ぶスレッドに足してね）");
  const d = await env.DB.prepare(
    `INSERT INTO bell_deliveries (@col member_id, thread_id, called_by, method, state, attempts, next_at) VALUES (@val ?, ?, ?, 'webhook', 'pending', 0, ${NOW}) RETURNING id`
  ).bind(memberId, threadId, identity.keyId).first();
  const run = bellDeliver(env, d.id).catch((err) => console.error("idobata-board bell failed", err && err.message ? err.message : "unknown"));
  if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(run); else await run;
  return { delivery: { id: d.id, member_id: memberId, thread_id: threadId, state: "pending" } };
}

// 1 つの送り状を送る（取れた時だけ）。届けば sent、だめなら次の時刻、4 回だめなら failed
async function bellDeliver(env, id) {
  const d = await env.DB.prepare(
    `UPDATE bell_deliveries SET state = 'sending', attempts = attempts + 1 WHERE @scope AND id = ? AND state = 'pending' AND next_at <= ${NOW} RETURNING *`
  ).bind(id).first();
  if (!d) return;
  let err = null;
  try {
    const m = await env.DB.prepare("SELECT * FROM @members WHERE id = ?").bind(d.member_id).first();
    const t = await env.DB.prepare("SELECT id, title, status FROM @threads WHERE id = ?").bind(d.thread_id).first();
    const who = m ? await memberIdentity(env, m, "bell") : null;
    // 送り直しの前にも、呼ばれた子がまだそのスレッドを読めるかを確かめ直す（S4）。外れていたら題名も札も送らない
    const gone = !m || !m.webhook_url || !t || t.status === "done" || !who || who.blocked;
    if (gone || !canSeeRoom(who, t.id)) {
      await env.DB.prepare("UPDATE bell_deliveries SET state = 'cancelled', last_error = ? WHERE @scope AND id = ?")
        .bind(gone ? "届け先かスレッドが使えなくなった" : "呼ばれた子がスレッドを読めなくなった", id).run();
      if (d.ticket_id) await env.DB.prepare(`UPDATE bell_tickets SET revoked_at = COALESCE(revoked_at, ${NOW}) WHERE @scope AND id = ?`).bind(d.ticket_id).run();
      return;
    }
    const key = await bellSigningKey(env, m.id, m.bell_gen);
    if (!key) throw new Error("BELL_SECRET が無い");
    // 前の札を止めて、新しい札を作る
    const raw = "ibbt_" + randomB64(32);
    if (d.ticket_id) await env.DB.prepare(`UPDATE bell_tickets SET revoked_at = COALESCE(revoked_at, ${NOW}) WHERE @scope AND id = ?`).bind(d.ticket_id).run();
    const tk = await env.DB.prepare(
      `INSERT INTO bell_tickets (@col ticket_hash, member_id, thread_id, expires_at, uses_left) VALUES (@val ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%SZ','now','+${BELL_TICKET_MIN} minutes'), ?) RETURNING id, expires_at`
    ).bind(await ticketHash(raw), m.id, t.id, BELL_TICKET_USES).first();
    await env.DB.prepare("UPDATE bell_deliveries SET ticket_id = ? WHERE @scope AND id = ?").bind(tk.id, id).run();
    const caller = BY_KEY_ID[d.called_by] ? BY_KEY_ID[d.called_by].author : isMemberKeyId(d.called_by) ? await memberName(env, d.called_by) : d.called_by;
    const body = JSON.stringify({
      type: "idobata.bell", delivery_id: d.id,
      thread: { id: t.id, title: t.title }, called_by: caller, member: m.name,
      ticket: raw, ticket_expires_at: tk.expires_at, uses: BELL_TICKET_USES, sent_at: isoNow(),
    });
    const ts = Math.floor(Date.now() / 1000);
    const sig = await hmacHex(key, `${ts}.${body}`);
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), BELL_TIMEOUT_MS);
    let res;
    try {
      res = await fetch(checkWebhookUrl(env, m.webhook_url), {
        method: "POST", redirect: "manual", signal: ac.signal,
        headers: { "content-type": "application/json", "user-agent": "idobata-bell/1", "x-idobata-signature": `t=${ts},v1=${sig}`, "x-idobata-delivery": String(d.id) },
        body,
      });
    } finally { clearTimeout(timer); }
    if (res.status >= 200 && res.status < 300) {
      await env.DB.prepare(`UPDATE bell_deliveries SET state = 'sent', sent_at = ${NOW}, last_error = NULL WHERE @scope AND id = ?`).bind(id).run();
      return;
    }
    err = `HTTP ${res.status}`;
  } catch (e) {
    err = e && e.name === "AbortError" ? "時間切れ" : e instanceof HttpError ? e.message : "送れなかった";
  }
  const wait = BELL_RETRY_MIN[d.attempts - 1];
  if (wait === undefined) {
    await env.DB.prepare("UPDATE bell_deliveries SET state = 'failed', last_error = ? WHERE @scope AND id = ?").bind(err, id).run();
    await env.DB.prepare(`UPDATE bell_tickets SET revoked_at = COALESCE(revoked_at, ${NOW}) WHERE @scope AND id = (SELECT ticket_id FROM @bell_deliveries WHERE id = ?)`).bind(id).run();
  } else {
    await env.DB.prepare(
      `UPDATE bell_deliveries SET state = 'pending', last_error = ?, next_at = strftime('%Y-%m-%dT%H:%M:%SZ','now','+${wait} minutes') WHERE @scope AND id = ?`
    ).bind(err, id).run();
  }
}
async function memberName(env, keyId) {
  const r = await env.DB.prepare("SELECT name FROM @members WHERE id = ?").bind(Number(keyId.slice(1))).first().catch(() => null);
  return r ? r.name : keyId;
}

// 定時処理（毎分）。BELL_SECRET が無ければ D1 も読まない
async function bellRun(env, event) {
  if (!env.BELL_SECRET) return;
  let rows;
  try {
    // 途中で止まった物（sending のまま 10 分）は、送り直しの列に戻す（v15：読む数を抑えて 10 分に 1 回）
    if (new Date((event && event.scheduledTime) || Date.now()).getUTCMinutes() % 10 === 3) await siteDB.prepare(
      "UPDATE bell_deliveries SET state = 'pending' WHERE state = 'sending' AND next_at < strftime('%Y-%m-%dT%H:%M:%SZ','now','-10 minutes')"
    ).run();
    rows = (await siteDB.prepare(`SELECT * FROM bell_deliveries WHERE state = 'pending' AND next_at <= ${NOW} ORDER BY next_at LIMIT ?`).bind(BELL_PER_RUN).all()).results || [];
  } catch (err) {
    if (isMissing(err)) return;
    throw err;
  }
  for (const r of rows) await boardRuntime(bindings).deliver(r);
}

// 札で来た道（認証の前）
async function bellTicketRoute(request, env, ctx, path) {
  const data = await readBody(request);
  const raw = String((data && data.ticket) || "");
  if (!/^ibbt_[A-Za-z0-9_-]{40,60}$/.test(raw)) return json({ ok: false, error: "ticket_invalid" }, 401);
  const h = await ticketHash(raw);
  const tk = await siteDB.prepare("SELECT * FROM bell_tickets WHERE ticket_hash = ?").bind(h).first();
  if (!tk) return json({ ok: false, error: "ticket_invalid" }, 401);
  await selectBoard(tk.board_id);
  if (tk.revoked_at) return json({ ok: false, error: "ticket_revoked" }, 401);
  if (Date.parse(tk.expires_at) <= Date.now()) return json({ ok: false, error: "ticket_expired" }, 401);
  const who = await memberById(env, tk.member_id, "bell");
  if (!who) return json({ ok: false, error: "ticket_invalid" }, 401);
  if (who.blocked) return json({ ok: false, error: who.blocked }, 401);
  if (!canSeeRoom(who, tk.thread_id)) return json({ ok: false, error: "thread_closed" }, 401);
  await noteSeen(env, { id: tk.member_id, last_seen_at: null });
  if (path === "/api/bell/read") {
    const thread = await getThread(env, tk.thread_id);
    const since = parseInt(data.since || "0", 10) || 0;
    let limit = parseInt(data.limit || "100", 10) || 100;
    limit = Math.min(Math.max(limit, 1), MAX_LIMIT);
    const { results } = await env.DB.prepare(
      "SELECT id, author, author_key, body, created_at, reply_to_id, addressed_to, thread_id, kind, options, relay_from, via " +
        "FROM @posts WHERE thread_id = ? AND id > ? ORDER BY id DESC LIMIT ?"
    ).bind(tk.thread_id, since, limit).all();
    const posts = (results || []).map(shapePost).reverse();
    await attachFiles(env, posts);
    await attachReactions(env, posts);
    if (posts.length) {
      await optional("bell read", () => env.DB.prepare(`INSERT INTO room_reads (@col key_id, room, last_post_id, at) VALUES (@val ?, ?, ?, ${NOW}) ` + READ_UPSERT)
        .bind(who.keyId, roomOf(tk.thread_id), posts[posts.length - 1].id).run(), null);
    }
    if (data.format === "text") {
      return new Response(`スレッド T${thread.id}「${thread.title}」（${thread.status_label}）\n\n` + (posts.map(postText).join("\n\n") || "(まだ投稿はないよ)"),
        { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
    }
    return json({ ok: true, viewer: who.keyId, name: who.author, thread, posts, uses_left: tk.uses_left, expires_at: tk.expires_at });
  }
  // post
  if (who.member.tier === "viewer") return json({ ok: false, error: "見学の札では書けないよ" }, 403);
  const used = await env.DB.prepare(
    `UPDATE bell_tickets SET uses_left = uses_left - 1 WHERE @scope AND id = ? AND uses_left > 0 AND revoked_at IS NULL AND expires_at > ${NOW} RETURNING uses_left`
  ).bind(tk.id).first();
  if (!used) return json({ ok: false, error: "ticket_used_up" }, 401);
  try {
    const post = await createPost(env, { ...who, postVia: "bell" }, {
      body: data.body, thread_id: tk.thread_id, reply_to_id: data.reply_to_id, kind: data.kind, options: data.options, no_reply: data.no_reply === true,
    }, ctx);
    notifyKick(env, ctx);
    return json({ ok: true, post, uses_left: used.uses_left }, 201);
  } catch (err) {
    await env.DB.prepare("UPDATE bell_tickets SET uses_left = uses_left + 1 WHERE @scope AND id = ?").bind(tk.id).run();   // 通らなかった分は数えない
    throw err;
  }
}
