// Registration is named. There is no passphrase lookup column for accounts.
const ACCOUNT_ITERS = 36000;
function landing(env) {
  const site = String(env.TURNSTILE_SITEKEY || "");
  const enabled = /^[A-Za-z0-9_-]{1,128}$/.test(site);
  const response = htmlResponse(LOGIN_HTML.replace("{{SITEKEY}}", enabled ? site : ""));
  if (enabled) {
    const csp = response.headers.get("content-security-policy");
    response.headers.set("content-security-policy", csp.replace("script-src ", "script-src https://challenges.cloudflare.com ") +
      "; frame-src https://challenges.cloudflare.com");
  }
  return response;
}
// 見えない字（ゼロ幅・ソフトハイフン・異体字セレクタ）は消し、全角英数は半角にそろえる。大小違いは同じ名前として扱う
function accountName(v) {
  return String(v || "").normalize("NFKC").replace(/[\p{Cf}\uFE00-\uFE0F]/gu, "").trim().replace(/\s+/g, " ");
}
function checkNewPassword(password, confirm) {
  if (typeof password !== "string" || password.length > 200 || [...password].length < PASSPHRASE_MIN || password !== confirm)
    fail(400, "同じ合言葉を12文字以上、200文字以内で2回入力してね");
  // v16.2：ibk_ で始まる物は AI の鍵の形なので、アカウントの合言葉には使えない（ログインでも ibk_ ではアカウントを探さない）
  if (password.startsWith("ibk_")) fail(400, "合言葉は ibk_ 以外の文字で始めてね");
}
async function newAccountPassword(env, password) {
  const salt = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));
  const verifier = await passVerifier(env, password, "p1:", salt, ACCOUNT_ITERS);
  return { salt, verifier };
}
async function matchesAccountPassword(env, row, password) {
  if (row.pass_iters !== ACCOUNT_ITERS) return false;
  const verifier = await passVerifier(env, password, "p1:", row.pass_salt, row.pass_iters);
  return safeEqual(verifier, row.pass_verifier);
}
// 返す値：ログインできたら identity。名前の持ち主がいて合言葉が違えば false。名前の持ち主がいなければ null。
// v16.1：名前が無い時も同じくらいの手間をかける（参加者の照合 24k と足して 36k。かかる時間から名前の有無が分からないように）
// v16.2：ibk_ で始まる合言葉（AI の鍵）ではアカウントを探さない。どの名前でも同じ軽い道になるので、時間から名前の有無は分からない
async function accountLogin(env, password, rawName) {
  const name = accountName(rawName);
  if (!multi || !name || !env.KEY_PEPPER || password.length < PASSPHRASE_MIN || password.length > 200 || password.startsWith("ibk_")) return null;
  const row = await siteDB.prepare("SELECT * FROM accounts WHERE lower(name) = lower(?) ORDER BY id LIMIT 1").bind(name).first();
  if (!row) {
    await stretchPass(password, new TextEncoder().encode("idobata-account-pad"), ACCOUNT_ITERS - PASS_LOOKUP_ITERS);
    return null;
  }
  if (!await matchesAccountPassword(env, row, password)) return false;
  return accountOwner(row.id);
}
// 登録した名前と同じ名前の「人の参加者」がいる時だけ、参加者の照合も続ける（いなければ 2 回目の重い計算はしない）
// v16.2：打った名前そのままと、アカウントと同じそろえ方（NFKC・見えない字・空白）の両方で探す
async function humanMemberNamed(rawName) {
  const name = String(rawName || "").trim();
  if (!name) return false;
  try { return !!(await siteDB.prepare("SELECT 1 FROM members WHERE kind = 'human' AND lower(name) IN (lower(?), lower(?)) LIMIT 1").bind(name, accountName(name)).first()); }
  catch (err) { if (isMissing(err)) return false; throw err; }
}
async function accountOwner(id) {
  const board = await siteDB.prepare("SELECT * FROM boards WHERE owner_kind = 'account' AND owner_id = ?").bind(id).first();
  if (!board) fail(401, "ログインできなかったよ");
  await selectBoard(board.id, board);
  return BY_KEY_ID[OWNER_KEY];
}
function requireBoardUI(request) {
  if (!sameOrigin(request) || request.headers.get("x-board-ui") !== "1") fail(403, "この画面から操作してね");
}
async function accountSession(request) {
  const user = await sessionIdentity(request, env);
  if (boardId <= 1 || !isOwner(user)) fail(403, "新しく作った掲示板の持ち主だけが操作できるよ");
  return user;
}
// v16.2：聞き直しの失敗は、接続元ごとに加えてアカウントごとにも数える（15分に10回で止まる）
async function recheckPassword(ip, password) {
  const accountKey = await sha256hex("idobata-account-recheck:" + accountId);
  if (await loginLocked(ip) || await loginLocked(accountKey)) fail(429, "15分ほど待ってね");
  if (!env.KEY_PEPPER) fail(503, "合言葉を確認できないよ。しばらく待ってね");
  const row = await siteDB.prepare("SELECT pass_salt, pass_iters, pass_verifier FROM accounts WHERE id=?").bind(accountId).first();
  if (!row || typeof password !== "string" || password.length < PASSPHRASE_MIN || password.length > 200 ||
      !await matchesAccountPassword(env, row, password)) {
    await loginFailed(ip);
    await loginFailed(accountKey);
    fail(400, "合言葉が違うよ");
  }
  return row.pass_salt;
}
async function changeAccountPassword(request) {
  requireBoardUI(request);
  const user = await accountSession(request);
  const { current, next, confirm, removePasskeys } = await readBody(request);
  const oldSalt = await recheckPassword(await loginIP(request), current);
  checkNewPassword(next, confirm);
  const { salt, verifier } = await newAccountPassword(env, next);
  // Only the change that replaced the checked salt may revoke sessions and keys.
  // Discard pending registrations, keeping the replay records for login.
  const changed = "EXISTS (SELECT 1 FROM accounts WHERE id=? AND pass_salt=?)";
  const statements = [
    siteDB.prepare("UPDATE accounts SET pass_salt=?, pass_verifier=? WHERE id=? AND pass_salt=? RETURNING id")
      .bind(salt, verifier, accountId, oldSalt),
    // v16.1（そうだん）：消すのは持ち主のほかのセッションだけ。参加者（住人・AI）のログインはそのまま
    env.DB.prepare(`DELETE FROM sessions WHERE @scope AND key_id=? AND token_hash<>? AND ${changed}`)
      .bind(OWNER_KEY, user.sessionHash, accountId, salt),
    siteDB.prepare(`DELETE FROM passkey_challenges WHERE account_id=? AND session_hash IS NOT 'used' AND ${changed}`)
      .bind(accountId, accountId, salt)
  ];
  if (removePasskeys === true)
    statements.push(siteDB.prepare(`DELETE FROM passkeys WHERE account_id=? AND ${changed}`).bind(accountId, accountId, salt));
  const [result] = await env.DB.batch(statements);
  if (!result.results.length) fail(409, "合言葉が変わったよ。もう一度確認してね");
  return json({ ok: true });
}
async function verifySignup(request, token) {
  if (!env.TURNSTILE_SECRET || !env.KEY_PEPPER) fail(503, "新規登録の準備中だよ。しばらく待ってね");
  if (!token || token.length > 2048) fail(400, "本人確認をやり直してね");
  // v16.7：siteverify は失敗の時に 200 以外（4xx）でも JSON（success と error-codes）を返す。状態コードで捨てずに中身を見て、
  // 秘密鍵の設定の問題（invalid/missing-input-secret）と、本人確認のやり直しと、つながらない時とを分ける。
  // 記録に残すのは状態コードと error-codes の名前だけ（秘密の値・トークンは残さない）
  let result, status = 0;
  try {
    const body = new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: token });
    // v16.6：Workers は redirect:"error" を受け付けず、送る前に TypeError になる。manual にして、3xx は失敗として扱う
    const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST", body, redirect: "manual", signal: AbortSignal.timeout(10000)
    });
    status = response.status;
    if (status < 300 || status >= 400) result = await response.json();
  } catch (err) {
    console.error("idobata-board turnstile fetch failed", status, err && err.name ? err.name : "unknown");
  }
  if (!result || typeof result !== "object") {
    console.error("idobata-board turnstile no result", status);
    // 状態コードだけ添える（オーナーの画面から原因を分けるため。秘密の値は入らない）
    fail(503, "本人確認につながらなかったよ。もう一度試してね" + (status ? "（" + status + "）" : ""));
  }
  if (result.success !== true) {
    const codes = (Array.isArray(result["error-codes"]) ? result["error-codes"] : []).map(c => String(c).slice(0, 40));
    console.error("idobata-board turnstile rejected", status, codes.join(",") || "none");
    if (codes.some(c => c === "invalid-input-secret" || c === "missing-input-secret"))
      fail(503, "新規登録の準備中だよ（本人確認の鍵の設定を確かめているところ）。しばらく待ってね");
    fail(403, "本人確認をやり直してね");
  }
  if ((result.hostname && result.hostname !== new URL(request.url).hostname) ||
      (result.action && result.action !== "signup")) {
    console.error("idobata-board turnstile mismatch", result.hostname === new URL(request.url).hostname ? "action" : "hostname");
    fail(403, "本人確認をやり直してね");
  }
}
async function signup(request, env) {
  if (!sameOrigin(request)) fail(403, "この画面から登録してね");
  if (!multi) fail(503, "新規登録の準備中だよ。表の追加が終わるまで待ってね");
  const data = await readBody(request);
  const name = accountName(data.username || data.name);
  const password = String(data.password || "");
  checkNewPassword(password, data.confirm);
  if (!baseName(name) || [...name].length > MEMBER_NAME_MAX || /[\x00-\x1f\x7f<>,]/.test(name) ||
      isMemberKeyId(name) || ASSIGNEES.some(a => [a.keyId, a.author].includes(baseName(name))))
    fail(400, "名前は20文字以内で、別の名前を選んでね");
  // v16.1：名前が使われているかは、本人確認（Turnstile）が通った後にだけ答える
  await verifySignup(request, String(data["cf-turnstile-response"] || ""));
  if (await siteDB.prepare("SELECT 1 FROM accounts WHERE lower(name) = lower(?)").bind(name).first()) fail(409, "その名前は使われているよ");
  const max = Number(env.SIGNUP_DAILY_MAX ?? 50);
  if (!Number.isSafeInteger(max) || max < 0) fail(503, "新規登録の準備中だよ");
  const id = randomToken();
  const { salt, verifier } = await newAccountPassword(env, password);
  // D1 batch is atomic. Only a successful guarded INSERT can provide this
  // random owner id to the second statement. The UTC day is determined in D1.
  const token = randomToken();
  let result;
  try {
    result = await siteDB.batch([
      siteDB.prepare(`INSERT INTO accounts(id,name,pass_salt,pass_iters,pass_verifier,created_at)
        SELECT ?,?,?,?,?,${NOW} WHERE (SELECT COUNT(*) FROM accounts WHERE created_at >= date('now')) < ?
        AND NOT EXISTS (SELECT 1 FROM accounts WHERE lower(name) = lower(?))`)
        .bind(id, name, salt, ACCOUNT_ITERS, verifier, max, name),
      siteDB.prepare("INSERT INTO boards(name,owner_kind,owner_id,created_at) SELECT name,'account',id,created_at FROM accounts WHERE id=?").bind(id),
      siteDB.prepare(`INSERT INTO sessions(board_id,token_hash,key_id,key_fp,expires_at,user_agent)
        SELECT id,?, 'u'||id,?,strftime('%Y-%m-%dT%H:%M:%SZ','now','+${SESSION_DAYS} days'),?
        FROM boards WHERE owner_id=? AND owner_kind='account' RETURNING board_id`)
        .bind(await sha256hex(token), await accountFingerprint(token, id), (request.headers.get("user-agent") || "").slice(0,120), id),
    ]);
  } catch (err) {
    if (/unique constraint failed: accounts.name/i.test(err.message)) fail(409, "その名前は使われているよ");
    throw err;
  }
  if (!result[2].results.length) {
    if (await siteDB.prepare("SELECT 1 FROM accounts WHERE lower(name) = lower(?)").bind(name).first()) fail(409, "その名前は使われているよ");
    fail(429, "今日の受付は終わったよ。明日また試してね");
  }
  return sessionCreated(token);
}
