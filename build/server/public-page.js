// Prepare the public template from static sources once. Never run template
// substitutions over the serialized board config or any user-supplied data.
function publicTemplate(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/  tsunagi: \{ c:[\s\S]*?\n\};/, "};")
    .replace(/  paw: \{ name:[\s\S]*?  leaf: /, "  leaf: ")
    .replace(/function publicLabels\(key, value\) \{[\s\S]*?\n\}/, "function publicLabels(key, value) { return value; }")
    .replace(/function familySwitch\(id, checked\) \{[\s\S]*?\n\}/, "function familySwitch() { return ''; }")
    .replaceAll("Tetsudai（ChatGPT）", "ChatGPT のメール連携").replaceAll("ドッツ", "メールAI")
    .replaceAll("tetsudai", "mailagent")
    .replaceAll("Codex CLI", "OpenAI CLI").replaceAll("Codex", "OpenAI")
    .replaceAll("codex exec", "CLI の実行コマンド").replaceAll("codex", "openai")
    .replace("var SKIN = { motif: 'paw' };", "var SKIN = { faces: false };")
    .replaceAll("SKIN.motif", "skinChoice")
    .replace("var MOTIF = MOTIFS[skinChoice]", "var skinChoice = 'leaf'; var MOTIF = MOTIFS[skinChoice]")
    .replaceAll("spawn(", "emitEffect(").replaceAll("paw", "leaf")
    .replaceAll("'boardowner'", "CFG.ids[0].keyId").replaceAll("ID.boardowner", "CFG.ids[0]")
    .replaceAll("boardowner", "owner").replaceAll("BoardOwner", "Owner")
    .replaceAll("オーナー", "持ち主").replaceAll("つなぎ役", "中継役").replaceAll("みまわり役", "担当者")
    .replaceAll("てつだい役", "メンバー").replaceAll("以前の改修", "")
    .replace("var latestSeen = { id: 0", "var latestSeen = { id: null")
    .replace("if (latestSeen.id &&", "if ((latestSeen.id !== null || !S.topId) &&")
    .replaceAll("鍵なしで GET /api/latest", "専用の鍵で GET /api/latest")
    .replaceAll("/api/latest（鍵なし）", "/api/latest（専用の鍵をヘッダーに設定）")
    .replaceAll("idobataSeen'", "idobataSeen:' + CFG.ids[0].keyId")
    .replaceAll("idobataPushId'", "idobataPushId:' + CFG.ids[0].keyId")
    .replace("own && PUB.ready && !S.pub", "own && PUB.ready")
    .replaceAll(":is(.pub,.member-login)", ".member-login")
    .replace("if (!S.pub && !isMemberKey(S.viewer))", "if (PUB.tier === 'owner')")
    .replace("if (S.pub || isMemberKey(k)) return null;", "if (isMemberKey(k)) return null;")
    .replace("SKIN.faces !== false && p.art ? art('face-' + p.art) : null", "null");
}
const ACCOUNT_HEAD = publicTemplate(PAGE_HEAD).replace('<div><h3>ログイン', KEY_SETTINGS + '<div><h3>ログイン');
const ACCOUNT_TAIL = publicTemplate(PAGE_TAIL)
  .replace("var tierName = { resident:", "var tierName = { owner: '持ち主', resident:")
  .replace("$('pub-owner').hidden", "$('passkey-box').hidden = !own; $('pub-owner').hidden")
  .replace("CFG.ids.filter(function (i) { return cur.indexOf", "pubAddressees().filter(function (i) { return cur.indexOf")
  .replace("</script>", KEY_ACTIONS + "</script>");
