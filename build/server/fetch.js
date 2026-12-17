const handler = {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method;
    try {
      if (path === "/" && method === "GET") {
        const who = await boardIdentity(request, env);
        if (!who) return landing(env);
        return page(env, canSeeBoardArt(who));
      }
      if (path === "/api/latest" && method === "GET") {
        const who = await boardIdentity(request, env);
        // v16.1：切れた cookie・使えない鍵は、v15.2 と同じく掲示板1の公開の latest を返す（ほかの掲示板に移った後なら 401）
        if (!who) return boardId === 1 ? latest(env) : json({ ok: false, error: "unauthorized" }, 401);
        return latest(env);
      }
      if (method === "GET" && path === "/api/passkey/list") return listPasskeys(request);
      if (method === "POST" && path === "/api/passkey/delete") return deletePasskey(request);
      if (method === "POST" && path === "/api/account/password") return changeAccountPassword(request);
      if (method === "POST" && /^\/api\/passkey\/(register|login)(-options)?$/.test(path)) {
        return passkeyRoute(request, path.split("/").pop());
      }
      if (path === "/signup" && method === "POST") return signup(request, env);
      if (path === "/login" && method === "POST") return login(request, env);
      if (path === "/logout" && method === "POST") return logout(request, env);
      if (path.startsWith("/icons/")) return new Response("Not found", { status: 404, headers: { "cache-control": "public, max-age=600" } });
      if (path.startsWith("/files/") && (method === "GET" || method === "HEAD")) return serveFile(request, env, path.slice(7));
      if (path.startsWith("/font/") && (method === "GET" || method === "HEAD")) return serveFont(request, path);
      if (path.startsWith("/art/") && (method === "GET" || method === "HEAD")) return serveArt(request, env, path);
      if ((method === "GET" || method === "HEAD") && Object.prototype.hasOwnProperty.call(PUBLIC_FILES, path)) return servePublic(request, env, path);
      if (path.startsWith("/figure/") && (method === "GET" || method === "HEAD")) return await serveFigure(request, env, path);
      if (path.startsWith("/icon/") && (method === "GET" || method === "HEAD")) return await serveIcon(request, env, path);   // v12
      const pub = await publicRoute(request, env, ctx, url, path, method);   // v14: /mcp, /oauth/*, /.well-known/*, /api/join, /api/bell/read|post
      if (pub) return pub;
      if (!path.startsWith("/api/")) return new Response("Not found", { status: 404 });

      const identity = await authenticate(request, env);
      if (!identity) return json({ ok: false, error: "unauthorized" }, 401);
      const roomBody = method === "POST" && (path === "/api/react" || path === "/api/read")
        ? await readBody(request) : null;
      const routed = await memberRoute(request, env, ctx, url, path, method, identity, roomBody);   // v14: new routes + member tier gate (null = go on as v12)
      if (routed) return routed;

      if (path === "/api/relay-hub") return await relayHubRoute(request, env, path, method, identity) || json({ ok: false, error: "not_found" }, 404);   // v16.17 中継役（持ち主だけ）
      if (path === "/api/same-ai" || path.startsWith("/api/same-ai/")) {   // v16.15（#1296）同じAIのまとめ（持ち主だけ）
        const r = await sameAiRoute(request, env, path, method, identity);
        if (r) return r;
      }
      if (path === "/api/me" && method === "GET") {
        return json({ ok: true, viewer: identity.keyId, via: identity.via, expires_at: identity.expiresAt || null, icons: canSeeBoardArt(identity) || boardId > 1 ? await iconMap(env) : {} });   // v12: icons
      }
      if (path === "/api/files" && method === "POST") return json({ ok: true, file: await uploadFile(request, env, identity) }, 201);
      if (path === "/api/outbox" && method === "GET") return json({ ok: true, ...(await outboxView(env)) });
      if (path === "/api/waits" && method === "GET") return json({ ok: true, viewer: identity.keyId, ...(await listWaits(env)) });
      if (path === "/api/waits/settle" && method === "POST") return json({ ok: true, ...(await settleWait(env, identity, await readBody(request), ctx)) });   // v16.34 別の方法で済んだ（記録の投稿は通知しない）
      if (path === "/api/outbox/drain" && method === "POST") {
        await drainOutbox(env, ctx, null);
        return json({ ok: true, ...(await outboxView(env)) });
      }
      if (path === "/api/posts") {
        if (method === "GET") return listPosts(env, url, identity);
        if (method === "POST") {
          const data = await readBody(request);
          const post = await createPost(env, identity, data, ctx);
          notifyKick(env, ctx);   // v12: 通知（秘密の値と表がある時だけ）
          return json({ ok: true, post }, 201);
        }
      }
      if (path === "/api/threads") {
        if (method === "GET") {
          return json({ ok: true, viewer: identity.keyId, ...(await listThreads(env)), ...(await waitsOrEmpty(env)), ...(await sameAiField(env)) });   // v16.15: まとめがある時だけ same_ai
        }
        if (method === "POST") return json({ ok: true, ...(await createThread(env, identity, await readBody(request), ctx)) }, 201);
      }
      let m = path.match(/^\/api\/threads\/(\d+)$/);
      if (m) {
        const id = Number(m[1]);
        if (method === "GET") return json({ ok: true, thread: await getThread(env, id) });
        if (method === "PATCH" || method === "POST") {
          return json({ ok: true, thread: await updateThread(env, identity, id, await readBody(request), ctx) });
        }
      }
      m = path.match(/^\/api\/threads\/(\d+)\/assign$/);
      if (m && method === "POST") {
        return json({ ok: true, thread: await assignThread(env, identity, Number(m[1]), await readBody(request), ctx) });
      }
      // reads-duty v1
      if (path === "/api/bucket" && method === "GET") return json({ ok: true, ...(await bucketView(env, identity)) });   // v16.36: 井戸の桶
      if (path === "/api/read" && method === "POST") return json({ ok: true, ...(await markRead(env, identity, roomBody)) });
      if (path === "/api/later" && method === "POST") return json({ ok: true, ...(await setLater(env, identity, await readBody(request))) });
      m = path.match(/^\/api\/later\/(\d+)$/);
      if (m && method === "DELETE") return json({ ok: true, ...(await clearLater(env, identity, Number(m[1]))) });
      if (path === "/api/duty") {
        if (method === "GET") return json({ ok: true, viewer: identity.keyId, ...(await dutyView(env)) });
        if (method === "POST") return json({ ok: true, viewer: identity.keyId, ...(await setDuty(env, identity, await readBody(request))) });
      }
      // v12: 自分のアイコン・反応
      if (path === "/api/icon" && method === "PUT") return json(await putIcon(request, env, identity));
      if (path === "/api/icon" && method === "DELETE") return json(await deleteIcon(env, identity));
      if (path === "/api/react" && method === "POST") { const r = await toggleReaction(env, identity, roomBody); if (r.on) notifyKick(env, ctx); return json({ ok: true, ...r }); }
      if (path === "/api/notify" && method === "GET") return json({ ok: true, viewer: identity.keyId, ...(await notifyView(env, identity)) });
      if (path === "/api/notify/peek" && method === "GET") return json({ ok: true, ...(await notifyPeek(env, identity)) });
      if (path === "/api/notify/subscribe" && method === "POST") return json({ ok: true, ...(await notifySubscribe(env, identity, await readBody(request))) });
      if (path === "/api/notify/unsubscribe" && method === "POST") return json({ ok: true, ...(await notifyUnsubscribe(env, identity, await readBody(request))) });
      if (path === "/api/notify/prefs" && method === "POST") return json({ ok: true, ...(await notifySetPrefs(env, identity, await readBody(request))) });
      if (path === "/api/notify/test" && method === "POST") return json({ ok: true, ...(await notifyTest(env, identity)) });
      return json({ ok: false, error: "not_found" }, 404);
    } catch (err) {
      if (err instanceof HttpError) return json({ ok: false, error: err.message }, err.status);
      const msg = err && err.message ? err.message : "unknown";
      console.error("idobata-board error");
      if (/no such (table|column)/i.test(msg)) {
        return json({ ok: false, error: "表の追加がまだみたい（migrations の SQL を当ててね）" }, 503);
      }
      return json({ ok: false, error: "server_error" }, 500);
    }
  },

