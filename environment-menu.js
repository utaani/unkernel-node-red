const japanese = /^ja(?:-|$)/i.test(navigator.language);
const t = (ja, en) => japanese ? ja : en;
document.documentElement.lang = japanese ? 'ja' : 'en';
const byId = id => document.getElementById(id);
const trigger = byId('environment-open');
const menu = byId('editor-actions');
const backup = byId('backup-dialog');
const help = byId('help-dialog');
const wispCommand = byId('wisp-command-dialog');
const labels = {
  status: t('Node-RED を起動しています…', 'Starting Node-RED…'),
  'tailnet-open': t('Tailscale 設定…', 'Tailscale settings…'),
  'open-dashboard': t('ダッシュボードを開く', 'Open Dashboard'),
  'open-node-page': t('ノードのページを開く…', 'Open Node Page…'),
  'reload-editor': t('エディターを再読み込み', 'Reload editor'),
  'open-terminal': t('ターミナル', 'Terminal'),
  'terminal-title': t('ゲストのターミナル', 'Guest terminal'),
  'close-terminal': t('閉じる', 'Close'),
  'environment-open': t('操作 ▾', 'Actions ▾'),
  'backup-open': t('Node-RED 環境のバックアップ・リストア…', 'Node-RED Backup & Restore…'),
  'backup-title': t('Node-RED 環境のバックアップ・リストア', 'Node-RED Backup & Restore'),
  'backup-description': t('デプロイ済みフロー、設定、追加ノードをファイルに保存・復元します。', 'Save or restore deployed flows, settings, and installed nodes as a file.'),
  'backup-close': t('閉じる', 'Close'),
  'wisp-command-open': t('ローカル Wisp の起動コマンド…', 'Start a local Wisp relay…'),
  'wisp-command-title': t('ローカル Wisp の起動コマンド', 'Start a local Wisp relay'),
  'wisp-command-description': t('このブラウザを使っている PC に Node.js と npm が必要です。リレーは 127.0.0.1:18887 で待ち受けます。', 'Install Node.js and npm on the computer running this browser. The relay listens on 127.0.0.1:18887.'),
  'wisp-command-copy': t('コマンドをコピー', 'Copy command'),
  'wisp-command-download': t('起動ファイルを保存 (.cmd)', 'Download launcher (.cmd)'),
  'wisp-command-close': t('閉じる', 'Close'),
  'help-open': t('ヘルプ…', 'Help…'),
  'help-title': t('unkernel 環境のヘルプ', 'unkernel Environment Help'),
  'help-intro': t('通常は URL を開くだけで起動します。接続先の指定やクリーン起動には、次の引数を使えます。', 'Open the URL to start normally. Use these parameters to configure a connection or start clean.'),
  'help-wisp': t('外向き通信に使う Wisp リレーを指定します。wss://、またはローカルホストの ws:// が使えます。', 'Sets the Wisp relay for outbound connections. Use wss://, or ws:// for a loopback relay.'),
  'help-tailnet': t('このタブで使う Tailscale の端末名を指定します。初回は Tailscale 設定からログインしてください。', 'Sets the Tailscale device name for this tab. Sign in from Tailscale settings the first time.'),
  'help-fresh': t('空の Node-RED を起動します。', 'Start with an empty Node-RED.'),
  'help-fresh-all': t('空の Node-RED を起動し、カーネルと配布イメージも取得し直します。', 'Start with an empty Node-RED and fetch the kernel and images again.'),
  'help-cpus': t('ゲストの CPU 数を 1 または 2 に指定します。既定値は 1 です。ブラウザ環境によっては 1 CPU で起動します。', 'Request 1 or 2 guest CPUs. The default is 1. Some browser environments can only start 1 guest CPU.'),
  'help-snapshot': t('保存時に表示される ID を単独で指定し、保存した状態から再開します。', 'Use the saved snapshot ID by itself to resume the saved guest.'),
  'help-close': t('閉じる', 'Close'),
};
for (const [id, label] of Object.entries(labels)) byId(id).textContent = label;

menu.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button || button.disabled) return;
  menu.hidePopover();
  if (button.id === 'backup-open') backup.showModal();
  if (button.id === 'help-open') help.showModal();
  if (button.id === 'wisp-command-open') wispCommand.showModal();
});
backup.addEventListener('click', event => {
  if (['backup', 'restore'].includes(event.target.id)) backup.close();
});
for (const id of ['backup-dialog', 'help-dialog', 'tailnet-dialog', 'wisp-command-dialog']) {
  byId(id).addEventListener('close', () => trigger.focus());
}

const examples = { wisp: 'ws://127.0.0.1:18887/', tailnet: 'test-a' };
for (const button of help.querySelectorAll('[data-parameter]')) {
  button.textContent = t('URL 例をコピー', 'Copy example URL');
  button.addEventListener('click', async () => {
    const url = new URL(location.pathname, location.origin);
    const parameter = button.dataset.parameter;
    url.searchParams.set(parameter, button.dataset.value ?? examples[parameter]);
    try {
      await navigator.clipboard.writeText(url.href);
      byId('help-copy-status').textContent = t('URL をコピーしました。', 'URL copied.');
    } catch {
      byId('help-copy-status').textContent = url.href;
    }
  });
}

const platform = byId('wisp-command-platform');
const commandText = byId('wisp-command-text');
const download = byId('wisp-command-download');
const result = byId('wisp-command-result');
const relayArgs = '--yes --package=@mercuryworkshop/wisp-js@0.5.3 wisp-js-server --host 127.0.0.1 --port 18887';

function showRelayCommand() {
  const windows = platform.value === 'windows';
  commandText.textContent = (windows ? 'npx.cmd' : 'npx') + ' ' + relayArgs;
  download.hidden = !windows;
  byId('wisp-command-terminal').textContent = windows
    ? t('PowerShell に貼り付けるか、保存した .cmd をダブルクリックします。', 'Paste into PowerShell or double-click the downloaded .cmd file.')
    : t('デスクトップのターミナルを開き、コマンドを貼り付けます。', 'Open the desktop terminal and paste the command.');
  result.textContent = '';
}

const hostPlatform = navigator.userAgentData?.platform ?? navigator.platform;
platform.value = /win/i.test(hostPlatform) ? 'windows' : /mac/i.test(hostPlatform) ? 'mac' : 'linux';
platform.addEventListener('change', showRelayCommand);
showRelayCommand();

byId('wisp-command-copy').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(commandText.textContent);
    result.textContent = t('コマンドをコピーしました。', 'Command copied.');
  } catch {
    result.textContent = t('表示されているコマンドを選択してコピーしてください。', 'Select and copy the displayed command.');
  }
});

download.addEventListener('click', () => {
  const script = '@echo off\r\ncall npx.cmd ' + relayArgs + '\r\nif errorlevel 1 pause\r\n';
  const url = URL.createObjectURL(new Blob([script], { type: 'text/plain' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'start-wisp.cmd';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
});
