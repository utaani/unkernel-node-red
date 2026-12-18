# Node-RED on unkernel

[English](README.md)

[ブラウザでデモを開く](https://utaani.github.io/unkernel-node-red/)

<img alt="image" src="ss-ja.png?raw=true" />

[unkernel](https://github.com/pithings/unkernel) を使って、[Node-RED](https://github.com/node-red/node-red) をブラウザ内で起動するデモです。GitHub Pages が配信するファイルを読み込むと、空の Node-RED エディターが開きます。Node-RED は閲覧者のブラウザ内で動作し、サーバーを用意せずに Node-RED を試せます。

つくった経緯： [unkernelでNode-REDを動かす](https://qiita.com/utaani/items/79ca3be5d833e2695c62)

## 試し方

1. WebAssembly JSPI に対応するブラウザでデモを開きます。Chromium 156 で動作を確認しています。デスクトップ版の Chrome と Edge は 137 以降、Firefox は 153 以降、Safari は 27 以降で JSPI に対応しています。JSPI が利用できない環境では起動できません。 [ブラウザごとの JSPI 対応状況](https://web-platform-dx.github.io/web-features-explorer/features/wasm-jspi/)
2. 起動が終わると、Node-REDのフローエディタが表示されます。初回の配信量は約 67.6 MiB で、起動は約 1〜2 分でした。
3. たとえば Inject ノードと Debug ノードをつなぎ、デプロイしてから Inject のボタンを押すと、Debug 欄にメッセージが出ます。

編集内容はそのタブの試用環境に保存されます。デモのページ全体を再読み込みすると初期状態に戻るので、残したいフローは Node-RED のメニューから JSON にエクスポートしてください。インストール済みのノードや設定も保存するには、「操作」→「Node-RED 環境のバックアップ・リストア…」→「バックアップ」を選んでください。

## 高速起動

初回は、空の Node-RED が起動した状態をブラウザに保存します。次回からは、同じブラウザプロファイルでページを開くと、保存済みの初期状態から自動で起動します。対応する初期状態がない場合は、新たに作成します。

Wisp リレーを指定せずに `?tailnet=端末名` で開く場合も、高速起動を利用できます。初期状態は端末名ごとに保存されるので、異なる端末名なら別ウインドウで同時に高速起動できます。`?wisp=` を指定した場合は通常起動です。

初期状態を使わずに起動するには `?fresh=1`、配布イメージも取得し直すには `?fresh=all` を使います。URL の例は「操作 → ヘルプ」で確認できます。

保存中はメモリの保存、ディスクの保存、保存状態からの起動確認が順に表示されます。「高速起動用の初期状態を保存しました」と出るまでタブを開いておいてください。 `fresh=all` で高速起動を利用できる構成を起動すると、保存用の初期状態も作り直します。起動に失敗すると、配布ファイルを取り直して再試行します。高速起動の対象構成では、復旧時に初期状態を作り直し、そこから起動できることを確認します。次回は同じ URL で保存済みの初期状態を使えます。

なお、高速起動で保存されるのは、空の Node-RED が起動した時点の unkernel 仮想サーバーの初期状態です。Node-RED のフロー、設定、追加ノードを残すには、後述の「操作 → Node-RED 環境のバックアップ・リストア… → バックアップ」を使ってください。

## 仕組み

- Web Worker で [unkernel `v0.3.0-261211-8c60aa6`](https://github.com/pithings/unkernel/releases/tag/v0.3.0-261211-8c60aa6) を起動し、`alpine-8c60aa6.erofs` を Alpine のルートに使います。圧縮した ext4 イメージから Node-RED 5.0.10 と Node.js 24.22.3 を読み込みます。
- 起動ページがゲストの Web Worker を保持し、Node-RED のエディターは同じページ内の iframe で開きます。これにより、ゲストを動かしている親ページを開いたまま、エディターに専用の URL を持たせられます。エディターはその URL を基準に、JavaScript、CSS、フロー API を相対パスで読み込みます。
- Service Worker は `editor/<セッションID>/` 以下の HTTP リクエストを起動元のタブへ渡し、親ページが unkernel の `vm.fetch()` でゲストの Node-RED に届けます。ライブ通知は、ゲスト内の WebSocket から HTTP ポーリングでエディターに届けます。
- 「操作」メニューの「エディターを再読み込み」は、iframe 内のエディターだけを再読み込みします。ゲストは動き続け、デプロイ済みのフローや追加済みのノードが残ります。未デプロイの編集は先にデプロイするかエクスポートしてください。
- このリポジトリのルートは静的サイトの配信物です。ローカルで試す場合は、チェックアウトしたディレクトリで `python3 -m http.server 18883 --bind 127.0.0.1` を実行し、`http://127.0.0.1:18883/` を開きます。GitHub Pages では HTTPS で配信しています。

## エディター上部のツールバー

左上の「操作 ▾」を開くと、「unkernel」には「ターミナル」「ゲストをファイルに保存…」「ファイルからゲストを復元…」「Tailscale 設定…」があります。「Node-RED」には「ダッシュボードを開く」「ノードのページを開く…」「エディターを再読み込み」「Node-RED 環境のバックアップ・リストア…」があります。ツールバーには unkernel と Node-RED のバージョン、Wisp の設定状態も表示されます。

![操作メニューの unkernel 欄に「ゲストをファイルに保存…」と「ファイルからゲストを復元…」が並ぶ画面](actions-menu-guest-ja.png)

### ターミナル

「操作 → ターミナル」でエディターの下にシェルが開きます。パネル上端のハンドルをドラッグすると高さを変えられます。「別ウインドウで開く」を押すと、同じゲストにもう1つシェルが開きます。すでに別ウインドウが開いている場合は、そのウインドウに切り替わります。

### Tailscale 設定

「操作」→「Tailscale 設定…」を選ぶと、ブラウザ内のゲストを自分の tailnet に接続できます。端末名を入力して「接続して再起動」を押し、再起動後に「操作」→「Tailscale 設定…」を開き直し、初回は表示されたリンクからログインしてください。接続すると、設定画面でゲストの IP アドレスと DNS 名を確認できます。

登録情報はブラウザに保存されます。同じブラウザプロファイルで同じ端末名を選ぶと、次回もその登録を再利用できます。複数のタブを同時に接続するには、タブごとに異なる端末名を指定してください。

tailnet 内の通信に Wisp リレーは不要です。利用可能な Exit Node を選ぶと、ゲストのインターネット向け通信も経由できます。Exit Node の変更に再起動は不要です。「Exit Node 経由の npm 接続を確認」で、パレットからノードを追加するための npm レジストリ接続を確認できます。

「接続して再起動」や「切断して再起動」を使う前に、残したいフローや追加ノードをバックアップしてください。

#### tailnet 内の別端末からエディターを開く

Tailscale に接続すると、同じ tailnet 内の別端末から、ゲストの Tailscale IP アドレスを使って Node-RED のフローエディターを開けます。

1. Node-RED を起動したブラウザで「操作 → Tailscale 設定…」を開き、「エディターへの直接アクセスを許可」を押します。
2. 別端末のブラウザで、設定画面に表示された `http://<ゲストの Tailscale IP>:1880/` を開きます。
3. 認証画面で、ユーザー名 `editor` と、設定画面に表示されたパスワードを入力します。

<img alt="直接アクセスを許可したあとの Tailscale 設定画面" src="tailnet-editor-ja.png?raw=true" />

直接アクセスは既定でオフです。使い終わったら「エディターへの直接アクセスを停止」を押してください。パスワードは許可するたびに生成され、アクセスの停止やゲストの再起動で無効になります。

### ダッシュボードを開く

Node-REDにカスタムノード [FlowFuse Dashboard](https://dashboard.flowfuse.com/)を導入した際、「操作」→「ダッシュボードを開く」を選ぶと、新しいタブにダッシュボードアプリを開きます。

### ノードのページを開く…

「操作」→「ノードのページを開く…」を選び、ノードに設定したパスを入力すると、現在のゲストのページが別タブで開きます。手順とパスの例は「ノード固有のページを開く」を参照してください。

### エディターを再読み込み

ブラウザのリロードボタンを押すと、再度、ゲストOSの再ダウンロードから始まるため、Node-REDのフローや導入したカスタムノードなどが初期化されてしまいます。Node-REDのフローエディタに不具合が出たときなどに、「エディターを再読み込み」ボタンで、フローエディタのフレームのみ再読み込みできます。

### Node-RED 環境のバックアップ・リストア

ゲストOS上で大きなフローを開発したり、ダッシュボードのような巨大なカスタムノードを導入した状態を、ローカルPCにバックアップできる機能です。「操作」→「Node-RED 環境のバックアップ・リストア…」を開き、「バックアップ」を押すと、ゲストOSの /data/user ディレクトリをtar.gzにアーカイブしたのち、ローカルPCにダウンロードできます。（アーカイブの作成には時間がかかりますので、「バックアップを保存しました」表示がでるまでお待ちください）同じ画面の「リストア」は、バックアップしたアーカイブを使ってゲストOSにリストアする機能です。リストア後、ゲストOSは再起動しますので、少し時間がかかります。

### ゲスト環境をファイルに保存・復元する

Alpine イメージ、対応する unkernel、ゲストの書き込みディスクを `.ukguest` ファイルにまとめて保存できます。復元すると、保存時の構成でゲストが起動し、デプロイ済みのフロー、追加ノード、ディスクに保存したファイルが戻ります。実行中のプロセスや未デプロイの編集は保存対象外です。

1. フローをデプロイし、**「操作」→「ゲストをファイルに保存…」**を選びます。書き出しの際に現在のゲストは停止します。
2. **「操作」→「ファイルからゲストを復元…」**で `.ukguest` を選び、保存日時、CPU 数、ネットワーク設定などを確認します。最初から復元したい場合は、URL に `?guestRestore=1` を付けて開くと、空のゲストの起動を省けます。

   ![「保存したゲストを確認」画面に CPU 数やネットワーク設定を表示](guest-archive-review-ja.png)

3. 必要に応じて Wisp リレーの URL や Tailscale の端末名を変更し、**「このゲストを復元」**を選びます。Tailscale の端末登録はブラウザ側に残り、同じブラウザプロファイル・同じサイトで再利用できます。

復元はブラウザ内で行われ、保存ファイルはアップロードされません。

### 起動オプション

通常は公開ページの URL をそのまま開くだけで起動します。設定を変えたいときは、URL の末尾に起動オプションを付けて開きます。たとえば、2 CPU を指定するには [`https://utaani.github.io/unkernel-node-red/?cpus=2`](https://utaani.github.io/unkernel-node-red/?cpus=2) を開きます。最初のオプションは `?`、2つ目以降は `&` でつなぎます（例 `?cpus=2&fresh=1`）。

- `?wisp=<URL>` で、外向き通信に使う Wisp リレーを指定します。
- `?tailnet=端末名` で、このタブの Tailscale 端末名を指定します。
- `?fresh=1` で空のゲストを起動します。`?fresh=all` ではカーネルと配布イメージも取得し直します。
- `?cpus=2` を指定すると、対応するブラウザ環境でゲストを2 CPUで起動できます。処理を並行して実行できるため、起動やノードの導入が速くなったり、フローを動かしながらターミナルで作業しやすくなったりする場合があります。既定値は1 CPUです。実際の CPU 数はツールバーで確認できます。

詳細とコピーできる URL の例は「操作 → ヘルプ…」でも確認できます。Node-RED の起動中も開けます。

### ゲストにファイルをアップロード

「操作 → ターミナル → 別ウインドウで開く」で開いたウインドウに、PC 上のファイルをドラッグ＆ドロップします。上限は1ファイルあたり 16 MiB です。ファイルはゲストの `~/Downloads/drop.YYYYMMDDhhmmss/` に保存されます。日時は UTC で、フォルダ名が重複した場合は末尾に連番が付きます。

ターミナルの別ウインドウに表示されるフルパスは、Node-RED の「ファイル読み込み」ノードで指定できます。ドロップしたファイルは `/data/user` の外に保存されるため、Node-RED のバックアップ対象外です。

## Wisp リレーを使ってゲストからインターネット接続

デモは通常、オフラインで起動します。起動 URL の `?wisp=` にリレーの URL を指定すると、ゲストからリレー経由で外部へ接続できます。Node-RED の HTTP Request ノードで外部 API を呼び出したり、「パレットの管理」から npm レジストリのノードを追加したりできます。利用できる接続先はリレーの設定に従います。 [Wisp の仕様とリレー実装一覧](https://github.com/MercuryWorkshop/wisp-protocol)

### 1. ブラウザが稼働しているホスト OS で Wisp リレーを起動する

ブラウザが稼働しているホスト OS で、Node.js と npm が使える端末を開きます。Windows の PowerShell では次のコマンドで Wisp リレーを起動します。macOS や Linux では `npx.cmd` を `npx` に置き換えてください。 [wisp-js の公式ドキュメント](https://github.com/MercuryWorkshop/wisp-js#server-cli)

```powershell
npx.cmd --yes --package=@mercuryworkshop/wisp-js@0.5.3 wisp-js-server --host 127.0.0.1 --port 18887
```

### 2. リレーの URL を指定してデモを開く

リレーを起動したまま、同じホストのブラウザで次の URL を開きます。

<https://utaani.github.io/unkernel-node-red/?wisp=ws%3A%2F%2F127.0.0.1%3A18887%2F>

この URL は `ws://127.0.0.1:18887/` を URL エンコードして `?wisp=` に渡しています。ポートや接続先を変えた場合は引数も更新してください。`ws://` はループバックの接続先で使えます。別のホストにあるリレーには `wss://` を指定します。

接続を試すには、Inject、HTTP Request、Debug の順にノードをつなぎ、HTTP Request に外部サービスの HTTPS URL を設定します。デプロイ後に Inject を押すと、Debug 欄で応答を確認できます。リレーは起動した端末で `Ctrl+C` を押すと停止します。

なお、Wisp 経由の npm ダウンロードでタイムアウトが発生したため、Wisp を指定したセッションでは npm の同時接続数を接続先ごとに標準の 15 から 4 に絞っています。

## カスタムノードと設定

- **Wisp を指定した場合**は、「パレットの管理」で npm パッケージを検索して追加できます。
- **Wisp を指定しない場合**は、「パレットの管理」から npm パッケージ（`.tgz`）をアップロードします。依存関係がある場合は、必要なパッケージを同梱するか、間接依存も含めて依存される側から先に導入します。

追加したノードは、デモのページ全体を再読み込みすると消えます。

同梱した [settings.js](settings.js) ではウェルカムツアーとテレメトリー（更新通知）機能を無効にしています。このファイルの設定を変更する場合は、ゲストイメージの再ビルドが必要です。

## HTTP In ノードを試す
HTTP In ノードを `GET /test` に設定し、テンプレートノードなどで応答本文を作って HTTP Response ノードにつなぎ、デプロイします。

ゲスト内の `http://localhost:1880/api/test` は、そのゲストで動く Node-RED を指します。エディターと同じブラウザからは、エディターの URL を基準にした `api/test` を呼ぶと、同じ Service Worker 経由で HTTP In ノードに届きます。デプロイ後に、デモのトップページの開発者コンソールで次を実行できます。

```js
const editor = document.querySelector('iframe');
const response = await fetch(new URL('api/test', editor.src));
console.log(response.status, await response.text());
```

GitHub Pages のプロジェクト URL 直下にある `/api/test` は静的配信先へのリクエストになります。別端末や外部サービスから Webhook として呼ぶには、外部のリクエストを受け付ける実行環境が必要です。

## ダッシュボードを試す

1. Wisp を指定してデモを起動し、「パレットの管理」から `@flowfuse/node-red-dashboard`（FlowFuse Dashboard 2）を追加します。
2. Inject ノードを Dashboard の `text` ノードにつなぎます。`text` のページとグループを設定し、ダッシュボードのベースパスを `/dashboard` にし、設定の **Allow App Installation** をオンにしてデプロイします。
3. 「操作」→「ダッシュボードを開く」を選ぶと、同じゲストのダッシュボードが別タブで開きます。デモ本体を開いたまま Inject を押し、表示が更新されることを確認できます。

![Dashboard 2 の設定で Allow App Installation をオンにした画面](dashboard-config.png)

FlowFuse Dashboard 2 v1.37.0 では、この設定がオフだと同じオリジンの Service Worker の登録が解除され、ダッシュボードのタブを閉じたあとにエディターが 404 になることがあります。Windows では、オンにするとこの現象を回避できることを確認しました。すでにエディターが 404 の場合は、「操作」→「エディターを再読み込み」を選ぶと、現在のゲストセッションに再接続できます。

Windows で Node.js 版の Wisp リレーを使ったテストでは、「ノードを追加」を1回押してから FlowFuse Dashboard 2 がパレットに表示されるまで、約5分10秒かかりました。導入時間は、ネットワークやリレーの状況に加え、ブラウザ内の unkernel ゲストが使える CPU やメモリにも左右される可能性があります。

このデモの「パレットの管理」では、インストール要求の応答を最大2分待ちます。画面側の待ち時間が切れた後も、ゲスト内の npm はインストールを続けることがあります。追加ボタンは1回だけ押し、イベントログかパレットに結果が出るまでお待ちください。

「操作」メニューの「ダッシュボードを開く」は、現在のセッションの `editor/<セッションID>/api/dashboard/` を開きます。別のベースパスを使う場合は、「ノードのページを開く…」にそのパスを入力してください。Dashboard 2 のサイドバーにある「ダッシュボードを開く」は、セッション ID を含まない URL を開くため、このデモでは GitHub Pages の 404 になります。

<img width="1282" height="929" alt="image" src="dashboard-sample.png?raw=true" /><br>
（上のダッシュボードは、Edgeブラウザの画面分割機能をつかって表示しています）

## ノード固有のページを開く

Worldmap など、独自のパスでページを提供するノードは、操作メニューから開けます。

1. ノードをフローに配置し、ページのパスを設定してデプロイします。
2. **「操作」→「ノードのページを開く…」**を選びます。
3. ノードに設定したパスを入力します。Worldmap の既定は `/worldmap/` です。`/custom/maps` に変更した場合は `/custom/maps/` を入力します。

ページは現在のゲストに接続された別タブで開きます。利用中は Node-RED を起動した元のタブも開いておいてください。Worldmap のマーカー更新は SockJS の HTTP ストリーミングで動作します。WebSocket 接続が必須のノードには追加対応が必要です。

## GitHub Pages 版で現在できないこと

- **外部から HTTP In を呼び出す、またはダッシュボードを公開 URL として共有する。** GitHub Pages は静的ファイルを配信します。サービスへのリクエストを処理するゲストは、デモを起動したブラウザのセッション内で稼働します。Wisp はゲストからの外向き通信に使います。
- **Wisp を指定せずに、ゲストからインターネットに接続する。** 外部 API へのアクセスや npm レジストリからのノード追加には、Wisp リレーの指定が必要です。

## 保証について

このデモは無保証で提供します。github pagesの [無料枠](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits)の範囲で提供しています。

## ライセンス

このデモのために作成したコードは、[MIT ライセンス](LICENSE)で提供します。同梱の第三者ソフトウェアには、それぞれのライセンスが適用されます。

| 配布物 | ライセンスと上流情報 |
| --- | --- |
| `sdk-v0261211/` の unkernel JavaScript SDK | MIT。[unkernel の MIT ライセンス](https://github.com/pithings/unkernel/blob/8c60aa6/LICENSE-MIT) |
| `sdk-v0261211/unkernel.wasm` | GPL-2.0-only の Linux カーネルと、初期ファイルシステム内の BusyBox などを含みます。[unkernel のライセンス情報](https://github.com/pithings/unkernel/blob/8c60aa6/THIRD-PARTY.md) |
| `sdk-v0261211/virgl.mjs`、`virgl.wasm`、`kwvk-naga.wasm` | unkernel の GL 描画モジュールと Vulkan シェーダー変換モジュール。上流のライセンス情報では GPL-2.0-or-later とされています。[unkernel のライセンス情報](https://github.com/pithings/unkernel/blob/8c60aa6/THIRD-PARTY.md) |
| `alpine-8c60aa6.erofs` | AArch64 版 Alpine Linux のユーザーランド。BusyBox、`apk-tools`、`libapk`、`scanelf` など、GPL-2.0-only のパッケージを含みます。[使用した上流リリース](https://github.com/pithings/unkernel/releases/tag/v0.3.0-261211-8c60aa6) |
| `node-red.kwsparse.gz` | [Node-RED（Apache-2.0）](https://github.com/node-red/node-red/blob/main/LICENSE)、[Node.js と同梱コンポーネント](https://github.com/nodejs/node/blob/v24.22.3/LICENSE)、Alpine のライブラリ、npm 依存パッケージを含みます。同梱の `libapk.so.3.0.0` は GPL-2.0-only です。 |
| `terminal/` の xterm.js と fit アドオン | MIT。[xterm.js のライセンス](terminal/LICENSE-xterm)・[fit アドオンのライセンス](terminal/LICENSE-addon-fit) |

表は主な同梱物を示しています。第三者ソフトウェアのライセンス文書・著作権表示・NOTICE、および GPL 対象の配布バイナリに対応するソースの提供方法は確認中です。
