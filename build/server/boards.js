// Only static assets, the positive migration probe and bounded per-board caches
// survive a request. Authentication always runs again, including for warm reads.
const assetCache = new Map();
const migrated = new WeakSet();
const boardCaches = new Map();
function boardCache(id) {
  if (!boardCaches.has(id)) {
    if (boardCaches.size >= 128) boardCaches.delete(boardCaches.keys().next().value);
    boardCaches.set(id, { boardVersion: 0, memory: new Map(), iconRecent: new Map(), mcpCounts: new Map() });
  }
  return boardCaches.get(id);
}
export default {
  fetch(request, bindings, ctx) { return boardRuntime(bindings).fetch(request, ctx); },
  scheduled(event, bindings, ctx) { return boardRuntime(bindings).scheduled(event, ctx); },
};

// Request-local closure. A board may only be selected once, from a server
// credential row (or the scheduled work queue). No request field selects it.
function boardRuntime(bindings) {
const siteDB = bindings.DB;
let boardId = 1, memoStore = boardCache(1), multi = true, accountId;
async function checkMigration() {
  if (migrated.has(siteDB)) return;
  try {
    multi = !!await siteDB.prepare("SELECT id FROM boards WHERE id = 1").first();
    if (multi) migrated.add(siteDB);
  } catch (err) {
    if (!isMissing(err)) throw err;
    multi = false;
  }
}

// @table is a filtered relation, including inside joins and subqueries.
// @scope guards mutations. @col and @val pair the INSERT column and each
// tuple. Only a validated D1 integer is interpolated. User values stay bound.
function boardSQL(sql) {
  return sql.replace(/@(\w+)/g, (_, token) => {
    if (token === "scope") return multi ? "board_id = " + boardId : "1";
    if (token === "pScope") return multi ? "p.board_id = " + boardId : "1";
    if (token === "col") return multi ? "board_id," : "";
    if (token === "val") return multi ? boardId + "," : "";
    if (!multi) return token;
    const fields = token === "post_reactions" || token === "files" ? "rowid, *" : "*";
    return "(SELECT " + fields + " FROM " + token + " WHERE board_id = " + boardId + ")";
  });
}
const env = { ...bindings, DB: {
  prepare(sql) {
    // Unscoped operations must be spelled out using siteDB. Global client
    // registration and the shared login bucket carry no board content.
    if (!sql.includes("@") && !/\b(login_failures|oauth_clients)\b/.test(sql)) throw new Error("Board scope required");
    return siteDB.prepare(boardSQL(sql));
  },
  batch(stmts) { return siteDB.batch(stmts); },
} };
async function selectBoard(id, board) {
  id ??= 1;
  if (id === boardId) return;
  if (boardId !== 1 || !multi || !Number.isSafeInteger(id) || id < 2) fail(403, "利用できない掲示板だよ");
  board ||= await siteDB.prepare("SELECT * FROM boards WHERE id = ?").bind(id).first();
  if (!board || board.id !== id || board.owner_kind !== "account") fail(403, "利用できない掲示板だよ");
  boardId = id;
  memoStore = boardCache(id);
  CACHE_ROOT += "b" + id + "/";
  accountId = board.owner_id;
  OWNER_KEY = "u" + id;
  const owner = { keyId: OWNER_KEY, author: board.name, mark: memberMark(board.name), ai: false, color: "#2563eb" };
  IDENTITIES = [owner];
  AUTHORS = [owner.author];
  BY_KEY_ID = Object.assign(Object.create(null), { [OWNER_KEY]: owner });
  EXTERNALS = [];
  ASSIGNEES = [{ ...owner, external: false, icon: false }];
  ASSIGNEE = Object.assign(Object.create(null), { [OWNER_KEY]: ASSIGNEES[0] });
  RELAY_HUB = null;
  STATUS.asking = "持ち主待ち";
  if (bindings.FILES) {
    env.FILES = {};
    for (const op of ["put", "get", "getWithMetadata", "delete"]) {
      env.FILES[op] = (key, ...args) => bindings.FILES[op]("b" + id + ":" + key, ...args);
    }
  }
}
function boardText(s) {
  return boardId === 1 ? s : s.replaceAll("オーナー", "持ち主").replaceAll("つなぎ役", "中継役")
    .replaceAll("みまわり役", "担当者").replaceAll("codex か soudan", "外部の担当者");
}

