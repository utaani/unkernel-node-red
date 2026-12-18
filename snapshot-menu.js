import { clearLegacyStartupStates, deleteSnapshot, diskDirectory, diskLock, listSnapshots, saveSnapshot } from './snapshots.js';

export function installSnapshotMenu({ localize: t, siteRoot, status, getGuest, getDisk,
  restartWisp, initialWisp, connectionStatus }) {
  const dialog = document.querySelector('#snapshot-dialog');
  const title = dialog.querySelector('h2');
  const body = dialog.querySelector('.snapshot-body');
  const button = (label, action) => {
    const element = document.createElement('button');
    element.type = 'button';
    element.textContent = label;
    element.addEventListener('click', async () => {
      element.disabled = true;
      try { await action(); }
      catch (error) { status.textContent = error.message; }
      finally { element.disabled = false; }
    });
    return element;
  };
  const menu = document.querySelector('#menu-unkernel').parentElement;
  const save = button(t('スナップショットを保存…', 'Save snapshot…'), saveCurrent);
  save.id = 'snapshot-save';
  save.disabled = true;
  const manage = button(t('スナップショットを管理…', 'Manage snapshots…'), manageSnapshots);
  manage.id = 'snapshot-manage';
  const wisp = button(t('Wisp 設定…', 'Wisp settings…'), async () => {
    const relay = prompt(t('Wisp リレー URL（空欄で解除）', 'Wisp relay URL (blank disables Wisp)'), initialWisp);
    if (relay !== null) await restartWisp(relay.trim());
  });
  wisp.disabled = true;
  menu.append(save, manage, wisp);
  dialog.querySelector('form button').textContent = t('閉じる', 'Close');

  function open(label) {
    if (menu.parentElement.matches(':popover-open')) menu.parentElement.hidePopover();
    title.textContent = label;
    body.replaceChildren();
    if (!dialog.open) dialog.showModal();
  }

  function urlFor(record) {
    const url = new URL(siteRoot);
    url.searchParams.set('snapshot', record.id);
    return url.href;
  }

  function text(line) {
    const p = document.createElement('p');
    p.textContent = line;
    body.append(p);
  }

  function describe(record) {
    const options = new URLSearchParams(record.options);
    const relay = options.get('wisp');
    const endpoint = relay ? new URL(relay) : null;
    const relayAddress = endpoint ? endpoint.origin + endpoint.pathname : '—';
    return [record.name, new Date(record.savedAt).toLocaleString(), record.runtime,
      'CPU: ' + record.cpus, 'RAM: ' + record.memoryMiB + ' MiB',
      'Wisp: ' + relayAddress, 'Tailscale: ' + (options.get('tailnet') || '—'), ...(record.exitNode ? ['Exit Node: ' + record.exitNode] : [])].join(' · ');
  }

  function copy(record) {
    return button(t('URL をコピー', 'Copy URL'), async () => {
      await navigator.clipboard.writeText(urlFor(record));
      text(t('コピーしました。', 'URL copied.'));
    });
  }

  async function saveCurrent() {
    const name = prompt(t('スナップショット名', 'Snapshot name'))?.trim();
    if (!name) return;
    if (menu.parentElement.matches(':popover-open')) menu.parentElement.hidePopover();
    const { disks, settings } = getDisk();
    status.textContent = t('スナップショットを保存しています…', 'Saving snapshot…');
    const record = await saveSnapshot(getGuest(), disks, settings, name);
    status.textContent = '';
    open(t('スナップショットを保存しました', 'Snapshot saved'));
    text(describe(record));
    const link = document.createElement('input');
    link.readOnly = true;
    link.value = urlFor(record);
    link.setAttribute('aria-label', t('起動 URL', 'Startup URL'));
    body.append(link, copy(record));
  }

  async function manageSnapshots() {
    const records = await listSnapshots();
    open(t('スナップショットを管理', 'Manage snapshots'));
    if (!records.length) text(t('保存済みのスナップショットはありません。', 'No saved snapshots.'));
    for (const record of records.sort((a, b) => b.savedAt.localeCompare(a.savedAt))) {
      text(describe(record));
      if (!record.deleting) {
        body.append(button(t('起動', 'Start'), () => location.assign(urlFor(record))), copy(record));
      }
      body.append(button(t('削除', 'Delete'), async () => {
        if (!confirm(t('削除しますか？ ', 'Delete snapshot? ') + record.name)) return;
        const release = await diskLock(record.slot);
        if (!release) throw new Error(t('保存領域を使用中です。ゲストを終了してから削除してください。',
          'The disk is in use. Close the guest before deleting this snapshot.'));
        try { await deleteSnapshot(await diskDirectory(), record); } finally { release(); }
        await manageSnapshots();
      }));
    }
    body.append(button(t('旧高速起動データを整理…', 'Clear legacy fast-start data…'), async () => {
      if (!confirm(t('旧版が自動保存した高速起動データを削除しますか？',
        'Delete initial states created automatically by older releases?'))) return;
      const busy = await clearLegacyStartupStates();
      text(busy ? t('使用中の項目は保持しました。', 'Entries in use were kept.')
        : t('整理しました。', 'Legacy fast-start data cleared.'));
    }));
  }

  return {
    ready(record, settings) {
      save.disabled = false;
      wisp.disabled = false;
      if (!record) return;
      document.querySelector('#startup-notice').textContent =
        t('スナップショットから起動しました。 ', 'Started from snapshot. ') + record.name;
      const details = button(t('起動内容', 'Startup details'), () => {
        open(t('起動内容', 'Startup details'));
        text(describe({ ...record, ...settings }));
        if (new URLSearchParams(settings.options).has('tailnet')) text('Tailscale: ' + connectionStatus());
      });
      document.querySelector('#startup-notice').after(details);
    },
    normal() {
      status.after(button(t('通常起動する', 'Start normally'), () => location.assign(siteRoot)));
    },
  };
}
