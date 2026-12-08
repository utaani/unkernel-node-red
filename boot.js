import { createKernel } from './sdk-v0261207/web.mjs';
import { prepareTailnetGuest, setupTailnet } from './tailnet.js?v=editor-1';
import { enableTerminal } from './terminal/session.js?v=panel-4';

const versions = document.querySelector('#versions');
const unkernelVersion = 'v0.3.0-261207-8a09fc1';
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
const downloadAgain = fresh === 'all';
const startupNotice = document.querySelector('#startup-notice');
startupNotice.textContent = downloadAgain
  ? localize('fresh=all：配布イメージを取り直して初期状態から起動します。', 'fresh=all: downloading the images again and starting a clean guest.')
  : cleanStart
    ? localize('fresh=1：初期状態から起動します。', 'fresh=1: starting a clean guest.')
    : '';
const cpuOption = argumentsFromUrl.get('cpus');
const workerUrl = new URL('./sw.js?v=node-pages-1', location.href);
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
const diskVersion = '8a09fc1-data3-768m-' + configuredCpus + 'cpu';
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

async function boot(backupFile, fallback = false, tailnetOptions) {
  const relay = new URLSearchParams(location.search).get('wisp');
  const wispStatus = document.querySelector('#wisp-status');
  let net;
  if (relay) {
    wispStatus.textContent = localize('Wisp リレー: URL エラー', 'Wisp relay: invalid URL');
    const endpoint = new URL(relay);
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(endpoint.hostname);
    if (endpoint.username || endpoint.password ||
        (endpoint.protocol !== 'wss:' && !(local && endpoint.protocol === 'ws:'))) {
      throw new Error(localize('Wisp の URL には wss:// を使ってください。', 'Use wss:// for the Wisp URL.'));
    }
    net = { kind: 'net', backend: { kind: 'wisp', servers: endpoint.href } };
  }
  const wispEnabled = Boolean(net);
  wispStatus.textContent = wispEnabled
    ? localize('Wisp リレー: 設定済み', 'Wisp relay: configured')
    : localize('Wisp リレー: 未設定', 'Wisp relay: not configured');
  tailnetOptions ??= await tailnet.options(wispEnabled);
  const { tailscale, onTailscale } = tailnetOptions;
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
  const alpineUrl = new URL('./alpine.erofs?v=8a09fc1', location.href);
  const [image, alpine, wasm] = await Promise.all([
    fetchImage('./node-red.kwsparse.gz?v=3'),
    downloadAgain ? fetchImage(alpineUrl) : undefined,
    downloadAgain ? fetchImage('./sdk-v0261207/unkernel.wasm') : undefined,
  ]);
  const disk = { kind: 'data', name: 'node-red-aarch64-data', mode: 'snapshot',
    template: new Uint8Array(await image.arrayBuffer()) };
  const kernel = wasm ? await wasm.arrayBuffer() : undefined;
  let restore;
  let releaseAutomatic;
  let automaticDirectories;
  let seedAutomatically = false;
  const automaticDisk = tailscale ? 'startup-tailnet-8a09fc1-editor1-data3-768m-' + configuredCpus + 'cpu-' + tailscale.hostname : defaultAutomaticDisk;
  const automaticReadyKey = automaticDisk + ':ready';
  const autoEligible = !fallback && !cleanStart && !backupFile && !wispEnabled
    && (tailscale || !argumentsFromUrl.has('tailnet'));
  if (autoEligible) {
    try {
      releaseAutomatic = await lockAutomaticDisk(automaticDisk);
      if (!releaseAutomatic) {
        startupNotice.textContent = localize('高速起動領域を別のタブが使用中です。通常起動しています…', 'Another tab is using the fast startup storage. Starting normally…');
      } else {
        const root = await navigator.storage.getDirectory();
        const disks = await root.getDirectoryHandle('kwdisk', { create: true });
        const working = automaticDisk + '-v1';
        const pristine = working + '-pristine';
        automaticDirectories = { disks, working, pristine };
        Object.assign(disk, { name: automaticDisk, mode: 'persistent', backend: 'opfs' });
        if (localStorage.getItem(automaticReadyKey)) {
          restore = await snapshotRecord('readonly', undefined, automaticDisk);
          if (!restore) throw new Error('Saved startup snapshot is missing');
          await disks.removeEntry(working, { recursive: true }).catch(ignoreMissing);
          await copyDisk(disks, pristine, working);
          restoring = true;
          startupNotice.textContent = localize('保存済みの初期状態から起動しています…', 'Starting from the saved initial state…');
        } else {
          await disks.removeEntry(working, { recursive: true }).catch(ignoreMissing);
          await disks.removeEntry(pristine, { recursive: true }).catch(ignoreMissing);
          seedAutomatically = true;
          startupNotice.textContent = localize('初回起動です。高速起動用の初期状態を準備します。', 'First startup. Preparing the initial state for fast startup.');
        }
      }
    } catch (error) {
      return retryNormally(error, releaseAutomatic);
    }
  }

  function ignoreMissing(error) {
    if (error.name !== 'NotFoundError') throw error;
  }

  async function retryNormally(error, release) {
    console.warn('Fast startup failed:', error);
    if (release) {
      try { localStorage.removeItem(automaticReadyKey); } catch {}
      release();
    }
    startupNotice.textContent = localize('高速起動できなかったため、通常起動しています…', 'Fast startup unavailable. Starting normally…');
    return boot(backupFile, true, tailnetOptions);
  }

  const distro = { kind: 'http', url: alpine ? URL.createObjectURL(await alpine.blob()) : alpineUrl.href };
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
  try {
    vm = await startKernel(restore, seedNet);
  } catch (error) {
    if (releaseAutomatic) return retryNormally(error, releaseAutomatic);
    throw error;
  }
  if (!restoring) {
    globalThis.demoBootLog = () => output;
    if (backupFile) await restoreUserData(backupFile);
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
      vm.write('LD_LIBRARY_PATH=/data/runtime/usr/lib /data/runtime/usr/bin/node /tmp/node-red-tailnet-test.cjs & npm_config_userconfig=/tmp/node-red-tailnet.npmrc npm_config_maxsockets=4 sh /tmp/start-node-red-tailnet\n');
    } else {
      vm.write(wispEnabled ? 'npm_config_offline=false npm_config_maxsockets=4 sh /data/start-guest\n' : 'sh /data/start-guest\n');
    }
    await ready;
  }
  if (seedAutomatically && vm.stats().cpus !== configuredCpus) {
    await vm.stop();
    await vm.exited;
    return retryNormally(new Error('Guest CPU count differs from snapshot configuration'), releaseAutomatic);
  }
  if (seedAutomatically) {
    const { disks, working, pristine } = automaticDirectories;
    let stopped = false;
    try {
      status.textContent = localize('高速起動用の初期状態を保存しています…', 'Saving the initial state for fast startup…');
      const snapshot = await vm.snapshot({
        dropCaches: true,
        commitTimeoutMs: 120000,
        commit: snapshot => snapshotRecord('readwrite', snapshot, automaticDisk),
      });
      stopped = true;
      await vm.exited;
      await copyDisk(disks, working, pristine);
      localStorage.setItem(automaticReadyKey, '1');
      vm = await startKernel(snapshot);
      startupNotice.textContent = localize('高速起動用の初期状態を保存しました。', 'Initial state saved for fast startup.');
    } catch (error) {
      if (!stopped && tailscale) {
        await vm.stop();
        await vm.exited;
      }
      if (stopped || tailscale) return retryNormally(error, releaseAutomatic);
      console.warn('Could not save the initial state:', error);
      startupNotice.textContent = localize('初期状態を保存できませんでした。', 'Could not save the initial state.');
    }
  }
  if (releaseAutomatic) vm.exited.then(releaseAutomatic);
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
  await registerEditorSession(registration);
  const editor = document.createElement('iframe');
  editor.title = localize('Node-RED エディター', 'Node-RED editor');
  const editorUrl = './editor/' + instance + '/';
  editor.src = editorUrl;
  status.textContent = '';
  if (restoring) {
    editor.addEventListener('load', () => {
      startupNotice.textContent = localize('保存済みの初期状態から起動しました。', 'Started from the saved initial state.');
    }, { once: true });
  }
  document.querySelector('#terminal-panel').before(editor);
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

function start(file) {
  boot(file).catch(error => {
    if (!vm) tailnet.close();
    status.textContent = localize('起動できませんでした。', 'Startup failed. ') + error.message;
    console.error(error);
  });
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
} else if (!reloadingForIsolation) {
  start();
}
