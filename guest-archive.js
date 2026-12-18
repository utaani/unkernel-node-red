import { loadRuntimeArchive, restoreInBrowser } from './browser-restore.js?v=manual-snapshot-1';
import { validName, tailnetProfileInUse } from './tailnet.js?v=archive-1';

export const trackGuestProcess = "sh -c 'echo $$ >/tmp/guest-export-node.pid; NODE_OPTIONS=--require=/tmp/guest-export-shutdown.cjs exec sh /data/start-guest'\n";

const gracefulShutdown = `
const RED = require('/data/node_modules/node-red');
process.once('SIGTERM', async () => {
  try {
    await RED.stop();
    require('node:fs').writeFileSync('/tmp/guest-export-stopped', 'ok');
    process.exit(0);
  } catch (error) {
    console.error('Could not stop Node-RED:', error);
    process.exit(1);
  }
});
`;

export async function prepareGuestArchive(guest) {
  const result = await guest.exec('/bin/sh', ['-c', 'cat > /tmp/guest-export-shutdown.cjs'], {
    input: gracefulShutdown,
    signal: AbortSignal.timeout(15000),
  });
  if (result.exitCode !== 0) throw new Error('Could not prepare guest shutdown');
}

const runtimeVersion = 'v0.3.0-261211-8c60aa6';
const stopNodeRed = `
set -eu
pid=$(cat /tmp/guest-export-node.pid)
kill -TERM "$pid"
for second in $(seq 1 25); do
  if ! kill -0 "$pid" 2>/dev/null; then
    test -f /tmp/guest-export-stopped
    sync
    exit 0
  fi
  sleep 1
done
echo 'Node-RED did not stop' >&2
exit 1
`;

async function sha256(blob) {
  const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

export function parseWispRelay(value, localize) {
  const raw = value.trim();
  if (!raw) return '';
  let endpoint;
  try {
    endpoint = new URL(raw);
  } catch {}
  if (endpoint && !endpoint.username && !endpoint.password && !endpoint.hash &&
      (endpoint.protocol === 'wss:' ||
        (endpoint.protocol === 'ws:' && ['localhost', '127.0.0.1', '[::1]'].includes(endpoint.hostname)))) {
    return endpoint.href;
  }
  throw new Error(localize(
    'Wisp には wss://、またはループバックの ws:// URL を指定してください。',
    'Use a wss:// URL or a loopback ws:// URL for Wisp.'));
}

async function readArchiveManifest(file) {
  const prefix = await file.slice(0, 4).arrayBuffer();
  if (prefix.byteLength !== 4) throw new Error('Missing archive manifest');
  const length = new DataView(prefix).getUint32(0);
  if (length < 1 || length > 4096 || file.size < 4 + length) {
    throw new Error('Invalid archive manifest size');
  }
  const manifest = JSON.parse(await file.slice(4, 4 + length).text());
  if (manifest?.format !== 'unkernel-node-red-guest' || manifest.version !== 1 ||
      typeof manifest.unkernel !== 'string' || ![1, 2].includes(manifest.cpus) ||
      manifest.memoryMiB !== 768) {
    throw new Error('Unsupported guest archive format or configuration');
  }
  const sizes = [manifest.runtime?.size, manifest.disk?.size];
  if (sizes.some(size => !Number.isSafeInteger(size) || size < 1) ||
      4 + length + sizes[0] + sizes[1] !== file.size) {
    throw new Error('Archive size does not match its manifest');
  }
  return { manifest, length };
}

export function setupGuestArchive({ localize, status, getGuest, leaveGuest, ownsTailnetProfile, startupOptions = () => new URLSearchParams(location.search) }) {
  const save = document.querySelector('#guest-export');
  const restore = document.querySelector('#guest-import');
  const input = document.querySelector('#guest-archive');
  save.textContent = localize('ゲストをファイルに保存…', 'Save guest to file…');
  restore.textContent = localize('ファイルからゲストを復元…', 'Restore guest from file…');

  const dialog = document.querySelector('#guest-restore-dialog');
  const details = document.querySelector('#guest-restore-details');
  const notice = document.querySelector('#guest-restore-notice');
  const progress = document.querySelector('#guest-restore-status');
  const relayInput = document.querySelector('#guest-restore-wisp');
  const tailnetInput = document.querySelector('#guest-restore-tailnet');
  document.querySelector('#guest-restore-tailnet-label').textContent =
    localize('復元時の Tailscale 端末名（空欄なら無効）', 'Tailscale device name for this restore (blank to disable)');
  const networkNote = document.querySelector('#guest-restore-network-note');
  document.querySelector('#guest-restore-wisp-label').textContent =
    localize('復元時の Wisp リレー（空欄なら無効）', 'Wisp relay for this restore (blank to disable)');
  const cancel = document.querySelector('#guest-restore-cancel');
  const confirm = document.querySelector('#guest-restore-confirm');
  const unknown = localize('記録なし', 'Not recorded');
  const networkState = value => value === true ? localize('有効', 'Enabled')
    : value === false ? localize('無効', 'Disabled') : unknown;
  const savedDateFormat = new Intl.DateTimeFormat(undefined, {
    year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric',
    minute: '2-digit', second: '2-digit', timeZoneName: 'short',
  });
  let selected;
  let canRestoreWithWisp = false;
  let canRestoreWithTailnet = false;
  let previewError;
  document.querySelector('#guest-restore-title').textContent =
    localize('保存したゲストを確認', 'Review saved guest');
  cancel.textContent = localize('キャンセル', 'Cancel');
  confirm.textContent = localize('このゲストを復元', 'Restore this guest');

  restore.addEventListener('click', () => input.click());
  cancel.addEventListener('click', () => dialog.close());
  dialog.addEventListener('cancel', event => {
    if (confirm.disabled) event.preventDefault();
  });
  dialog.addEventListener('close', () => {
    selected = undefined;
    document.querySelector('#environment-open')?.focus();
  });
  input.addEventListener('change', async () => {
    const [file] = input.files;
    input.value = '';
    if (!file) return;
    restore.disabled = true;
    try {
      const { manifest, length } = await readArchiveManifest(file);
      if (status.textContent === previewError) status.textContent = '';
      const timestamp = typeof manifest.savedAt === 'string' ? Date.parse(manifest.savedAt) : NaN;
      const fields = [
        [localize('ファイル', 'File'), file.name],
        [localize('保存日時', 'Saved at'), Number.isNaN(timestamp) ? unknown : savedDateFormat.format(timestamp)],
        [localize('CPU 数', 'CPUs'), String(manifest.cpus)],
        [localize('メモリ', 'Memory'), manifest.memoryMiB + ' MiB'],
        ['unkernel', manifest.unkernel],
        ['Wisp', networkState(manifest.network?.wisp)],
        ['Tailscale', networkState(manifest.network?.tailscale)],
        ...(validName(manifest.network?.tailnetName)
            ? [[localize('保存時の端末名', 'Saved device name'), manifest.network.tailnetName]] : []),
      ];
      details.replaceChildren();
      for (const [label, value] of fields) {
        const term = document.createElement('dt');
        const description = document.createElement('dd');
        term.textContent = label;
        description.textContent = value;
        details.append(term, description);
      }
      notice.textContent = getGuest()
        ? localize('復元すると、現在のゲストが終了します。', 'Restoring will close the current guest.')
        : '';
      progress.textContent = '';
      canRestoreWithWisp = manifest.supportsWispRestore === true || manifest.network?.wisp === true;
      relayInput.disabled = !canRestoreWithWisp;
      const savedRelay = manifest.network?.wispRelay;
      const suggestedRelay = savedRelay === undefined
        ? new URLSearchParams(location.search).get('wisp') ?? ''
        : typeof savedRelay === 'string' ? savedRelay : '';
      relayInput.value = canRestoreWithWisp ? suggestedRelay : '';
      canRestoreWithTailnet = manifest.supportsTailnetRestore === true;
      tailnetInput.disabled = !canRestoreWithTailnet;
      tailnetInput.value = canRestoreWithTailnet && validName(manifest.network?.tailnetName)
        ? manifest.network.tailnetName : '';
      networkNote.textContent = [
        !canRestoreWithWisp && localize('この保存ファイルは Wisp を指定して復元できません。',
          'This archive cannot be restored with Wisp.'),
        !canRestoreWithTailnet && localize('この保存ファイルは Tailscale を指定して復元できません。',
          'This archive cannot be restored with Tailscale.'),
      ].filter(Boolean).join(' ');
      networkNote.hidden = canRestoreWithWisp && canRestoreWithTailnet;
      selected = { file, manifest, length };
      dialog.showModal();
      cancel.focus();
    } catch (error) {
      previewError = localize('保存ファイルを読み込めませんでした。', 'Could not read the guest archive. ') + error.message;
      status.textContent = previewError;
    } finally {
      restore.disabled = false;
    }
  });

  confirm.addEventListener('click', async () => {
    if (!selected || confirm.disabled) return;
    let relay;
    const device = canRestoreWithTailnet ? tailnetInput.value.trim() : '';
    if (device && !validName(device)) {
      progress.textContent = localize('端末名は英小文字・数字・ハイフンで入力してください。',
        'Enter a device name using lowercase letters, digits and hyphens.');
      tailnetInput.focus();
      return;
    }
    try {
      relay = parseWispRelay(relayInput.value, localize);
    } catch (error) {
      progress.textContent = error.message;
      relayInput.focus();
      return;
    }
    confirm.disabled = true;
    cancel.disabled = true;
    relayInput.disabled = true;
    tailnetInput.disabled = true;
    progress.textContent = localize('ブラウザ内でファイルを検証し、復元を準備しています…', 'Checking the archive and preparing restoration in this browser…');
    try {
      if (device && !ownsTailnetProfile(device) && await tailnetProfileInUse(device)) {
        throw new Error(localize('この端末名は別タブで使用中です。', 'This device is in use in another tab.'));
      }
      const path = await restoreInBrowser(selected.file, selected.manifest, selected.length);
      const destination = new URL(path);
      if (relay) destination.searchParams.set('wisp', relay);
      if (device) destination.searchParams.set('tailnet', device);
      leaveGuest();
      location.replace(destination);
    } catch (error) {
      progress.textContent = localize('復元に失敗しました。', 'Restore failed. ') + error.message;
      confirm.disabled = false;
      cancel.disabled = false;
      relayInput.disabled = !canRestoreWithWisp;
      tailnetInput.disabled = !canRestoreWithTailnet;
    }
  });

  save.addEventListener('click', async () => {
    if (!window.confirm(localize(
      'デプロイ済みの状態を保存します。保存後、このゲストは停止します。続行しますか？',
      'Save the deployed state and stop this guest?'))) return;
    const guest = getGuest();
    const cpus = guest.stats().cpus;
    const filename = 'node-red-guest.ukguest';
    let handle;
    let stopping = false;
    save.disabled = true;
    try {
      if (typeof window.showSaveFilePicker === 'function') {
        handle = await window.showSaveFilePicker({
          suggestedName: filename,
          types: [{ description: 'unkernel guest', accept: { 'application/octet-stream': ['.ukguest'] } }],
        });
      }
      const device = startupOptions().get('tailnet');
      const wispRelay = parseWispRelay(startupOptions().get('wisp') ?? '', localize);
      status.textContent = localize('保存用ランタイムを準備しています…', 'Preparing the saved runtime…');
      const runtime = await loadRuntimeArchive();

      stopping = true;
      document.querySelector('iframe')?.remove();
      document.querySelector('#terminal-panel').inert = true;
      document.querySelector('#open-terminal').disabled = true;
      document.querySelector('#backup').disabled = true;
      status.textContent = localize('Node-RED を停止し、ディスクを同期しています…', 'Stopping Node-RED and syncing the disk…');
      const result = await guest.exec('/bin/sh', ['-c', stopNodeRed], { user: 'root', signal: AbortSignal.timeout(35000) });
      if (result.exitCode !== 0) throw new Error(result.stderr || 'Guest sync failed');

      status.textContent = localize('ゲストディスクを書き出しています…', 'Exporting the guest disk…');
      const { parts } = await guest.exportDisk(0);
      await guest.stop();
      const compressed = new Blob(parts).stream().pipeThrough(new CompressionStream('gzip'));
      const disk = new Blob([await new Response(compressed).arrayBuffer()]);
      const manifest = {
        format: 'unkernel-node-red-guest', version: 1, unkernel: runtimeVersion, cpus, memoryMiB: 768,
        savedAt: new Date().toISOString(), supportsWispRestore: true, supportsTailnetRestore: true,
        network: { wisp: Boolean(wispRelay), wispRelay: wispRelay || null,
          tailscale: validName(device), tailnetName: validName(device) ? device : null },
        runtime: { size: runtime.size, sha256: await sha256(runtime) },
        disk: { size: disk.size, sha256: await sha256(disk) },
      };
      const metadata = new TextEncoder().encode(JSON.stringify(manifest));
      const header = new DataView(new ArrayBuffer(4));
      header.setUint32(0, metadata.length);
      const archive = new Blob([header.buffer, metadata, runtime, disk], { type: 'application/octet-stream' });
      if (handle) {
        await archive.stream().pipeTo(await handle.createWritable());
        status.textContent = localize('ゲストを保存しました。', 'Guest saved.');
      } else {
        const url = URL.createObjectURL(archive);
        const link = document.createElement('a');
        link.href = url;
        link.download = filename;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 60000);
        status.textContent = localize('ゲストファイルのダウンロードを開始しました。', 'Guest archive download started.');
      }
    } catch (error) {
      if (error.name !== 'AbortError' || stopping) {
        status.textContent = localize('保存に失敗しました。', 'Save failed. ') + error.message;
      }
      if (!stopping) save.disabled = false;
    }
  });
  return { enable() { save.disabled = false; } };
}
