const archivePrefix = new URL('restored/', self.registration.scope).pathname;
const prefix = new URL('editor/', self.registration.scope).pathname;
const ownerCache = 'unkernel-editor-owners:' + self.registration.scope;
const ownerKey = instance => new URL('editor/' + encodeURIComponent(instance) + '/', self.registration.scope);
self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
self.addEventListener('message', event => {
  if (!event.data?.instance || !event.ports[0]) return;
  event.waitUntil(registerOwner(event.data.instance, event.source.id, event.ports[0], event.data.isolated));
});
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (url.origin === self.location.origin && url.pathname.startsWith(archivePrefix)) {
    event.respondWith(archiveResponse(event.request, url));
  } else if (url.origin === self.location.origin && url.pathname.startsWith(prefix)) {
    event.respondWith(proxy(event.request, url));
  } else if (event.request.mode === 'navigate' && (url.searchParams.get('cpus') === '2' || url.searchParams.has('snapshot')) &&
      (url.pathname === new URL(self.registration.scope).pathname ||
       url.pathname === new URL('index.html', self.registration.scope).pathname)) {
    event.respondWith(isolatedPage(event.request));
  }
});
async function archiveResponse(request, url) {
  const match = /^([a-f0-9]{32})\/(.*)$/.exec(url.pathname.slice(archivePrefix.length));
  if (!match || !['GET', 'HEAD'].includes(request.method)) return new Response(null, { status: 404 });
  const [, id, name] = match;
  const base = new URL(archivePrefix + id + '/', url.origin);
  const cacheName = 'unkernel-portable:' + base.href;
  if (!await caches.has(cacheName)) return new Response('Select the guest archive again.', { status: 404 });
  const cache = await caches.open(cacheName);
  const response = await cache.match(new URL(name || 'index.html', base));
  if (!response) return new Response(null, { status: 404 });
  const headers = new Headers(response.headers);
  if (!name || name === 'index.html') {
    const config = await cache.match(new URL('saved-config.json', base));
    if (config && (await config.json()).cpus === 2) {
      headers.set('Cross-Origin-Opener-Policy', 'same-origin');
      headers.set('Cross-Origin-Embedder-Policy', 'require-corp');
    }
  }
  const range = request.headers.get('range');
  if (name === 'alpine.erofs' && range && request.method === 'GET') {
    const data = await response.arrayBuffer();
    const match = /^bytes=(\d+)-(\d*)$/.exec(range);
    const start = match ? Number(match[1]) : NaN;
    const end = match?.[2] ? Math.min(Number(match[2]), data.byteLength - 1) : data.byteLength - 1;
    if (match && Number.isSafeInteger(start) && start <= end && end < data.byteLength) {
      headers.set('Content-Range', 'bytes ' + start + '-' + end + '/' + data.byteLength);
      headers.set('Content-Length', String(end - start + 1));
      return new Response(data.slice(start, end + 1), { status: 206, headers });
    }
    return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + data.byteLength } });
  }
  return new Response(request.method === 'HEAD' ? null : response.body, { headers });
}
async function isolatedPage(request) {
  const response = await fetch(request);
  if (!response.ok) return response;
  const headers = new Headers(response.headers);
  headers.set('Cross-Origin-Opener-Policy', 'same-origin');
  headers.set('Cross-Origin-Embedder-Policy', 'require-corp');
  return new Response(response.body, { status: response.status, headers });
}
async function registerOwner(instance, clientId, port, isolated) {
  try {
    const owners = await caches.open(ownerCache);
    const keys = await owners.keys();
    const live = new Set((await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).map(client => client.id));
    await Promise.all(keys.map(async key => {
      const entry = await owners.match(key);
      if (entry && !live.has(await entry.text())) await owners.delete(key);
    }));
    await owners.put(ownerKey(instance), new Response(clientId, { headers: isolated ? { 'X-Editor-Isolated': '1' } : {} }));
    port.postMessage('ready');
  } catch (error) {
    port.postMessage({ error: error.message });
  }
}
async function proxy(request, url) {
  try {
    const [instance, ...parts] = url.pathname.slice(prefix.length).split('/');
    const owners = await caches.open(ownerCache);
    const key = ownerKey(instance);
    const entry = await owners.match(key);
    const client = entry && await self.clients.get(await entry.text());
    if (!client) {
      if (entry) await owners.delete(key);
      return new Response('Node-RED session ended. Reload the demo.', { status: 503 });
    }
    const channel = new MessageChannel();
    const body = request.body ? await request.arrayBuffer() : undefined;
    const result = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        channel.port1.close();
        reject(new Error('Guest request timed out'));
      }, request.method === "POST" && parts.join("/") === "nodes" ? 120000 : 30000);
      channel.port1.onmessage = ({ data }) => {
        clearTimeout(timer);
        channel.port1.close();
        resolve(data);
      };
      client.postMessage({
        instance, path: '/' + parts.join('/') + url.search,
        method: request.method, headers: [...request.headers], body,
      }, [channel.port2, ...(body ? [body] : [])]);
    });
    if (result.error) throw new Error(result.error);
    const headers = new Headers(result.headers);
    const location = headers.get('location');
    if (parts[0] === 'api' && result.status >= 300 && result.status < 400 && location?.startsWith('/api/')) {
      const guestTarget = new URL(location, url.origin);
      if (guestTarget.pathname.startsWith('/api/')) {
        headers.set('location', new URL('.' + guestTarget.pathname + guestTarget.search + guestTarget.hash, key).href);
      }
    }
    if (request.mode === 'navigate' && entry.headers.get('X-Editor-Isolated') === '1') headers.set('Cross-Origin-Embedder-Policy', 'require-corp');
    for (const name of ['content-length', 'transfer-encoding', 'connection', 'content-encoding']) headers.delete(name);
    let payload = result.body;
    if (parts.join('/') === '' && headers.get('content-type')?.includes('text/html')) {
      const ownerPath = new URL(client.url).pathname;
      const archiveId = ownerPath.startsWith(archivePrefix)
        ? /^([a-f0-9]{32})\//.exec(ownerPath.slice(archivePrefix.length))?.[1] : undefined;
      const comms = archiveId ? archivePrefix + archiveId + '/comms.js'
        : new URL('comms.js', self.registration.scope).pathname;
      payload = new TextDecoder().decode(payload).replace(/<head[^>]*>/i, match =>
        match + '<script src="' + comms + '"></script>');
    }
    const noBody = request.method === 'HEAD' || [204, 205, 304].includes(result.status);
    return new Response(noBody ? null : payload, { status: result.status, headers });
  } catch (error) {
    return new Response(error.message, { status: 502 });
  }
}
