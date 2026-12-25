  // Optional once EMAIL/NOTIFY_FROM/NOTIFY_TO are configured. This also covers
  // posts written directly to D1, which never pass through fetch().
  async scheduled(event, env, ctx) {
    ctx.waitUntil((async () => {
      try {
        await drainOutbox(env, ctx, event);
      } catch (err) {
        console.error("idobata-board outbox failed", err && err.message ? err.message : "unknown");
      }
      try { await publicCron(env, event); } catch (err) { console.error("idobata-board public cron failed", err && err.message ? err.message : "unknown"); }   // v14: bell retries (only with BELL_SECRET) / hourly OAuth sweep
      if (multi && new Date(event.scheduledTime || Date.now()).getUTCMinutes() % 10 === 4)
        await siteDB.prepare(`DELETE FROM passkey_challenges WHERE expires_at <= ${NOW}`).run();
      if (multi && notifySecrets(env)) {
        try { await runPushJob(); }
        catch { console.error("idobata-board scheduled push failed"); }
      }
      const prev = await readCron(env);
      const mail = await notifyUnnotified(env, 8, prev.mail);
      if (new Date(event.scheduledTime || Date.now()).getUTCMinutes() === 0) await sweepLaters(env);   // reads-duty: 過ぎた「あとで」の片付け
      let push = prev.push;
      try { push = await notifyScheduled(env, Date.now(), prev.push); }
      catch (err) { console.error("idobata-board notify failed", err && err.message ? err.message : "unknown"); }
      if (push !== prev.push || mail !== prev.mail) await saveCron(env, { push, mail }, prev);
      // 投稿されなかった添付の片付けは10分に1回（毎分だと D1 と KV を無駄に叩くので）
      // v16.31（A 案）: 掲示板1の最新番号の KV は2分に1回、D1 と突き合わせて違う時だけ書く（掲示板2以降は KV を使わない）。
      if (new Date(event.scheduledTime || Date.now()).getUTCMinutes() % 2 === 0) {
        try { await refreshLatestMarker(env); } catch (err) { console.error("idobata-board latest marker refresh failed", err && err.message ? err.message : "unknown"); }
      }
      // v16.52: 読み取りの写し（readsnap.js）は1時間に1回、17分に（掲示板1だけ。変わった時だけ KV へ書く）
      if (new Date(event.scheduledTime || Date.now()).getUTCMinutes() === 17) {
        try { await refreshReadSnap(env); } catch (err) { console.error("idobata-board read snapshot failed", err && err.message ? err.message : "unknown"); }
      }
      if (new Date(event.scheduledTime || Date.now()).getUTCMinutes() % 10 === 5) {
        try { await sweepOrphanFiles(env); } catch (err) { console.error("idobata-board file sweep failed", err && err.message ? err.message : "unknown"); }
      }
    })());
  },
};

