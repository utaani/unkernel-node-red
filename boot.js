import { siteRoot, workerURL as workerUrl } from './browser-restore.js?v=fast-rebuild-1';
import { parseWispRelay, prepareGuestArchive, setupGuestArchive, trackGuestProcess } from './guest-archive.js?v=fast-rebuild-1';
import { createKernel } from './sdk-v0261211/web.mjs';
import { prepareTailnetGuest, setupTailnet } from './tailnet.js?v=archive-1';
import { enableTerminal } from './terminal/session.js?v=panel-4';

const versions = document.querySelector('#versions');
const unkernelVersion = 'v0.3.0-261211-8c60aa6';
versions.textContent = 'unkernel ' + unkernelVersion;

const status = document.querySelector('#status');
const japanese = /^ja(?:-|$)/i.test(navigator.language);
document.documentElement.lang = japanese ? 'ja' : 'en';
const localize = (ja, en) => japanese ? ja : en;
const instance = crypto.randomUUID();
let vm;
const tailnet = setupTailnet(localize, () => {
  if (vm && !confirm(localize('再起動すると現在の作業が失われます。再起動しますか？',
    'Restarting discards this guest’s current work. Restart?'))) return false;
  window.removeEventListener('beforeunload', confirmPageExit);
  return true;
});

const archive = setupGuestArchive({
  localize, status, getGuest: () => vm,
  ownsTailnetProfile: name => tailnet.ownsProfile(name),
  leaveGuest: () => window.removeEventListener('beforeunload', confirmPageExit),
});

function confirmPageExit(event) {
  event.preventDefault();
  event.returnValue = true;
}

navigator.serviceWorker.addEventListener('message', async ({ data, ports }) => {
  if (data.instance !== instance || !ports[0]) return;
  const port = ports[0];
  try {
    const bridge = data.path.startsWith('/_comms/');
    const path = bridge ? data.path.slice('/_comms'.length) : data.path;
    const nodeEndpoint = path.startsWith('/api/');
    const response = await vm.fetch('http://127.0.0.1:' + (bridge ? 1881 : 1880) + path, {
      method: data.method,
      headers: data.headers,
      body: data.body,
      guestUserAgent: nodeEndpoint ? navigator.userAgent : undefined,
    });
    // Keep streaming Node-RED HTTP endpoints usable through the Service Worker.
    const body = nodeEndpoint && response.body
      ? response.body
      : await response.arrayBuffer();
    port.postMessage({ status: response.status, headers: [...response.headers], body }, [body]);
  } catch (error) {
    port.postMessage({ error: error.message });
  }
});

async function registerEditorSession(registration) {
  const channel = new MessageChannel();
  const registered = new Promise(resolve => { channel.port1.onmessage = resolve; });
  registration.active.postMessage({ instance, isolated: globalThis.crossOriginIsolated }, [channel.port2]);
  const { data: registrationResult } = await registered;
  channel.port1.close();
  if (registrationResult?.error) throw new Error(registrationResult.error);
}

const backupButton = document.querySelector('#backup');
const restoreButton = document.querySelector('#restore');
const restoreFile = document.querySelector('#restore-file');
backupButton.textContent = localize('バックアップ', 'Backup');
restoreButton.textContent = localize('リストア', 'Restore');

async function runArchive(args, input, signal) {
  const result = await vm.exec('/bin/tar', args, { input, signal, encoding: 'buffer', maxBuffer: 256 * 1024 * 1024 });
  if (result.exitCode !== 0) throw new Error(new TextDecoder().decode(result.stderr).trim() || 'tar failed');
  return result.stdout;
}

async function restoreUserData(file) {
  if (!file.size || file.size > 256 * 1024 * 1024) throw new Error('Invalid backup size');
  const bytes = new Uint8Array(await file.arrayBuffer());
  await runArchive(['-xzf', '-', '-C', '/data/user'], bytes);
}

const argumentsFromUrl = new URLSearchParams(location.search);
const fresh = argumentsFromUrl.get('fresh');
const cleanStart = fresh === '1' || fresh === 'all';
const reloadImages = fresh === 'all';
const startupNotice = document.querySelector('#startup-notice');
startupNotice.textContent = reloadImages
  ? localize('fresh=all：配布イメージを取り直して初期状態から起動します。', 'fresh=all: downloading the images again and starting a clean guest.')
  : cleanStart
    ? localize('fresh=1：初期状態から起動します。', 'fresh=1: starting a clean guest.')
    : '';
let savedCpus;
if (location.pathname !== siteRoot.pathname && /\/restored\/[a-f0-9]{32}\//.test(location.pathname)) {
  const response = await fetch('./saved-config.json', { cache: 'no-store' });
  if (response.ok) {
    const config = await response.json();
    if (config.cpus === 1 || config.cpus === 2) savedCpus = config.cpus;
  }
}
const cpuOption = savedCpus === undefined ? argumentsFromUrl.get('cpus') : String(savedCpus);

async function prepareCpuIsolation() {
  if (cpuOption !== '2' || globalThis.crossOriginIsolated || !navigator.serviceWorker) return false;
  const key = 'unkernel-cpu-isolation:' + location.pathname;
  try {
    if (sessionStorage.getItem(key)) {
      sessionStorage.removeItem(key);
      return false;
    }
    await navigator.serviceWorker.register(workerUrl);
    for (let attempt = 0; attempt < 40; attempt++) {
      if (navigator.serviceWorker.controller?.scriptURL === workerUrl.href) {
        sessionStorage.setItem(key, '1');
        location.reload();
        return true;
      }
      await new Promise(resolve => setTimeout(resolve, 200));
    }
  } catch (error) {
    console.warn('Could not enable CPU isolation:', error);
  }
  return false;
}
const reloadingForIsolation = await prepareCpuIsolation();
if (globalThis.crossOriginIsolated) {
  try { sessionStorage.removeItem('unkernel-cpu-isolation:' + location.pathname); } catch {}
}
const requestedCpus = cpuOption === '2' ? 2 : 1;
const configuredCpus = globalThis.crossOriginIsolated ? requestedCpus : 1;
const cpuStatus = document.querySelector('#cpu-status');
if (cpuOption !== null && cpuOption !== '1' && cpuOption !== '2') {
  cpuStatus.textContent = localize('cpus は 1 または 2 を指定してください。', 'Use cpus=1 or cpus=2.');
}
const diskVersion = '8c60aa6-data3-768m-archive1-' + configuredCpus + 'cpu';
const defaultAutomaticDisk = 'startup-autoclean-' + diskVersion;

async function lockAutomaticDisk(automaticDisk) {
  if (!navigator.locks) throw new Error('Web Locks API unavailable');
  return new Promise((resolve, reject) => {
    navigator.locks.request(automaticDisk, { ifAvailable: true }, lock => {
      if (!lock) return resolve(null);
      return new Promise(release => resolve(release));
    }).catch(reject);
  });
}

async function snapshotRecord(mode, record, database) {
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open(database, 1);
    request.onupgradeneeded = () => request.result.createObjectStore('snapshots');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('snapshots', mode);
      const store = tx.objectStore('snapshots');
      const request = mode === 'readonly' ? store.get('ready') : store.put(record, 'ready');
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = () => reject(tx.error);
    });
  } finally { db.close(); }
}

async function copyDisk(disks, from, to) {
  const source = await disks.getDirectoryHandle(from);
  const destination = await disks.getDirectoryHandle(to, { create: true });
  let bytes = 0;
  for await (const [filename, entry] of source) {
    if (entry.kind !== 'file') throw new Error('Unexpected nested OPFS disk directory');
    const file = await entry.getFile();
    const target = await destination.getFileHandle(filename, { create: true });
    await file.stream().pipeTo(await target.createWritable());
    bytes += file.size;
  }
  return bytes;
}

async function boot(backupFile, attempt, retry, context, skipFastStartup) {
  const downloadAgain = reloadImages || retry;
  const relay = new URLSearchParams(location.search).get('wisp');
  const wispStatus = document.querySelector('#wisp-status');
  const endpoint = parseWispRelay(relay ?? '', localize);
  let net = endpoint ? { kind: 'net', backend: { kind: 'wisp', servers: endpoint } } : undefined;
  const wispEnabled = Boolean(net);
  wispStatus.textContent = wispEnabled
    ? localize('Wisp リレー: 設定済み', 'Wisp relay: configured')
    : localize('Wisp リレー: 未設定', 'Wisp relay: not configured');
  context.tailnetOptions ??= await tailnet.options(wispEnabled);
  const { tailscale, onTailscale } = context.tailnetOptions;
  if (argumentsFromUrl.has('tailnet') && !tailscale) {
    throw new Error(localize('Tailscale の端末名を使用できません。別タブで使用中か、端末名が無効です。',
      'The Tailscale device name is unavailable or invalid.'));
  }
  if (tailscale) {
    net ??= { kind: 'net', backend: { kind: 'wisp', servers: [] } };
    net.tailscale = tailscale;
  }
  const registration = await navigator.serviceWorker.register(workerUrl);
  await navigator.serviceWorker.ready;
  const fetchOptions = downloadAgain ? { cache: 'reload' } : undefined;
  async function fetchImage(file) {
    const image = await fetch(file, fetchOptions);
    if (!image.ok) throw new Error(localize(file + ' を取得できませんでした。', 'Could not download ' + file + '.') + ' HTTP ' + image.status);
    return image;
  }
  let restoring = false;
  const alpineUrl = new URL(savedCpus === undefined ? './alpine-8c60aa6.erofs' : './alpine.erofs', location.href);
  const [image, alpine, wasm] = await Promise.all([
    fetchImage('./node-red.kwsparse.gz?v=3'),
    downloadAgain ? fetchImage(alpineUrl) : undefined,
    downloadAgain ? fetchImage('./sdk-v0261211/unkernel.wasm') : undefined,
  ]);
  const disk = { kind: 'data', name: 'node-red-aarch64-data', mode: 'snapshot',
    template: new Uint8Array(await image.arrayBuffer()) };
  const kernel = wasm ? await wasm.arrayBuffer() : undefined;
  let restore;
  let automaticDirectories;
  let seedAutomatically = false;
  const automaticDisk = tailscale ? 'startup-tailnet-8c60aa6-editor1-data3-768m-archive1-' + configuredCpus + 'cpu-' + tailscale.hostname : defaultAutomaticDisk;
  const automaticReadyKey = automaticDisk + ':ready';
  const autoEligible = savedCpus === undefined && !skipFastStartup && fresh !== '1' &&
    !backupFile && !wispEnabled && (tailscale || !argumentsFromUrl.has('tailnet'));
  if (autoEligible) {
    const releaseAutomatic = await lockAutomaticDisk(automaticDisk);
    if (!releaseAutomatic) {
      startupNotice.textContent = localize('高速起動領域を別のタブが使用中です。通常起動しています…', 'Another tab is using the fast startup storage. Starting normally…');
    } else {
      attempt.release = releaseAutomatic;
      attempt.readyKey = automaticReadyKey;
      attempt.rebuilding = retry;
      const root = await navigator.storage.getDirectory();
      const disks = await root.getDirectoryHandle('kwdisk', { create: true });
      const working = automaticDisk + '-v1';
      const pristine = working + '-pristine';
      automaticDirectories = { disks, working, pristine };
      Object.assign(disk, { name: automaticDisk, mode: 'persistent', backend: 'opfs' });
      if (!downloadAgain && localStorage.getItem(automaticReadyKey)) {
        restore = await snapshotRecord('readonly', undefined, automaticDisk);
        if (!restore) throw new Error('Saved startup snapshot is missing');
        await disks.removeEntry(working, { recursive: true }).catch(ignoreMissing);
        await copyDisk(disks, pristine, working);
        restoring = true;
        startupNotice.textContent = localize('保存済みの初期状態から起動しています…', 'Starting from the saved initial state…');
      } else {
        localStorage.removeItem(automaticReadyKey);
        await disks.removeEntry(working, { recursive: true }).catch(ignoreMissing);
        await disks.removeEntry(pristine, { recursive: true }).catch(ignoreMissing);
        seedAutomatically = true;
        startupNotice.textContent = downloadAgain
          ? localize('高速起動用の初期状態を作り直しています…', 'Rebuilding the initial state for fast startup…')
          : localize('高速起動用の初期状態を準備しています…', 'Preparing the initial state for fast startup…');
      }
    }
  }

  function ignoreMissing(error) {
    if (error.name !== 'NotFoundError') throw error;
  }

  if (alpine) {
    const image = await alpine.blob();
    // A reusable snapshot needs the stable HTTP disk identity across tabs.
    if (!seedAutomatically) attempt.alpineBlob = URL.createObjectURL(image);
  }
  const distro = { kind: 'http', url: attempt.alpineBlob ?? alpineUrl.href };
  status.textContent = localize('Alpine と Node-RED を起動しています…', 'Starting Alpine and Node-RED…');
  const decoder = new TextDecoder();
  let output = '';
  let nodeRedVersion;
  if (tailscale && (seedAutomatically || restoring)) {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(tailscale.hostname));
    const suffix = Array.from(new Uint8Array(digest, 0, 5), byte => byte.toString(16).padStart(2, '0'));
    net.mac = ['02', ...suffix].join(':');
  }
  const seedNet = tailscale && seedAutomatically
    ? { kind: 'net', backend: net.backend, mac: net.mac }
    : net;
  const startKernel = (snapshot, network = net) => createKernel({
    restore: snapshot, kernel, distro, disks: [disk], memoryMiB: 768, aslr: true, worker: true, shared: false, cpus: configuredCpus, net: network, onTailscale,
    onOutput(bytes) {
      output = (output + decoder.decode(bytes, { stream: true })).slice(-4000);
      if (!nodeRedVersion) {
        nodeRedVersion = output.match(/Node-RED version:\s+v?([^\s]+)[\r\n]/)?.[1];
        if (nodeRedVersion) {
          versions.textContent = 'unkernel ' + unkernelVersion + ' · Node-RED ' + nodeRedVersion;
        }
      }
    },
  });
  vm = await startKernel(restore, seedNet);
  if (savedCpus !== undefined && vm.stats().cpus !== requestedCpus) {
    throw new Error(localize('要求した CPU 数でゲストを起動できませんでした。', 'The guest could not start with the required CPU count.'));
  }
  if (!restoring) {
    globalThis.demoBootLog = () => output;
    if (backupFile) await restoreUserData(backupFile);
    await prepareGuestArchive(vm);
    const ready = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(output.slice(-700))), 240000);
      vm.onOutput(() => {
        if (output.includes('NODE_RED_DEMO_READY')) {
          clearTimeout(timer);
          resolve();
        }
      });
      vm.exited.then(result => {
        clearTimeout(timer);
        reject(new Error(result.kind + ' ' + output.slice(-700)));
      });
    });
    if (tailscale) {
      await prepareTailnetGuest(vm, wispEnabled);
      vm.write('LD_LIBRARY_PATH=/data/runtime/usr/lib /data/runtime/usr/bin/node /tmp/node-red-tailnet-test.cjs & ' +
        'npm_config_userconfig=/tmp/node-red-tailnet.npmrc npm_config_maxsockets=4 ' +
        trackGuestProcess.replace('/data/start-guest', '/tmp/start-node-red-tailnet'));
    } else {
      vm.write(wispEnabled ? 'npm_config_offline=false ' + trackGuestProcess : trackGuestProcess);
    }
    await ready;
  }
  await registerEditorSession(registration);
  // The process-ready message can precede initialization of the flows.
  // A restored backup can require authentication for the flow API.
  if (!backupFile) await checkNodeRed();
  if (seedAutomatically && vm.stats().cpus !== configuredCpus) {
    throw new Error('Guest CPU count differs from snapshot configuration');
  }
  if (seedAutomatically) {
    const { disks, working, pristine } = automaticDirectories;
    let stopped = false;
    window.addEventListener('beforeunload', confirmPageExit);
    try {
      startupNotice.textContent = localize('高速起動用のメモリを保存しています。このタブを開いたままにしてください。',
        'Saving memory for fast startup. Keep this tab open.');
      const snapshot = await vm.snapshot({
        dropCaches: true,
        commitTimeoutMs: 120000,
        commit: snapshot => snapshotRecord('readwrite', snapshot, automaticDisk),
      });
      stopped = true;
      await vm.exited;
      vm = undefined;
      startupNotice.textContent = localize('高速起動用のディスクを保存しています…', 'Saving the disk for fast startup…');
      await copyDisk(disks, working, pristine);
      startupNotice.textContent = localize('保存した初期状態から起動できるか確認しています…', 'Checking that the saved initial state starts…');
      vm = await startKernel(snapshot);
      await checkNodeRed();
      localStorage.setItem(automaticReadyKey, '1');
      startupNotice.textContent = retry
        ? localize('再試行で起動し、高速起動用の初期状態を作り直しました。', 'Started on retry and rebuilt the initial state for fast startup.')
        : localize('高速起動用の初期状態を保存しました。', 'Initial state saved for fast startup.');
    } catch (error) {
      if (stopped || tailscale) throw error;
      console.warn('Could not save the initial state:', error);
      startupNotice.textContent = localize('初期状態を保存できませんでした。', 'Could not save the initial state.');
    }
  }
  if (restoring || seedAutomatically) {
    versions.textContent = 'unkernel ' + unkernelVersion + ' · Node-RED 5.0.10';
  }
  if (tailscale) {
    tailnet.attach(vm);
    tailnet.guestReady(vm);
  }
  const actualCpus = vm.stats().cpus;
  if (cpuOption === null || cpuOption === '1' || cpuOption === '2') {
    cpuStatus.textContent = actualCpus === requestedCpus
      ? 'CPU: ' + actualCpus
      : localize('CPU: ' + actualCpus + '（指定: ' + requestedCpus + '）', 'CPU: ' + actualCpus + ' (requested: ' + requestedCpus + ')');
  }
  const editor = document.createElement('iframe');
  editor.title = localize('Node-RED エディター', 'Node-RED editor');
  const editorUrl = new URL('editor/' + instance + '/', siteRoot).href;
  editor.src = editorUrl;
  status.textContent = '';
  if (restoring) {
    editor.addEventListener('load', () => {
      startupNotice.textContent = localize('保存済みの初期状態から起動しました。', 'Started from the saved initial state.');
    }, { once: true });
  }
  document.querySelector('#terminal-panel').before(editor);
  archive.enable();
  enableTerminal(vm, localize);
  window.addEventListener('beforeunload', confirmPageExit);
  backupButton.disabled = false;
  backupButton.addEventListener('click', async () => {
    backupButton.disabled = true;
    const filename = 'node-red-backup.tar.gz';
    let file;
    let choosingFile = false;
    try {
      if (typeof window.showSaveFilePicker === 'function') {
        choosingFile = true;
        status.textContent = localize('バックアップの保存先を選んでください。', 'Choose where to save the backup.');
        file = await window.showSaveFilePicker({
          suggestedName: filename,
          types: [{ description: 'Node-RED backup', accept: { 'application/gzip': ['.gz', '.tgz'] } }],
        });
        choosingFile = false;
      }
      const signal = AbortSignal.timeout(10 * 60 * 1000);
      status.textContent = localize('バックアップを圧縮しています…', 'Compressing backup…');
      const bytes = await runArchive(['-czf', '-', '-C', '/data/user', '.'], undefined, signal);
      signal.throwIfAborted();
      const archive = new Blob([bytes], { type: 'application/gzip' });
      if (file) {
        status.textContent = localize('バックアップを書き込んでいます…', 'Writing backup…');
        await archive.stream().pipeTo(await file.createWritable(), { signal });
        status.textContent = localize('バックアップを保存しました。', 'Backup saved.');
      } else {
        const url = URL.createObjectURL(archive);
        const download = document.createElement('a');
        download.href = url;
        download.download = filename;
        download.click();
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
        status.textContent = localize('バックアップのダウンロードを開始しました。', 'Backup download started.');
      }
    } catch (error) {
      status.textContent = choosingFile && error.name === 'AbortError'
        ? ''
        : localize('バックアップに失敗しました。', 'Backup failed. ') + error.message;
    } finally {
      backupButton.disabled = false;
    }
  });

  const openDashboard = document.querySelector('#open-dashboard');
  const openNodePage = document.querySelector('#open-node-page');
  const nodePageRoot = new URL('api/', editor.src);
  openDashboard.disabled = false;
  openNodePage.disabled = false;
  openDashboard.addEventListener('click', () => {
    window.open(new URL('dashboard/', nodePageRoot).href, '_blank', 'noopener');
  });
  openNodePage.addEventListener('click', () => {
    const path = window.prompt(localize(
      'ノードに設定したパスを入力してください（例: /worldmap/）。',
      'Enter the path configured in the node (for example, /worldmap/).',
    ))?.trim();
    if (!path) return;

    const route = path.split(/[?#]/, 1)[0];
    const target = new URL('./' + path.replace(/^\//, ''), nodePageRoot);
    if (!route || /^(?:[a-z][a-z\d+.-]*:|\/\/)|\\|%2f|%5c/i.test(route) ||
        !target.pathname.startsWith(nodePageRoot.pathname) || target.pathname === nodePageRoot.pathname) {
      status.textContent = localize('ノードのパスを入力してください（例: /worldmap/）。',
        'Enter a node path such as /worldmap/.');
      return;
    }
    status.textContent = '';
    window.open(target.href, '_blank', 'noopener');
  });

  const reloadEditor = document.querySelector('#reload-editor');
  reloadEditor.disabled = false;
  reloadEditor.addEventListener('click', async () => {
    try {
      await navigator.serviceWorker.register(workerUrl);
      const registration = await navigator.serviceWorker.ready;
      await registerEditorSession(registration);
      editor.src = editorUrl;
      status.textContent = '';
    } catch (error) {
      status.textContent = localize('エディターを再読み込みできませんでした。', 'Could not reload the editor. ') + error.message;
      console.error(error);
    }
  });
  vm.exited.then(() => {
    window.removeEventListener('beforeunload', confirmPageExit);
    openDashboard.disabled = true;
    openNodePage.disabled = true;
    reloadEditor.disabled = true;
  });
}

async function checkNodeRed() {
  const signal = AbortSignal.timeout(30000);
  let lastError;
  while (!signal.aborted) {
    try {
      const response = await fetch(new URL('editor/' + instance + '/flows', siteRoot), { cache: 'no-store', signal });
      if (response.ok) {
        if (Array.isArray(await response.json())) return;
        throw new Error('Invalid Node-RED flow list');
      }
      await response.body?.cancel();
      throw new Error('Node-RED /flows: HTTP ' + response.status);
    } catch (error) {
      lastError = error;
    }
    if (!signal.aborted) await new Promise(resolve => setTimeout(resolve, 500));
  }
  throw lastError;
}

async function start(file) {
  if (location.pathname !== siteRoot.pathname && /\/restored\/[a-f0-9]{32}\//.test(location.pathname) && savedCpus === undefined) {
    status.textContent = localize('保存時の CPU 構成を読み込めませんでした。', 'Could not read the saved CPU configuration.');
    return;
  }
  if (savedCpus !== undefined && configuredCpus !== requestedCpus) {
    status.textContent = localize('このブラウザでは 2 CPU に必要なクロスオリジン分離を有効にできませんでした。',
      'Cross-origin isolation required for two CPUs could not be enabled.');
    return;
  }
  const context = {};
  let fallbackWithoutSnapshot = false;
  for (const mode of ['normal', 'retry', 'fresh-files-only']) {
    const retry = mode !== 'normal';
    const skipFastStartup = mode === 'fresh-files-only';
    if (skipFastStartup && !fallbackWithoutSnapshot) break;
    const attempt = {};
    try {
      await boot(file, attempt, retry, context, skipFastStartup);
      if (retry && !attempt.rebuilding) {
        startupNotice.textContent = localize('配布ファイルを取り直し、再試行で起動しました。',
          'Started successfully after downloading fresh files.');
      }
      vm.exited.then(() => {
        attempt.release?.();
        if (attempt.alpineBlob) URL.revokeObjectURL(attempt.alpineBlob);
      });
      return;
    } catch (error) {
      console.error(error);
      if (attempt.readyKey) {
        try { localStorage.removeItem(attempt.readyKey); } catch {}
      }
      try {
        if (vm) {
          await vm.stop();
          await vm.exited;
        }
      } catch (stopError) {
        tailnet.close();
        startupNotice.textContent = '';
        status.textContent = localize('起動に失敗し、ゲストを停止できませんでした。', 'Startup failed and the guest could not be stopped. ') + stopError.message;
        return;
      } finally {
        attempt.release?.();
        if (attempt.alpineBlob) URL.revokeObjectURL(attempt.alpineBlob);
        window.removeEventListener('beforeunload', confirmPageExit);
      }
      vm = undefined;
      if (attempt.rebuilding) {
        // The snapshot needs the stable image URL. Keep the standalone
        // download fallback if that URL or snapshot storage fails again.
        fallbackWithoutSnapshot = true;
        startupNotice.textContent = localize('初期状態を作り直せなかったため、再取得した配布ファイルで起動しています…',
          'Could not rebuild the initial state. Starting with freshly downloaded files…');
        status.textContent = '';
        continue;
      }
      if (retry || (reloadImages && !attempt.release)) {
        tailnet.close();
        if (retry) startupNotice.textContent = '';
        status.textContent = localize('起動できませんでした。', 'Startup failed. ') + error.message;
        return;
      }
      startupNotice.textContent = localize('起動に失敗しました。配布ファイルを取り直して再試行しています…',
        'Startup failed. Downloading fresh files and trying once more…');
      status.textContent = '';
    }
  }
}

// Pass the selected archive across a same-tab navigation without putting it in the URL.
async function withRestoreStore(operation) {
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open('unkernel-node-red-restore:' + location.pathname, 1);
    request.onupgradeneeded = () => request.result.createObjectStore('pending');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction('pending', 'readwrite');
      const result = operation(transaction.objectStore('pending'));
      transaction.oncomplete = () => resolve(result.result);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}

const pageUrl = new URL(location.href);
const restoreId = pageUrl.searchParams.get('restore');
restoreButton.addEventListener('click', () => restoreFile.click());
restoreFile.addEventListener('change', async () => {
  const [file] = restoreFile.files;
  if (!file) return;
  restoreFile.value = '';
  restoreButton.disabled = true;
  try {
    if (file.size < 2 || file.size > 256 * 1024 * 1024) throw new Error('Invalid backup size');
    const header = new Uint8Array(await file.slice(0, 2).arrayBuffer());
    if (header[0] !== 0x1f || header[1] !== 0x8b) throw new Error('Expected a gzip backup');
    const id = crypto.randomUUID();
    await withRestoreStore(store => store.put(file, id));
    const target = new URL(location.href);
    target.searchParams.set('restore', id);
    window.removeEventListener('beforeunload', confirmPageExit);
    location.replace(target.href);
  } catch (error) {
    status.textContent = localize('バックアップを開けませんでした。', 'Could not open the backup. ') + error.message;
    restoreButton.disabled = false;
  }
});

if (!reloadingForIsolation && restoreId && restoreId !== '1') {
  restoreButton.disabled = true;
  withRestoreStore(store => {
    const pending = store.get(restoreId);
    store.delete(restoreId);
    return pending;
  }).then(file => {
    if (!file) throw new Error('Backup file is no longer available');
    pageUrl.searchParams.delete('restore');
    history.replaceState(null, '', pageUrl);
    restoreButton.disabled = false;
    start(file);
  }).catch(error => {
    status.textContent = localize('バックアップを開けませんでした。', 'Could not open the backup. ') + error.message;
    restoreButton.disabled = false;
  });
} else if (restoreId === '1') {
  status.textContent = localize('「リストア」を押してバックアップを選択してください。', 'Click Restore to select your backup.');
} else if (pageUrl.searchParams.get('guestRestore') === '1') {
  status.textContent = localize('「操作」から「ファイルからゲストを復元…」を選んでください。',
    'Choose Actions → Restore guest from file….');
} else if (!reloadingForIsolation) {
  start();
}
