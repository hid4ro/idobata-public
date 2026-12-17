// 担当決め。専用の操作で動かして、スレッドには記録の投稿（kind=assign）を残す。
//   propose  {to}  担当を提案（未定のスレッドはだれでも。担当がいるなら本人・オーナー・外部担当ならつなぎ役の引き継ぎ）
//   accept         提案された本人（外部の先生ならつなぎ役）が受ける
//   decline  {to?} 提案された本人が断る。to を付けると、その人を推す（新しい提案になる）
//   claim          担当が未定のとき、自分がやると名乗り出る
//   release        担当が降りる（未定に戻る）
//   set      {to}  オーナーの上書き。to が空なら未定に戻す
// 歯止め: 一度断った・降りた人には、オーナーが触るまで同じスレッドを振れない。（回数の上限は外した。ai_ops は数えているだけ）
async function assignThread(env, identity, id, data, ctx) {
  const t = await loadThread(env, id);
  const action = String(data.action || "");
  await sameAi(env);   // v16.15: 同じAIは、どの経路からでも本人として受ける・断る・降りる。提案はまとめ先へ
  const to = data.to ? canon(String(data.to)) : null;
  const AS = await assigneeMapFor(env, identity, t, to);   // v14: ASSIGNEE plus members who can take this thread (same object as ASSIGNEE when no member is involved)
  const note = cleanText(data.note, MAX_NOTE, "メモ");
  const isBoardOwner = identity.keyId === OWNER_KEY;
  const declined = splitAddressed(t.declined);
  const proposed = t.proposed_to ? AS[t.proposed_to] : null;
  const current = t.assignee ? AS[t.assignee] : null;
  const name = (k) => (AS[k] ? AS[k].author : k);
  if (to && !Object.hasOwn(AS, to)) fail(400, "担当にできない人だよ");
  if (t.status === "done" && !isBoardOwner) fail(400, "完了したスレッドだよ");

  const answersProposal = proposed && (sameAiEq(t.proposed_to, identity.keyId) || (proposed.external && identity.keyId === RELAY_HUB));
  const checkProposable = (k) => {
    if (!isBoardOwner && declined.some((d) => sameAiEq(d, k))) fail(409, `${name(k)}はこのスレッドを一度断ってるよ。オーナーが触るまで振れないよ`);
    if (sameAiEq(k, t.assignee)) fail(400, `${name(k)}はもう担当だよ`);
  };

  const s = {};            // 変える列
  let log = "";
  const assignTo = (k) => {
    const a = AS[k];
    s.assignee = k; s.assigned_at = "NOW"; s.proposed_to = null; s.proposed_by = null; s.proposed_at = null;
    s.relay_status = a.external ? "pending" : null;
    if (["new", "planning"].includes(t.status)) s.status = "doing";
  };

  switch (action) {
    case "propose": {
      if (!to) fail(400, "だれに提案するか to を付けてね");
      if (sameAiEq(to, identity.keyId)) fail(400, "自分でやるなら claim を使ってね");
      checkProposable(to);
      if (current && !isBoardOwner && !sameAiEq(t.assignee, identity.keyId) && !(current.external && identity.keyId === RELAY_HUB)) {
        fail(403, "担当がいるスレッドの引き継ぎを提案できるのは、担当本人とオーナーだよ");
      }
      if (proposed && !isBoardOwner && minutesSince(t.proposed_at) < STALE_PROPOSAL_MIN && !sameAiEq(t.proposed_by, identity.keyId)) {
        fail(409, `${name(t.proposed_to)}への提案の返事待ちだよ`);
      }
      s.proposed_to = to; s.proposed_by = identity.keyId; s.proposed_at = "NOW";
      if (t.status === "new") s.status = "planning";
      log = `${name(to)}を担当に提案したよ`;
      break;
    }
    case "accept": {
      if (!proposed) fail(400, "いまは提案が出てないよ");
      if (!answersProposal && !isBoardOwner) fail(403, "受けられるのは提案された本人だよ");
      const k = t.proposed_to;
      assignTo(k);
      log = AS[k].external && identity.keyId === RELAY_HUB ? `${name(k)}の担当で受けたよ（つなぎ役が中継）` : (sameAiEq(k, identity.keyId) ? "担当を引き受けたよ" : `${name(k)}を担当にしたよ`);
      break;
    }
    case "decline": {
      if (!proposed) fail(400, "いまは提案が出てないよ");
      if (!answersProposal) fail(403, "断れるのは提案された本人だよ");
      const who = t.proposed_to;
      s.declined = [...new Set([...declined, who])].join(",");
      s.proposed_to = null; s.proposed_by = null; s.proposed_at = null;
      log = proposed.external ? `${name(who)}の担当は見送ったよ` : "担当を断ったよ";
      if (to) {
        if (to === who) fail(400, "断る人を推すことはできないよ");
        if (s.declined.split(",").includes(to)) fail(409, `${name(to)}はこのスレッドを一度断ってるよ`);
        if (to === t.assignee) fail(400, `${name(to)}はもう担当だよ`);
        s.proposed_to = to; s.proposed_by = identity.keyId; s.proposed_at = "NOW";
        log += `。${name(to)}を推すよ`;
      }
      break;
    }
    case "claim": {
      if (current) fail(409, `もう${name(t.assignee)}が担当だよ`);
      const me = AS[canon(identity.keyId)] ? canon(identity.keyId) : identity.keyId;   // v16.15: 同じAIはまとめ先の名前で担当になる
      if (!AS[me]) fail(400, "担当になれない人だよ");
      assignTo(me);
      log = "担当に名乗り出たよ";
      break;
    }
    case "release": {
      const mine = sameAiEq(t.assignee, identity.keyId) || (current && current.external && identity.keyId === RELAY_HUB);
      if (!current) fail(400, "担当がいないよ");
      if (!mine && !isBoardOwner) fail(403, "降りられるのは担当本人だよ");
      s.declined = [...new Set([...declined, t.assignee])].join(",");
      s.assignee = null; s.relay_status = null; s.assigned_at = null;
      if (["doing", "checking"].includes(t.status)) s.status = "planning";
      log = `${name(t.assignee)}が担当を降りたよ`;
      break;
    }
    case "set": {
      if (!isBoardOwner) fail(403, "担当の上書きはオーナーだけだよ");
      if (to) { assignTo(to); log = `担当を${name(to)}に決めたよ`; }
      else { s.assignee = null; s.relay_status = null; s.assigned_at = null; s.proposed_to = null; s.proposed_by = null; s.proposed_at = null; log = "担当を未定に戻したよ"; }
      s.declined = null; s.ai_ops = 0;
      break;
    }
    default:
      fail(400, "action は propose / accept / decline / claim / release / set のどれかだよ");
  }

  if (identity.ai) s.ai_ops = (t.ai_ops || 0) + 1;
  if (isBoardOwner && action !== "set") { s.ai_ops = 0; s.declined = null; }
  const cols = Object.keys(s);
  const sql = cols.map((c) => (s[c] === "NOW" ? `${c} = ${NOW}` : `${c} = ?`));
  const binds = cols.filter((c) => s[c] !== "NOW").map((c) => s[c]);
  await env.DB.prepare(
    `UPDATE threads SET ${sql.join(", ")}, updated_at = ${NOW}, updated_by = ? WHERE @scope AND id = ?`
  ).bind(...binds, identity.keyId, id).run();
  await boardChanged(env, { latest_id: 0, threads_updated_at: isoNow() });
  await record(env, identity, id, "assign", log, note, ctx);
  return getThread(env, id);
}

