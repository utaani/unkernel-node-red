export const siteRoot = new URL(location.href);
siteRoot.pathname = siteRoot.pathname.replace(/\/restored\/[a-f0-9]{32}\/(?:index\.html)?$/, '/')
  .replace(/index\.html$/, '');
siteRoot.search = '';
siteRoot.hash = '';
export const workerURL = new URL('sw.js?v=browser-archive-1', siteRoot);

async function digest(blob) {
  const result = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  return Array.from(new Uint8Array(result), byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function loadRuntimeArchive() {
  if (location.pathname !== siteRoot.pathname && /\/restored\/[a-f0-9]{32}\//.test(location.pathname)) {
    const response = await fetch('./archive-runtime.zip');
    if (!response.ok) throw new Error('Saved runtime HTTP ' + response.status);
    return new Blob([await response.arrayBuffer()]);
  }
  // The static site already carries the ZIP's uncompressed files. Reuse them.
  const response = await fetch(new URL('archive-runtime-layout-manual-snapshot-1.json', siteRoot));
  if (!response.ok) throw new Error('Runtime layout HTTP ' + response.status);
  const layout = await response.json();
  const decode = encoded => Uint8Array.from(atob(encoded), character => character.charCodeAt(0));
  const entries = await Promise.all(layout.entries.map(async entry => {
    const asset = await fetch(new URL(entry.path, siteRoot));
    if (!asset.ok) throw new Error(entry.path + ': HTTP ' + asset.status);
    const bytes = await asset.arrayBuffer();
    if (bytes.byteLength !== entry.size) throw new Error('Runtime asset size mismatch: ' + entry.path);
    return [decode(entry.prefix), bytes];
  }));
  const runtime = new Blob([...entries.flat(), decode(layout.tail)]);
  if (await digest(runtime) !== layout.sha256) throw new Error('Runtime files do not match the archive layout');
  return runtime;
}

function runtimeEntries(bytes) {
  const view = new DataView(bytes);
  const entries = new Map();
  let offset = 0;
  while (offset + 30 <= view.byteLength && view.getUint32(offset, true) === 0x04034b50) {
    const flags = view.getUint16(offset + 6, true);
    const method = view.getUint16(offset + 8, true);
    const length = view.getUint32(offset + 18, true);
    const nameLength = view.getUint16(offset + 26, true);
    const data = offset + 30 + nameLength + view.getUint16(offset + 28, true);
    if (flags & ~0x800 || method || data + length > view.byteLength) {
      throw new Error('Unsupported runtime ZIP entry');
    }
    const name = new TextDecoder().decode(new Uint8Array(bytes, offset + 30, nameLength));
    if (entries.has(name) || !name.split('/').every(part => /^[a-zA-Z0-9_.-]+$/.test(part) && !['.', '..'].includes(part))) {
      throw new Error('Invalid runtime ZIP path');
    }
    entries.set(name, new Uint8Array(bytes, data, length));
    offset = data + length;
  }
  for (const name of ['index.html', 'boot.js']) {
    if (!entries.has(name)) throw new Error('Missing runtime file: ' + name);
  }
  const images = [
    ['alpine.erofs', 'sdk-v0261207/unkernel.wasm'],
    ['alpine-e33fa0c.erofs', 'sdk-v0261208/unkernel.wasm'],
    ['alpine-8c60aa6.erofs', 'sdk-v0261211/unkernel.wasm'],
  ];
  const imagesForRuntime = images.find(pair => pair.every(name => entries.has(name)));
  if (!imagesForRuntime) throw new Error('Missing Alpine image or unkernel binary');
  const [alpinePath] = imagesForRuntime;
  if (alpinePath !== 'alpine.erofs') {
    entries.set('alpine.erofs', entries.get(alpinePath));
    entries.delete(alpinePath);
  }
  return entries;
}

function mime(name) {
  if (/\.(js|mjs)$/.test(name)) return 'text/javascript';
  if (name.endsWith('.html')) return 'text/html; charset=utf-8';
  if (name.endsWith('.css')) return 'text/css';
  if (name.endsWith('.wasm')) return 'application/wasm';
  return 'application/octet-stream';
}

export async function restoreInBrowser(file, manifest, manifestLength) {
  const offset = 4 + manifestLength;
  const runtime = file.slice(offset, offset + manifest.runtime.size);
  const disk = file.slice(offset + manifest.runtime.size);
  if (runtime.size > 64 * 1024 ** 2 || disk.size > 512 * 1024 ** 2) throw new Error('Archive exceeds the restore size limit');
  const response = await fetch(new URL('approved-runtime.sha256', siteRoot));
  if (!response.ok) throw new Error('Could not load the approved runtime list');
  const allowed = (await response.text()).trim().split(/\s+/);
  if (!allowed.includes(manifest.runtime.sha256) || await digest(runtime) !== manifest.runtime.sha256) {
    throw new Error('The archive runtime is not approved for this launcher');
  }
  if (await digest(disk) !== manifest.disk.sha256) throw new Error('Guest disk checksum mismatch');
  const entries = runtimeEntries(await runtime.arrayBuffer());

  await navigator.serviceWorker.register(workerURL);
  const until = Date.now() + 10000;
  while (navigator.serviceWorker.controller?.scriptURL !== workerURL.href) {
    if (Date.now() >= until) throw new Error('The restore Service Worker could not take control');
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  const key = crypto.randomUUID().replaceAll('-', '');
  const base = new URL('restored/' + key + '/', siteRoot);
  const cacheName = 'unkernel-portable:' + base.href;
  const cache = await caches.open(cacheName);
  try {
    for (const [name, bytes] of entries) {
      if (name === 'sw.js') continue;
      await cache.put(new URL(name, base), new Response(bytes, {
        headers: { 'Content-Type': mime(name), 'Content-Length': String(bytes.byteLength) },
      }));
    }
    await cache.put(new URL('archive-runtime.zip', base), new Response(runtime));
    await cache.put(new URL('node-red.kwsparse.gz', base), new Response(disk));
    await cache.put(new URL('saved-config.json', base), Response.json({ cpus: manifest.cpus }));
    return base.href;
  } catch (error) {
    await caches.delete(cacheName);
    throw error;
  }
}
