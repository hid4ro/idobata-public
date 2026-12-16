// Discoverable WebAuthn credentials. Request no attestation, require UV on
// creation and login. Each challenge is single use and bound to this browser.
const PK_COOKIE = "__Host-idobata-webauthn";
const PK_ERROR = "パスキーを確認できなかったよ。もう一度試してね";
function requireKey(ok) { if (!ok) fail(400, PK_ERROR); }
// v16.1：ログインの challenge は表に書かない（ログイン前の人が D1 の書き込みを使い切れないように）。
// 合図＝HMAC(KEY_PEPPER, nonce と期限)。nonce と期限は HttpOnly の cookie に入れ、使い終わった合図だけを成功の後に表へ書く（同じ合図は二度使えない）。
async function loginChallenge(nonce, exp) {
  if (!env.KEY_PEPPER) fail(503, "パスキーの準備中だよ");
  const hex = await hmacHex(env.KEY_PEPPER, "idobata-pk-login:" + nonce + ":" + exp);
  return b64url(Uint8Array.from(hex.match(/../g), h => parseInt(h, 16)));
}
const PK_REGISTER_OPEN = 5;   // 持ち主ひとりが同時に持てる登録の challenge
function keyBytes(text, max = 8192) {
  requireKey(typeof text === "string" && text.length <= max && /^[\w-]+$/.test(text));
  const bytes = Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
  requireKey(b64url(bytes) === text);
  return bytes;
}
// Bounded subset of definite-length CBOR for none attestation and COSE keys.
function decodeKeyMap(bytes, start = 0) {
  let offset = start;
  function take(n) {
    requireKey(offset + n <= bytes.length);
    offset += n;
    return bytes.subarray(offset - n, offset);
  }
  function read(depth) {
    requireKey(depth <= 5);
    const first = take(1)[0], major = first >> 5;
    let n = first & 31;
    if (n >= 24) {
      requireKey(n <= 26);
      n = take(1 << (n - 24)).reduce((a, b) => a * 256 + b, 0);
    }
    if (major === 0) return n;
    if (major === 1) return -1 - n;
    if (major === 2) return take(n);
    if (major === 3) return new TextDecoder("utf-8", { fatal: true }).decode(take(n));
    requireKey(major === 5 && n <= 32);
    const map = new Map();
    for (let i = 0; i < n; i++) {
      const key = read(depth + 1);
      requireKey(["number","string"].includes(typeof key) && !map.has(key));
      map.set(key, read(depth + 1));
    }
    return map;
  }
  const map = read(0);
  requireKey(map instanceof Map && offset === bytes.length);
  return map;
}
function cosePublic(key) {
  const field = (n, min, max = min) => {
    const bytes = key.get(n);
    requireKey(bytes instanceof Uint8Array && bytes.length >= min && bytes.length <= max);
    return b64url(bytes);
  };
  if (key.get(1) === 2 && key.get(3) === -7 && key.get(-1) === 1)
    return { kty: "EC", crv: "P-256", x: field(-2,32), y: field(-3,32) };
  requireKey(key.get(1) === 3 && key.get(3) === -257);
  return { kty: "RSA", n: field(-1,256,512), e: field(-2,1,4) };
}
function importCredential(jwk) {
  const alg = jwk.kty === "EC" ? { name: "ECDSA", namedCurve: "P-256" } : { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };
  return crypto.subtle.importKey("jwk", jwk, alg, false, ["verify"]);
}
// WebAuthn sends DER ECDSA signatures. WebCrypto consumes r || s.
function rawSignature(der) {
  requireKey(der[0] === 48 && der[1] === der.length - 2);
  const out = new Uint8Array(64);
  let i = 2;
  for (const end of [32,64]) {
    requireKey(der[i++] === 2);
    let len = der[i++];
    requireKey(len > 0 && len <= 33 && i + len <= der.length && der[i] < 128);
    if (der[i] === 0) { requireKey(len > 1 && der[i+1] >= 128); i++; len--; }
    requireKey(len <= 32);
    out.set(der.subarray(i,i+len), end-len);
    i += len;
  }
  requireKey(i === der.length);
  return out;
}
async function listPasskeys(request) {
  await accountSession(request);
  const { results } = await siteDB.prepare("SELECT credential_id AS id, created_at FROM passkeys WHERE account_id=? ORDER BY created_at DESC, credential_id")
    .bind(accountId).all();
  return json({ passkeys: results });
}
async function deletePasskey(request) {
  requireBoardUI(request);
  await accountSession(request);
  const { id, password } = await readBody(request);
  const salt = await recheckPassword(await loginIP(request), password);
  const removed = typeof id === "string" && await siteDB.prepare(`DELETE FROM passkeys WHERE account_id=? AND credential_id=?
    AND EXISTS (SELECT 1 FROM accounts WHERE id=? AND pass_salt=?) RETURNING credential_id`)
    .bind(accountId, id, accountId, salt).first();
  if (!removed) fail(404, "そのパスキーは見つからないよ");
  return json({ ok: true });
}
async function passkeyRoute(request, path) {
  requireBoardUI(request);
  if (!multi) fail(503, "パスキーの準備中だよ");
  const register = path.startsWith("register"), rpId = new URL(request.url).hostname;
  const user = register && await accountSession(request);
  const ip = await loginIP(request);
  if (!register && await loginLocked(ip)) fail(429, "15分ほど待ってね");
  if (path.endsWith("-options")) {
    const nonce = randomToken(), exp = String(Math.floor(Date.now() / 1000) + 300);
    let challenge;
    if (register) {
      const salt = await recheckPassword(ip, (await readBody(request)).password);
      challenge = randomToken();
      const opened = await siteDB.prepare(`INSERT INTO passkey_challenges(digest,account_id,session_hash,expires_at)
        SELECT ?,id,?,strftime('%Y-%m-%dT%H:%M:%SZ','now','+5 minutes') FROM accounts WHERE id=? AND pass_salt=?
        AND (SELECT COUNT(*) FROM passkey_challenges WHERE account_id=? AND session_hash IS NOT 'used' AND expires_at > ${NOW}) < ?
        RETURNING digest`).bind(await sha256hex(challenge), user.sessionHash, accountId, salt, accountId, PK_REGISTER_OPEN).first();
      if (!opened) fail(429, "少し待ってからもう一度試してね");
    } else challenge = await loginChallenge(nonce, exp);
    const options = { challenge, timeout: 120000 };
    if (register) {
      const { results } = await siteDB.prepare("SELECT credential_id FROM passkeys WHERE account_id=?").bind(accountId).all();
      Object.assign(options, {
        rp: { id: rpId, name: "idobata" },
        user: { id: accountId, name: user.author, displayName: user.author },
        pubKeyCredParams: [-7, -257].map(alg => ({ type: "public-key", alg })),
        authenticatorSelection: { residentKey: "required", requireResidentKey: true, userVerification: "required" },
        excludeCredentials: results.map(r => ({ type: "public-key", id: r.credential_id })), attestation: "none"
      });
    } else Object.assign(options, { rpId, userVerification: "required" });
    const response = json(options);
    if (!register) response.headers.set("set-cookie", PK_COOKIE + "=" + nonce + "." + exp + "; Path=/; Max-Age=300; Secure; HttpOnly; SameSite=Strict");
    return response;
  }
  const data = await readBody(request);
  try {
    const clientBytes = keyBytes(data.clientDataJSON);
    const client = JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(clientBytes));
    requireKey(client.type === (register ? "webauthn.create" : "webauthn.get") &&
      client.origin === new URL(request.url).origin && !client.crossOrigin && !client.topOrigin);
    keyBytes(client.challenge, 64);
    let registration;
    if (register) {
      registration = await siteDB.prepare(`DELETE FROM passkey_challenges WHERE digest=? AND account_id IS ?
        AND session_hash=? AND expires_at > ${NOW} RETURNING (SELECT pass_salt FROM accounts WHERE id=?) AS salt`)
        .bind(await sha256hex(client.challenge), accountId, user.sessionHash, accountId).first();
      requireKey(registration);
    } else {
      const [nonce, exp] = String(getCookie(request, PK_COOKIE) || "").split(".");
      requireKey(nonce && /^\d{10}$/.test(exp) && Number(exp) > Date.now() / 1000 && Number(exp) <= Date.now() / 1000 + 300);
      requireKey(await safeEqual(client.challenge, await loginChallenge(nonce, exp)));
    }
    const att = register && decodeKeyMap(keyBytes(data.attestationObject, 16384));
    if (register) requireKey(att.get("fmt") === "none" && att.get("attStmt") instanceof Map && !att.get("attStmt").size);
    const auth = register ? att.get("authData") : keyBytes(data.authenticatorData);
    requireKey(auth instanceof Uint8Array && auth.length >= 37);
    const rpHash = new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(rpId)));
    const flags = auth[32];
    requireKey(rpHash.every((b,i) => b === auth[i]) && (flags & 5) === 5 &&
      (!(flags & 16) || (flags & 8)) && !!(flags & 64) === register && !(flags & 128));
    const view = new DataView(auth.buffer, auth.byteOffset, auth.length);
    const count = view.getUint32(33);
    keyBytes(data.id, 1400);
    if (register) {
      const size = view.getUint16(53);
      requireKey(size > 0 && size <= 1023 && b64url(auth.subarray(55,55+size)) === data.id);
      const jwk = cosePublic(decodeKeyMap(auth,55+size));
      await importCredential(jwk);
      // A password change during verification also cancels this registration.
      const added = await siteDB.prepare(`INSERT INTO passkeys(credential_id,account_id,public_key,counter,created_at)
        SELECT ?,id,?,?,${NOW} FROM accounts WHERE id=? AND pass_salt=? RETURNING credential_id`)
        .bind(data.id, JSON.stringify(jwk), count, accountId, registration.salt).first();
      requireKey(added);
      return json({ ok: true }, 201);
    }
    requireKey(auth.length === 37);
    const row = await siteDB.prepare("SELECT * FROM passkeys WHERE credential_id=?").bind(data.id).first();
    requireKey(row && data.userHandle === row.account_id);
    const jwk = JSON.parse(row.public_key), key = await importCredential(jwk);
    const msg = new Uint8Array(auth.length + 32);
    msg.set(auth); msg.set(new Uint8Array(await crypto.subtle.digest("SHA-256", clientBytes)), auth.length);
    const sig = keyBytes(data.signature);
    const ec = jwk.kty === "EC";
    requireKey(await crypto.subtle.verify(ec ? {name:"ECDSA", hash:"SHA-256"} : "RSASSA-PKCS1-v1_5",
      key, ec ? rawSignature(sig) : sig, msg));
    if (count || row.counter) {
      const updated = await siteDB.prepare("UPDATE passkeys SET counter=? WHERE credential_id=? AND counter < ? RETURNING counter")
        .bind(count, data.id, count).first();
      requireKey(updated);
    }
    // 使った合図を覚える（成功した時だけ書くので、ログイン前の人には書き込みを増やせない）。同じ合図の二度目は断る
    // v16.2：鍵がまだあるときだけ書く（counter が 0 のままの鍵でも、同時に消された鍵では通らない）
    const used = await siteDB.prepare(`INSERT INTO passkey_challenges(digest,account_id,session_hash,expires_at)
      SELECT ?,account_id,'used',strftime('%Y-%m-%dT%H:%M:%SZ','now','+6 minutes') FROM passkeys WHERE credential_id=? AND account_id=?
      ON CONFLICT(digest) DO NOTHING RETURNING digest`)
      .bind(await sha256hex(client.challenge), data.id, row.account_id).first();
    requireKey(used);
    // 合図の cookie は消さずに置いておく（5分で切れる。使った合図は上で覚えたので、もう通らない）
    return await startSession(request, env, await accountOwner(row.account_id), ip, true);
  } catch {
    if (!register) await loginFailed(ip);
    fail(400, PK_ERROR);
  }
}
