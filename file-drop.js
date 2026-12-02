const saveFile = `set -eu
mkdir -p -- "$HOME/Downloads"
base="$HOME/Downloads/drop.$(date -u +%Y%m%d%H%M%S)"
folder="$base"
suffix=0
while ! (umask 077; mkdir -- "$folder") 2>/dev/null; do
  [ -e "$folder" ] || { printf 'Cannot create %s\n' "$folder" >&2; exit 1; }
  suffix=$((suffix + 1))
  folder="$base.$suffix"
done
destination="$folder/$1"
cat > "$destination"
printf '%s\n' "$destination"
`;

export function enableFileDrop(vm, localize, popup) {
  const status = popup.document.querySelector('#guest-drop');
  function showStatus(message) {
    status.textContent = message;
    status.title = message;
  }
  showStatus(localize('ここにファイルをドロップ（1ファイル最大 16 MiB）', 'Drop files here (up to 16 MiB per file)'));
  status.hidden = false;
  let busy = false;
  let exited = false;
  vm.exited.then(() => { exited = true; });

  const isFileDrag = event => event.dataTransfer?.types.includes('Files');
  popup.addEventListener('dragover', event => {
    if (!isFileDrag(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = busy || exited ? 'none' : 'copy';
  });
  popup.addEventListener('drop', async event => {
    if (!isFileDrag(event)) return;
    event.preventDefault();
    if (busy || exited) return;
    const files = [...event.dataTransfer.files];
    if (!files.length) return;
    busy = true;
    try {
      for (const file of files) {
        if (!file.name || file.name === '.' || file.name === '..' || /[\\/\u0000-\u001f\u007f]/.test(file.name)) {
          throw new Error(localize('ファイル名を使用できません。', 'Unsupported filename.'));
        }
        if (file.size > 16 * 1024 * 1024) {
          throw new Error(localize('1ファイルは16 MiBまでです。', 'Each file must be at most 16 MiB.'));
        }
      }
      for (const file of files) {
        showStatus(localize('ゲストへ転送中… ', 'Sending to guest… ') + file.name);
        const result = await vm.exec('/bin/sh', ['-c', saveFile, 'file-drop', file.name], {
          input: new Uint8Array(await file.arrayBuffer()),
          signal: AbortSignal.timeout(60_000),
        });
        if (result.exitCode !== 0) throw new Error(result.stderr.trim() || 'Guest write failed');
        showStatus(localize('保存先: ', 'Saved to: ') + result.stdout.trimEnd());
      }
    } catch (error) {
      showStatus(localize('転送できませんでした。 ', 'Transfer failed. ') + error.message);
    } finally {
      busy = false;
    }
  });
}
