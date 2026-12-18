const database = 'unkernel-node-red-manual-snapshots';
const slotPattern = /^manual-[\da-f-]{36}$/;

async function transaction(mode, operation) {
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open(database, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('catalog', { keyPath: 'id' });
      request.result.createObjectStore('memory');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(['catalog', 'memory'], mode);
      const result = operation(tx.objectStore('catalog'), tx.objectStore('memory'));
      tx.oncomplete = () => resolve(result?.result);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export const findSnapshot = id => transaction('readonly', catalog => catalog.get(id));
export const readMemory = id => transaction('readonly', (_, memory) => memory.get(id));
export const listSnapshots = () => transaction('readonly', catalog => catalog.getAll());

export function diskLock(slot) {
  return new Promise((resolve, reject) => {
    navigator.locks.request('node-red-snapshot:' + slot, { ifAvailable: true }, lock => {
      if (!lock) return resolve(null);
      return new Promise(release => resolve(release));
    }).catch(reject);
  });
}

export async function diskDirectory() {
  return (await navigator.storage.getDirectory()).getDirectoryHandle('kwdisk', { create: true });
}

export async function removeDisk(disks, name) {
  try {
    await disks.removeEntry(name, { recursive: true });
  } catch (error) {
    if (error.name !== 'NotFoundError') throw error;
  }
}

async function copyDisk(disks, from, to, signal) {
  const source = await disks.getDirectoryHandle(from);
  const target = await disks.getDirectoryHandle(to, { create: true });
  for await (const [name, entry] of source) {
    signal?.throwIfAborted();
    const file = await entry.getFile();
    const output = await (await target.getFileHandle(name, { create: true })).createWritable();
    await file.stream().pipeTo(output, { signal });
  }
}

export async function restoreSnapshot(disks, record) {
  const memory = await readMemory(record.id);
  if (!memory || record.deleting) throw new Error('Snapshot is unavailable');
  const working = record.slot + '-v1';
  await removeDisk(disks, working);
  await copyDisk(disks, 'saved-' + record.id, working);
  return memory;
}

export async function saveSnapshot(guest, disks, settings, name) {
  if (!slotPattern.test(settings.slot)) throw new Error('Snapshot disk is unavailable');
  const id = crypto.randomUUID();
  const record = { ...settings, id, name, savedAt: new Date().toISOString() };
  try {
    await guest.snapshot({
      dropCaches: true,
      commitTimeoutMs: 120000,
      async commit(memory, signal) {
        await copyDisk(disks, settings.slot + '-v1', 'saved-' + id, signal);
        signal.throwIfAborted();
        await transaction('readwrite', (catalog, store) => {
          catalog.put(record);
          store.put(memory, id);
        });
      },
      // The snapshot has its own disk copy, so the active guest can continue.
      hold: () => 'continue',
    });
  } catch (error) {
    await deleteSnapshot(disks, record);
    throw error;
  }
  return record;
}

export async function deleteSnapshot(disks, record) {
  await transaction('readwrite', catalog => catalog.put({ ...record, deleting: true }));
  await removeDisk(disks, 'saved-' + record.id);
  await transaction('readwrite', (catalog, memory) => {
    catalog.delete(record.id);
    memory.delete(record.id);
  });
}

export async function clearLegacyStartupStates() {
  const disks = await diskDirectory();
  const prefix = /^startup-(autoclean|tailnet)-/;
  const slots = new Set(Object.keys(localStorage).filter(key => prefix.test(key) && key.endsWith(':ready'))
    .map(key => key.slice(0, -6)));
  for await (const name of disks.keys()) {
    if (prefix.test(name) && /-v1(?:-pristine)?$/.test(name)) slots.add(name.replace(/-v1(?:-pristine)?$/, ''));
  }
  let busy = 0;
  for (const slot of slots) {
    await navigator.locks.request(slot, { ifAvailable: true }, async lock => {
      if (!lock) {
        busy++;
        return;
      }
      localStorage.removeItem(slot + ':ready');
      await removeDisk(disks, slot + '-v1');
      await removeDisk(disks, slot + '-v1-pristine');
      await new Promise((resolve, reject) => {
        const request = indexedDB.deleteDatabase(slot);
        request.onsuccess = resolve;
        request.onerror = () => reject(request.error);
      });
    });
  }
  return busy;
}

const workPrefix = 'node-red-working-disk:';
export function markWorkingDisk(slot) {
  localStorage.setItem(workPrefix + slot, String(Date.now()));
}

export async function discardWorkingDisk(disks, slot) {
  await removeDisk(disks, slot + '-v1');
  localStorage.removeItem(workPrefix + slot);
}

export async function clearAbandonedDisks(disks, currentSlot) {
  for (const key of Object.keys(localStorage)) {
    if (!key.startsWith(workPrefix)) continue;
    const slot = key.slice(workPrefix.length);
    // Give a same-tab restart time to reopen its disk.
    if (slot === currentSlot || !slotPattern.test(slot) ||
        Date.now() - Number(localStorage.getItem(key)) < 900000) continue;
    const release = await diskLock(slot);
    if (!release) continue;
    try { await discardWorkingDisk(disks, slot); } finally { release(); }
  }
}
