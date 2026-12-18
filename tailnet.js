const guestTestServer = String.raw`
const http = require('node:http');
const { networkInterfaces } = require('node:os');
const testPath = '/api/tailnet-test';
const fs = require('node:fs');
const net = require('node:net');
const { timingSafeEqual } = require('node:crypto');
const passwordFile = '/tmp/node-red-tailnet-editor-password';
const upgraded = new Set();
let lastPassword;
function password() {
  let current;
  try { current = fs.readFileSync(passwordFile, 'utf8'); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  if (current !== lastPassword) {
    for (const socket of upgraded) socket.destroy();
    lastPassword = current;
  }
  return current;
}
function access(request, secret) {
  const host = server.address()?.address + ':1880';
  if (request.headers.host !== host ||
      (request.headers.origin && request.headers.origin !== 'http://' + host) ||
      request.headers['sec-fetch-site'] === 'cross-site') return 403;
  const expected = Buffer.from('Basic ' + Buffer.from('editor:' + secret).toString('base64'));
  const actual = Buffer.from(request.headers.authorization || '');
  return actual.length === expected.length && timingSafeEqual(actual, expected) ? 200 : 401;
}
function headers(request) {
  const result = { ...request.headers };
  delete result.authorization;
  return result;
}
const server = http.createServer((request, response) => {
  const probe = request.method === 'GET' && request.url === testPath;
  if (!probe) {
    const secret = password();
    const code = secret ? access(request, secret) : 404;
    if (code !== 200) {
      if (code === 401) response.setHeader('WWW-Authenticate', 'Basic realm="Node-RED tailnet"');
      response.writeHead(code, { 'Cache-Control': 'no-store' }).end();
      return;
    }
  }
  const upstream = http.request({
    hostname: '127.0.0.1', port: 1880, path: request.url,
    method: request.method, headers: headers(request), timeout: 30000,
  }, incoming => {
    response.writeHead(incoming.statusCode, { ...incoming.headers, 'cache-control': 'no-store' });
    incoming.pipe(response);
  });
  upstream.on('timeout', () => upstream.destroy());
  upstream.on('error', () => {
    if (response.headersSent) response.destroy();
    else response.writeHead(502).end();
  });
  response.on('close', () => upstream.destroy());
  request.pipe(upstream);
});
server.on('upgrade', (request, socket, head) => {
  const secret = password();
  if (!secret || access(request, secret) !== 200 ||
      request.headers.upgrade?.toLowerCase() !== 'websocket') {
    socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
    return;
  }
  upgraded.add(socket);
  const upstream = net.connect(1880, '127.0.0.1', () => {
    const lines = ['GET ' + request.url + ' HTTP/1.1'];
    for (const [key, value] of Object.entries(headers(request))) {
      for (const item of [value].flat()) lines.push(key + ': ' + item);
    }
    upstream.write(lines.join('\r\n') + '\r\n\r\n');
    if (head.length) upstream.write(head);
    socket.pipe(upstream).pipe(socket);
  });
  upstream.on('error', () => socket.destroy());
  upstream.on('close', () => socket.destroy());
  socket.on('error', () => upstream.destroy());
  socket.on('close', () => {
    upgraded.delete(socket);
    upstream.destroy();
  });
});

function updateListener() {
  password();
  const address = networkInterfaces().tailscale0?.find(entry => entry.family === 'IPv4')?.address;
  if (server.address()?.address !== address) {
    if (server.listening) {
      server.close(() => setTimeout(updateListener, 1000));
      return;
    }
    if (address) {
      server.once('error', retry);
      server.listen(1880, address, listening);
      return;
    }
  }
  setTimeout(updateListener, 1000);
}

function listening() {
  server.removeListener('error', retry);
  setTimeout(updateListener, 1000);
}

function retry(error) {
  server.removeListener('listening', listening);
  console.error('Tailnet listener:', error.message);
  setTimeout(updateListener, 1000);
}

updateListener();
`;

async function guestShell(vm, command, args = [], input, timeout = 20000) {
  const result = await vm.exec('/bin/sh', ['-c', command, 'tailnet', ...args], {
    input, signal: AbortSignal.timeout(timeout),
  });
  if (result.exitCode !== 0) throw new Error(result.stderr.trim() || 'Guest command failed');
}

async function checkRegistry(probe, isCurrent) {
  let failure = '';
  for (let attempt = 0; attempt < 3 && isCurrent(); attempt++) {
    try {
      await probe();
      return { online: true, failure: '' };
    } catch (error) {
      failure = error.message;
      if (attempt < 2 && isCurrent()) await new Promise(resolve => setTimeout(resolve, 1500));
    }
  }
  return { online: false, failure };
}

export async function prepareTailnetGuest(vm, wispEnabled) {
  await guestShell(vm, 'cat > /tmp/node-red-tailnet-test.cjs', [], new TextEncoder().encode(guestTestServer));
  await guestShell(vm, `umask 077
sed '/^export npm_config_offline=/d' /data/start-guest > /tmp/start-node-red-tailnet
printf 'offline=%s\n' "$1" > /tmp/node-red-tailnet.npmrc
`, [String(!wispEnabled)]);
}

const profilePath = location.pathname.replace(/restored\/[a-f0-9]{32}\/(?:index\.html)?$/, '')
  .replace(/index\.html$/, '');
const storageKey = 'node-red-tailnet:' + profilePath + ':';
export const validName = name => typeof name === 'string' && name !== 'null' && /^[a-z0-9][a-z0-9-]{0,31}$/.test(name);

export async function tailnetProfileInUse(name) {
  const { held } = await navigator.locks.query();
  return held.some(lock => lock.name === storageKey + name);
}

export function setupTailnet(localize, allowReload, optionsFromUrl, restartGuest, savedExitNode) {
  const button = document.querySelector('#tailnet-open');
  const dialog = document.querySelector('#tailnet-dialog');
  const form = document.querySelector('#tailnet-form');
  const names = document.querySelector('#tailnet-names');
  const message = document.querySelector('#tailnet-status');
  const dnsName = document.querySelector('#tailnet-dns');
  const auth = document.querySelector('#tailnet-login');
  const loginHelp = document.querySelector('#tailnet-login-help');
  const exit = document.querySelector('#tailnet-exit');
  const npmStatus = document.querySelector('#tailnet-npm');
  const retryNpm = document.querySelector('#tailnet-npm-retry');
  const editorToggle = document.querySelector('#tailnet-editor-toggle');
  const editorStatus = document.querySelector('#tailnet-editor-status');
  const editorLink = document.querySelector('#tailnet-editor-url');
  let editorAddress;
  let editorPassword;
  let changingEditor = false;
  const name = (optionsFromUrl ?? new URLSearchParams(location.search)).get('tailnet');
  let client;
  let previous;
  let currentExit = '';
  let locked = false;
  let release;
  let guest;
  let wispEnabled = false;
  let lastRoute;
  let route;
  let updating = false;
  const t = localize;

  function showEditorAccess() {
    editorToggle.disabled = changingEditor || !guest || (!editorAddress && !editorPassword);
    editorToggle.textContent = editorPassword
      ? t('エディターへの直接アクセスを停止', 'Disable direct editor access')
      : t('エディターへの直接アクセスを許可', 'Enable direct editor access');
    editorLink.hidden = !editorPassword || !editorAddress;
    if (!editorLink.hidden) {
      editorLink.href = 'http://' + editorAddress + ':1880/';
      editorLink.textContent = editorLink.href;
    }
  }
  showEditorAccess();
  editorToggle.addEventListener('click', async () => {
    const vm = guest;
    if (!vm || changingEditor) return;
    changingEditor = true;
    showEditorAccess();
    try {
      if (editorPassword) {
        await guestShell(vm, 'rm -f /tmp/node-red-tailnet-editor-password');
        editorPassword = undefined;
        editorStatus.textContent = '';
      } else if (editorAddress) {
        const secret = crypto.randomUUID().replaceAll('-', '');
        await guestShell(vm, 'umask 077; cat > /tmp/node-red-tailnet-editor-password.tmp && mv /tmp/node-red-tailnet-editor-password.tmp /tmp/node-red-tailnet-editor-password', [], new TextEncoder().encode(secret));
        if (guest !== vm) return;
        editorPassword = secret;
        editorStatus.textContent = t('ユーザー名: editor　パスワード: ', 'Username: editor · Password: ') + secret;
      }
    } catch (error) {
      if (guest === vm) editorStatus.textContent = t('設定できませんでした。', 'Could not change access. ') + error.message;
    } finally {
      changingEditor = false;
      showEditorAccess();
    }
  });
  loginHelp.textContent = t('端末名を入力して「接続して再起動」を押します。再起動後に「Tailscale」を開き直し、表示されたログインリンクから認証してください。', 'Enter a device name and select Connect and restart. After restarting, reopen Tailscale settings and follow the sign-in link when it appears.');
  button.textContent = 'Tailscale';
  document.querySelector('#tailnet-title').textContent = t('Tailscale 設定', 'Tailscale settings');
  document.querySelector('#tailnet-dns-label').textContent = t('Tailscale DNS 名', 'Tailscale DNS name');
  document.querySelector('#tailnet-status-label').textContent = t('状態', 'Status');
  retryNpm.textContent = t('Exit Node 経由の npm 接続を確認', 'Check npm via Exit Node');
  retryNpm.addEventListener('click', () => {
    lastRoute = undefined;
    void syncNpm();
  });
  document.querySelector('#tailnet-name-label').textContent = t('端末名（既存または新規）', 'Device name (existing or new)');
  document.querySelector('#tailnet-name-help').textContent = t(
    '同時に接続するタブには test-a、test-b のように別々の名前を付けます。次回は同じ名前を選ぶと、その端末の登録情報を再利用できます。',
    'Use a different name in each tab you connect, such as test-a and test-b. Choose the same name later to reuse that device’s registration.',
  );
  document.querySelector('#tailnet-start').textContent = t('接続して再起動', 'Connect and restart');
  document.querySelector('#tailnet-off').textContent = t('切断して再起動', 'Disconnect and restart');
  document.querySelector('#tailnet-close').textContent = t('閉じる', 'Close');
  document.querySelector('#tailnet-login').textContent = t('Tailscale でログイン', 'Sign in to Tailscale');
  document.querySelector('#tailnet-exit-label').textContent = t('出口ノード', 'Exit node');
  document.querySelector('#tailnet-exit-help').textContent = t('出口ノードの変更に再起動は不要です。', 'Changing the Exit Node applies without a restart.');
  form.elements.device.value = validName(name) ? name : '';
  message.textContent = t('未接続', 'Not connected');
  button.addEventListener('click', () => {
    names.replaceChildren();
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(storageKey)) continue;
      const saved = key.slice(storageKey.length);
      if (validName(saved)) names.append(new Option(saved, saved));
    }
    dialog.showModal();
  });

  function restart(next) {
    if (restartGuest) return void restartGuest(next);
    if (!allowReload()) return;
    const url = new URL(location.href);
    if (next) url.searchParams.set('tailnet', next);
    else url.searchParams.delete('tailnet');
    location.assign(url);
  }

  form.addEventListener('submit', event => {
    event.preventDefault();
    const next = form.elements.device.value.trim();
    if (validName(next)) restart(next);
    else message.textContent = t('別の端末名を指定してください。', 'Choose a different device name.');
  });
  document.querySelector('#tailnet-off').addEventListener('click', () => restart(null));
  document.querySelector('#tailnet-close').addEventListener('click', () => dialog.close());

  function save() {
    localStorage.setItem(storageKey + name, JSON.stringify({ state: previous, exitNode: currentExit }));
  }

  exit.addEventListener('change', () => {
    if (!client) return;
    currentExit = exit.value;
    lastRoute = undefined;
    client.setExitNode(currentExit || null);
    save();
  });

  async function syncNpm() {
    if (!guest || updating || !route || route === lastRoute) return;
    updating = true;
    retryNpm.disabled = true;
    try {
      while (locked && route !== lastRoute) {
        const next = route;
        let online = next === 'wisp';
        let failure = '';
        if (next.startsWith('exit:')) {
          await guestShell(guest, 'printf "offline=true\\n" > /tmp/node-red-tailnet.npmrc');
          npmStatus.textContent = t('npm レジストリへの接続を確認中…', 'Checking npm registry…');
          const probe = `(async () => {
            try {
              const response = await fetch('https://registry.npmjs.org/-/ping', { signal: AbortSignal.timeout(15000) });
              if (!response.ok) throw new Error('HTTP ' + response.status);
            } catch (error) {
              console.error(error.cause?.code || error.name, error.cause?.message || error.message);
              process.exitCode = 1;
            }
          })()`;
          ({ online, failure } = await checkRegistry(
            () => guestShell(guest, `LD_LIBRARY_PATH=/data/runtime/usr/lib NODE_EXTRA_CA_CERTS=/data/runtime/etc/ssl/certs/ca-certificates.crt /data/runtime/usr/bin/node -e "$1"`, [probe], undefined, 35000),
            () => locked && next === route,
          ));
        }
        if (!locked || next !== route) continue;
        await guestShell(guest, 'printf "offline=%s\\n" "$1" > /tmp/node-red-tailnet.npmrc', [String(!online)]);
        npmStatus.textContent = online ? 'npm: online' : ['npm: offline', failure].filter(Boolean).join(' · ');
        lastRoute = next;
      }
    } catch {
      npmStatus.textContent = 'npm: configuration error · ' + error.message;
    } finally {
      updating = false;
      retryNpm.disabled = !route?.startsWith('exit:');
    }
  }

  function onEvent(event) {
    if (!locked) return;
    if (event.type === 'state') {
      previous = event.state;
      save();
    }
    const loginUrl = event.type === 'authurl' ? event.url : event.status?.authURL;
    if (loginUrl) {
      const url = new URL(loginUrl);
      if (url.protocol === 'https:') {
        auth.href = url.href;
        auth.hidden = false;
      }
    }
    if (event.type === 'status') {
      const info = event.status;
      const running = info.state === 'running';
      editorAddress = running ? info.addresses.find(address => /^(?:\d{1,3}\.){3}\d{1,3}(?:\/32)?$/.test(address))?.split('/')[0] : undefined;
      showEditorAccess();
      route = info.exitNode?.usable ? 'exit:' + info.exitNode.selected : currentExit || !wispEnabled ? 'offline' : 'wisp';
      void syncNpm();
      dnsName.textContent = info.name || '—';
      if (running) auth.hidden = true;
      loginHelp.hidden = running || !auth.hidden;
      message.textContent = [info.state, ...info.addresses, info.exitNode?.reason].filter(Boolean).join(' · ');
      button.textContent = running ? 'Tailscale ✓' : 'Tailscale';
      const usable = info.exitNodes.filter(node => node.address && node.online !== false);
      const options = [new Option(t('使用しない', 'None'), '')];
      for (const node of usable) options.push(new Option(node.hostname || node.name || node.address, node.address));
      if (currentExit && !options.some(option => option.value === currentExit)) options.push(new Option(currentExit, currentExit));
      exit.replaceChildren(...options);
      exit.value = currentExit;
      exit.disabled = !running;
    }
  }

  async function options(wisp) {
    wispEnabled = wisp;
    if (!validName(name)) return {};
    const acquired = await new Promise((resolve, reject) => {
      navigator.locks.request(storageKey + name, { ifAvailable: true }, lock => {
        resolve(Boolean(lock));
        if (lock) return new Promise(done => { release = done; });
      }).catch(reject);
    });
    if (!acquired) {
      message.textContent = t('同じ端末名を別タブで使用中です。', 'This device is already in use in another tab.');
      return {};
    }
    locked = true;
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey + name) || '{}');
      previous = saved.state;
      currentExit = savedExitNode ?? (typeof saved.exitNode === 'string' ? saved.exitNode : '');
      message.textContent = t('接続を準備中…', 'Preparing connection…');
      return { tailscale: { hostname: 'node-red-' + name, state: previous, exitNode: currentExit || undefined }, onTailscale: onEvent };
    } catch (error) {
      close();
      throw error;
    }
  }

  function close() {
    locked = false;
    guest = undefined;
    editorPassword = undefined;
    editorStatus.textContent = '';
    showEditorAccess();
    release?.();
  }

  return { options, close, selectedExitNode: () => currentExit, connectionStatus: () => message.textContent, ownsProfile: other => locked && name === other, attach(vm) {
    client = vm.tailscale;
    vm.exited.then(close);
  }, guestReady(vm) {
    guest = vm;
    showEditorAccess();
    void syncNpm();
  } };
}
