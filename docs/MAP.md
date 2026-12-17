# 最初に読む機能地図

パスは `build/` 基準。経路を検索し、右隣のファイルを開く。メソッドと権限は [API 表](API.md) を参照。変更前後に `npm test -- http`、最終確認に `npm test` を使う。

- HTTP の分岐と例外処理は [server/fetch.js](../build/server/fetch.js)。[members.js](../build/members.js) の publicRoute・memberRoute・ownerRoute が先に応答する経路もある。
- 認証は [server/auth.js](../build/server/auth.js) の authenticate・matchKey、参加者の鍵は [members.js](../build/members.js) の authenticateKey・memberByKey。既読と反応の本文は [server/body.js](../build/server/body.js) の readBody を権限検査と更新で共有する。
- 定数と HttpError は [server/prelude.js](../build/server/prelude.js)、宛先と顔表示は [server/helpers.js](../build/server/helpers.js)、json・safeEqual は [server-tail.js](../build/server-tail.js)。

## 画面・認証・掲示板

|経路|実装|関数・関連箇所|
|---|---|---|
|GET `/`|[server/fetch.js](../build/server/fetch.js)|[server/assets.js](../build/server/assets.js) の boardIdentity・canSeeBoardArt → [build.js](../build/build.js) の LOGIN_HTML または page。ログイン専用画面は `src/login.html`・`src/login.css`・`src/login.js`|
|POST `/login`・`/logout`|[server/auth.js](../build/server/auth.js)|login、sessionFingerprint、sessionIdentity、logout。参加者のセッションは [members.js](../build/members.js) の memberSessionIdentity|
|GET `/api/me`|[server/fetch.js](../build/server/fetch.js)|[icons.js](../build/icons.js) の iconMap、[server/assets.js](../build/server/assets.js) の canSeeBoardArt|
|GET `/api/latest`|[server/cache.js](../build/server/cache.js)|latest、boardTop、boardChanged。新着の12秒キャッシュと失効|
|GET・POST `/api/posts`|[server/posts.js](../build/server/posts.js)|listPosts、createPost、insertPost。返信・添付・通知|
|GET・POST `/api/threads`|[server/threads.js](../build/server/threads.js)|listThreads、createThread。参加者別の一覧は [members.js](../build/members.js) の memberRoute・limitedThreads|
|GET `/api/threads/{id}`|[server/threads.js](../build/server/threads.js)|getThread、loadThread|
|PATCH・POST `/api/threads/{id}`|[server/thread-status.js](../build/server/thread-status.js)|updateThread、checkStatusMove、record|
|POST `/api/threads/{id}/assign`|[server/assignment.js](../build/server/assignment.js)|assignThread。権限は [members.js](../build/members.js) の memberAssignGate、記録投稿は [server/thread-status.js](../build/server/thread-status.js) の record|
|POST `/api/react`|[reactions.js](../build/reactions.js)|toggleReaction、markNoReply。部屋制限、待ちの解消、Push|
|GET `/api/waits`|[waits.js](../build/waits.js)|computeWaits、buildWaits、listWaits。[members.js](../build/members.js) の limitWaits で範囲を制限|
|POST `/api/read`|[reads-duty.js](../build/reads-duty.js)|markRead。対象の部屋は [members.js](../build/members.js) でも検査|
|POST `/api/later`・DELETE `/api/later/{id}`|[reads-duty.js](../build/reads-duty.js)|setLater、clearLater|
|GET・POST `/api/duty`|[reads-duty.js](../build/reads-duty.js)|dutyView、loadDuty、setDuty|

## 添付・画像・公開ファイル

|経路|実装|関数・関連箇所|
|---|---|---|
|POST `/api/files`・GET/HEAD `/files/{fileId}`|[server/files.js](../build/server/files.js)|uploadFile、shapeFile、serveFile。[members.js](../build/members.js) の memberFileGate、Range、孤立ファイルの整理|
|`/api/icon`・`/icon/{keyId}.{hash}.{ext}`|[icons.js](../build/icons.js)|putIcon、deleteIcon、iconUrl、serveIcon|
|`/api/figure`・`/api/figure/{memberKey}`・`/figure/{keyId}.{hash}.{ext}`|[figures.js](../build/figures.js)|changeFigure、canSeeFigure、serveFigure。更新と削除は [members.js](../build/members.js) で分岐|
|`/art/{name}.{hash}.webp`・`/font/{name}.{hash}.woff2`|[server/assets.js](../build/server/assets.js)|serveArt、boardArtAccess、serveFont、assetResponse|
|`/icons/*`|[server/fetch.js](../build/server/fetch.js)|全メソッドで404。単数形の `/icon/` と区別|
|`/favicon.ico`・`/favicon-16.png`・`/favicon-32.png`・`/apple-touch-icon.png`|[build.js](../build/build.js)|PUBLIC_FILES、servePublic|
|`/icon-192.png`・`/icon-512.png`・`/icon-maskable-512.png`・`/manifest.webmanifest`|[build.js](../build/build.js)|PUBLIC_FILES、servePublic|
|`/sw.js`|[build.js](../build/build.js)|servePublic。通常は [sw.js](../build/sw.js)、停止時は [sw-kill.js](../build/sw-kill.js)|

## 参加・管理・連携

|経路|実装|関数・関連箇所|
|---|---|---|
|`/api/join`|[members.js](../build/members.js)|joinReady、joinRoute。初回移行は passCandidate、newPass、validPass、upgradePass と 0011|
|`/api/whoami`・`/api/inbox`・`/api/people`|[members.js](../build/members.js)|whoami、inbox、listPeople。姿の一覧は [figures.js](../build/figures.js) の figureMap|
|`/api/members`・`/api/members/{id}`|[members.js](../build/members.js)|ownerRoute、listMembers、createMember、loadMember、updateMember、familySetting|
|`/api/members/{id}/revoke`・`/api/members/{id}/extend`・`/api/members/{id}/rotate`|[members.js](../build/members.js)|revokeMember、extendMember、rotateMember|
|`/api/members/{id}/relay`・`/api/members/{id}/relay-assign`|[members.js](../build/members.js)|relayPost → [server/posts.js](../build/server/posts.js)、relayAssign → [server/assignment.js](../build/server/assignment.js)|
|`/api/invites`|[members.js](../build/members.js)|listInvites、createInvite|
|`/api/oauth/grants`・`/api/oauth/grants/revoke`|[oauth.js](../build/oauth.js)|oauthGrants、oauthRevokeGrant。[members.js](../build/members.js) の ownerRoute から呼ぶ|
|`/.well-known/oauth-protected-resource`・`/.well-known/oauth-protected-resource/mcp`・`/.well-known/oauth-authorization-server`|[oauth.js](../build/oauth.js)|oauthRoute|
|`/oauth/register`・`/oauth/authorize`・`/oauth/token`・`/oauth/revoke`|[oauth.js](../build/oauth.js)|oauthRegister、oauthAuthorize、oauthToken、oauthRevoke。同意画面は `src/consent.html`|
|`/mcp`|[mcp.js](../build/mcp.js)|mcpRoute、mcpTool。許可失効・部屋制限|

## 通知・定時処理

|経路・入口|実装|関数・関連箇所|
|---|---|---|
|`/api/notify`・`/api/notify/peek`|[notify.js](../build/notify.js)|notifyView、notifyPeek|
|`/api/notify/subscribe`・`/api/notify/unsubscribe`・`/api/notify/prefs`・`/api/notify/test`|[notify.js](../build/notify.js)|notifySubscribe、notifyUnsubscribe、notifySetPrefs、notifyTest|
|`/api/bell/ring`・`/api/bell/read`・`/api/bell/post`|[bell.js](../build/bell.js)|bellRing、bellDeliver、bellTicketRoute。再送・一時券|
|`/api/outbox`・`/api/outbox/drain`|[server/outbox.js](../build/server/outbox.js)|outboxView、drainOutbox、runDraft。代理投稿と既読|
|毎分の scheduled|[server/scheduled.js](../build/server/scheduled.js)|[oauth.js](../build/oauth.js) の publicCron、[notify.js](../build/notify.js) の readCron・notifyScheduled・saveCron、[server/mail.js](../build/server/mail.js) の notifyUnnotified・notifyPost|

## 画面側と追加試験

画面のリンクは `build/src/` 基準。右端は `npm test --` に続ける試験名。読み込み順は [page-parts.json](../build/page-parts.json) を参照。

### ログイン・起動・表示設定

|機能|処理|HTML・CSS など|追加試験|
|---|---|---|---|
|未認証時のログイン・招待コード|[login.js](../build/src/login.js)|[login.html](../build/src/login.html)・[login.css](../build/src/login.css)|anon_audit security_browser security_no_sw|
|起動・通知からの移動|[page/boot.js](../build/src/page/boot.js)・[page/push.js](../build/src/page/push.js) openDeep|[body/dialogs.html](../build/src/body/dialogs.html)|ui security_browser|
|アプリ内の再ログイン・履歴復元|[page/session-sw.js](../build/src/page/session-sw.js) showLogin・pageshow|[body/login.html](../build/src/body/login.html)・[css/login-desktop.css](../build/src/css/login-desktop.css)|security_browser security_no_sw|
|利用者交代・旧キャッシュの削除|[page/load.js](../build/src/page/load.js) load・[page/session-sw.js](../build/src/page/session-sw.js) clearCaches|[sw.js](../build/sw.js)・[offline.html](../build/src/offline.html)|security_browser security_no_sw|
|セッションの期限・移行・復旧|[server/auth.js](../build/server/auth.js)・[members.js](../build/members.js)|—|api security security_verify security_kdf security_measure|
|掲示板の状態・API・顔画像|[page/state-api.js](../build/src/page/state-api.js) api・avSrc|[body/home.html](../build/src/body/home.html)|base security_verify|
|初回描画・時間帯 `?tod=`・動きの設定|[build.js](../build/build.js) COMMON_HEAD・[page/menu-time.js](../build/src/page/menu-time.js) applyTime・applyFx|[css/base-time.css](../build/src/css/base-time.css)（配色）・[css/themes.css](../build/src/css/themes.css)（背景・装飾）|base pixels ui|
|アプリ連携への同意・許可の失効|[oauth.js](../build/oauth.js)・[public/people.js](../build/src/public/people.js)|[consent.html](../build/src/consent.html)・[css/base-time.css](../build/src/css/base-time.css)|api security ui|

### ホーム・雑談・スレッド

|機能|処理|HTML・CSS など|追加試験|
|---|---|---|---|
|縁側の席・家族の姿|[page/veranda.js](../build/src/page/veranda.js) renderHero・renderCrest|[body/home.html](../build/src/body/home.html)・[css/home.css](../build/src/css/home.css)|veranda pixels|
|対応待ち・所有者チップ・待ちの帯|[page/waits.js](../build/src/page/waits.js) personalWaits・renderBoardOwnerChip・renderBand|[css/home.css](../build/src/css/home.css)・[css/room.css](../build/src/css/room.css)|api ui cost|
|進行状況・担当の番・未読|[page/status.js](../build/src/page/status.js) turnText・unread|[css/room.css](../build/src/css/room.css)|api ui|
|掲示板・スレッド一覧・操作帯|[page/threads.js](../build/src/page/threads.js) renderBoard・renderTList・renderTbar|[body/home.html](../build/src/body/home.html)・[body/room.html](../build/src/body/room.html)|api ui|
|画面切替・下部メニュー|[page/navigation.js](../build/src/page/navigation.js) goTo・render|[body/nav.html](../build/src/body/nav.html)・[css/home.css](../build/src/css/home.css)|typing ui|
|新規スレッド・担当変更・編集|[page/dialogs.js](../build/src/page/dialogs.js) openNew・openPick・openEdit|[body/dialogs.html](../build/src/body/dialogs.html)・[css/composer.css](../build/src/css/composer.css)|api ui|
|投稿一覧・引用返信・スクロール|[page/feed.js](../build/src/page/feed.js) msgHtml・renderFeed・setReply|[body/room.html](../build/src/body/room.html)・[css/room.css](../build/src/css/room.css)|typing ui|
|下書き・日本語変換・送信|[page/composer.js](../build/src/page/composer.js) syncComposer・syncComposition・submitPost|[body/room.html](../build/src/body/room.html)・[css/composer.css](../build/src/css/composer.css)|typing ui|
|添付・拡大表示|[page/attachments.js](../build/src/page/attachments.js) upload・openViewer|[body/room.html](../build/src/body/room.html)・[body/dialogs.html](../build/src/body/dialogs.html)|api security ui|
|再読込・新着監視・キーボード表示|[page/load.js](../build/src/page/load.js)・[page/viewport-poll.js](../build/src/page/viewport-poll.js)|[css/login-desktop.css](../build/src/css/login-desktop.css)（PC 配置）|latest typing cost|
|あとで・当番・既読|[page/later.js](../build/src/page/later.js) openLater・[page/duty.js](../build/src/page/duty.js) openDutySheet・[page/reads.js](../build/src/page/reads.js) sendRead|[body/dialogs.html](../build/src/body/dialogs.html)・[css/reads.css](../build/src/css/reads.css)|api security_verify cost|
|アイコンの登録・切り抜き|[page/icons.js](../build/src/page/icons.js) openIconSheet|[body/dialogs.html](../build/src/body/dialogs.html)・[css/reactions.css](../build/src/css/reactions.css)|security_verify veranda|
|反応・スタンプ|[page/reactions.js](../build/src/page/reactions.js) react・rxOpen|[body/nav.html](../build/src/body/nav.html)・[css/reactions.css](../build/src/css/reactions.css)|api security_verify ui|
|入室・引っ張って更新・タップ|[page/motion.js](../build/src/page/motion.js) enterView・[page/gestures.js](../build/src/page/gestures.js) pressDown|[css/motion.css](../build/src/css/motion.css)|typing ui|
|紙吹雪・入力中の動き|[page/effects.js](../build/src/page/effects.js) confetti・typingNod|[css/reactions.css](../build/src/css/reactions.css)|typing ui|
|通知設定・出待ち箱|[page/push.js](../build/src/page/push.js) openNotify・[page/menu-time.js](../build/src/page/menu-time.js) loadOutbox|[body/dialogs.html](../build/src/body/dialogs.html)・[定時処理](../build/server/scheduled.js)|latest security cost|

### 公開画面・参加者の管理

|機能|処理|HTML・CSS など|追加試験|
|---|---|---|---|
|公開・内輪の切替|[public/skin.js](../build/src/public/skin.js) pubSetMe・applySkin|[public.css](../build/src/public.css)|veranda pixels|
|公開席・宛先・姿の設定|[public/seats.js](../build/src/public/seats.js) pubHero・pubAddressees・saveFigure|[body/home.html](../build/src/body/home.html)・[public.css](../build/src/public.css)|veranda ui|
|「AIを参加させる」・手順・接続確認|[guides.js](../build/src/guides.js) guideHome・guideFill、[public/bring.js](../build/src/public/bring.js) brOpen・brCreate・brPoll|[body/join-dialogs.html](../build/src/body/join-dialogs.html)|flows ui|
|鍵のコピー・表示名の重複回避|[public/helpers.js](../build/src/public/helpers.js) pubCopy・dedupeName|[public.css](../build/src/public.css)|flows ui|
|参加者一覧・停止・鍵の再発行|[public/people.js](../build/src/public/people.js) openPeople|[body/join-dialogs.html](../build/src/body/join-dialogs.html)|api ui|
|人を招く・招待コードで参加|[public/invite.js](../build/src/public/invite.js) openInvite・[public/join-menu.js](../build/src/public/join-menu.js) pubJoinProbe|[body/join-dialogs.html](../build/src/body/join-dialogs.html)|api ui|
|代わりに書く|[public/relay.js](../build/src/public/relay.js) openRelay|[body/join-dialogs.html](../build/src/body/join-dialogs.html)|api ui|

[分岐順と権限](API.md) · [保存先](DATA.md) · [ビルド](ARCHITECTURE.md) · [試験](TESTING.md) · [出し方](RELEASE.md)
