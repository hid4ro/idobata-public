
return {
  async fetch(request, ctx) {
    const path = new URL(request.url).pathname;
    const credentials = request.headers.has("authorization") || request.headers.has("x-board-key") || getCookie(request, SESSION_COOKIE);
    try {
      // Keep the anonymous entry and cached public latest free of extra queries.
      if (path === "/api/latest" && request.method === "GET" && !credentials) {
        try { return await latest(env); }
        catch (err) {
          if (!isMissing(err)) throw err;
          multi = false;
          return await latest(env);
        }
      }
      if (path === "/" && request.method === "GET" && !credentials) return landing(env);
      if (credentials || path.startsWith("/api/") || path.startsWith("/oauth/") || ["/login","/signup","/mcp"].includes(path)) await checkMigration();
      return await handler.fetch(request, env, ctx);
    } catch (err) {
      if (err instanceof HttpError) return json({ ok: false, error: err.message }, err.status);
      return json({ ok: false, error: "server_error" }, 500);
    }
  },
  async scheduled(event, ctx) {
    await checkMigration();
    return handler.scheduled(event, env, ctx);
  },
  async deliver(row) {
    await selectBoard(row.board_id);
    return bellDeliver(env, row.id);
  },
  async push(id) {
    await selectBoard(id);
    const result = await notifyRun(env, Date.now());
    if (result.retryAt) await schedulePush(result.retryAt);
    // A subscription may have been removed by the push service itself.
    await siteDB.prepare("DELETE FROM board_jobs WHERE board_id=? AND NOT EXISTS (SELECT 1 FROM push_subscriptions WHERE board_id=?)").bind(id,id).run();
  },
};
}
