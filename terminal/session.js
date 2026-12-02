import { enableFileDrop } from '../file-drop.js?v=terminal-popup-1';

function openShell(vm, localize, screen) {
  let disposed = false;
  let pty;
  let terminal;
  let observer;
  const session = {
    dispose() {
      if (disposed) return;
      disposed = true;
      observer?.disconnect();
      terminal?.dispose();
      pty?.close().catch(console.error);
      screen.replaceChildren();
    },
  };
  const isOpen = () => !disposed;
  const showError = error => {
    if (isOpen()) {
      const message = localize('シェルを利用できません。', 'Shell unavailable. ') + error.message;
      if (terminal) terminal.writeln('\r\n' + message);
      else screen.textContent = message;
    }
  };

  screen.textContent = localize('シェルを起動しています…', 'Opening the shell…');
  void start();
  return session;

  async function start() {
    try {
      const [{ Terminal }, { FitAddon }] = await Promise.all([
        import('./xterm.mjs'),
        import('./addon-fit.mjs'),
      ]);
      if (!isOpen()) return;
      screen.replaceChildren();
      terminal = new Terminal({ cursorBlink: true });
      const fit = new FitAddon();
      terminal.loadAddon(fit);
      terminal.open(screen);
      fit.fit();
      pty = await vm.spawn('/bin/sh', ['-l'], { cols: terminal.cols, rows: terminal.rows });
      if (!isOpen()) {
        await pty.close();
        return;
      }

      terminal.onData(data => pty.write(data).catch(showError));
      terminal.onResize(({ cols, rows }) => pty.resize(cols, rows));
      fit.fit();
      pty.resize(terminal.cols, terminal.rows);
      observer = new screen.ownerDocument.defaultView.ResizeObserver(() => fit.fit());
      observer.observe(screen);
      terminal.focus();

      const ended = pty.ended.catch(showError);
      await pty.output.pipeTo(new WritableStream({
        write(bytes) {
          if (isOpen()) return new Promise(resolve => terminal.write(bytes, resolve));
        },
      }));
      await ended;
      if (isOpen()) terminal.writeln('\r\n' + localize('シェルを終了しました。', 'Shell exited.'));
    } catch (error) {
      showError(error);
    }
  }
}

export function enableTerminal(vm, localize) {
  const button = document.querySelector('#open-terminal');
  const panel = document.querySelector('#terminal-panel');
  const handle = document.querySelector('#terminal-resize');
  const close = document.querySelector('#close-terminal');
  const menuTrigger = document.querySelector('#environment-open');
  handle.setAttribute('aria-label', localize('ターミナルの高さを調整', 'Resize terminal'));
  handle.setAttribute('aria-valuemin', '0');
  handle.setAttribute('aria-valuemax', '100');
  handle.setAttribute('aria-valuenow', '38');
  function resize(height) {
    const viewport = document.documentElement.clientHeight;
    const percent = Math.max(Math.min(140 / viewport * 100, 55), Math.min(82, height / viewport * 100));
    panel.style.setProperty('--terminal-height', percent + 'dvh');
    handle.setAttribute('aria-valuenow', String(Math.round(percent)));
  }
  let drag;
  handle.addEventListener('pointerdown', event => {
    if (event.button !== 0 || drag) return;
    drag = { pointerId: event.pointerId, y: event.clientY, height: panel.offsetHeight };
    handle.setPointerCapture(event.pointerId);
    document.body.classList.add('terminal-resizing');
  });
  window.addEventListener('pointermove', event => {
    if (drag?.pointerId === event.pointerId) resize(drag.height + drag.y - event.clientY);
  });
  function endDrag(event) {
    if (event && drag?.pointerId !== event.pointerId) return;
    drag = undefined;
    document.body.classList.remove('terminal-resizing');
  }
  window.addEventListener('pointerup', endDrag);
  window.addEventListener('pointercancel', endDrag);
  window.addEventListener('blur', () => endDrag());
  handle.addEventListener('keydown', event => {
    const delta = { ArrowUp: 24, ArrowDown: -24 }[event.key];
    if (!delta) return;
    event.preventDefault();
    resize(panel.offsetHeight + delta);
  });
  const screen = document.querySelector('#terminal-screen');
  let active;

  button.disabled = false;
  vm.exited.then(() => { button.disabled = true; });
  close.addEventListener('click', () => {
    endDrag();
    panel.hidden = true;
    button.setAttribute('aria-expanded', 'false');
    active?.dispose();
    active = undefined;
    menuTrigger.focus();
  });

  button.addEventListener('click', async () => {
    if (!panel.hidden) {
      screen.querySelector('textarea')?.focus();
      return;
    }
    panel.hidden = false;
    button.setAttribute('aria-expanded', 'true');
    active = openShell(vm, localize, screen);
  });

  const popout = document.querySelector('#popout-terminal');
  const popupStatus = document.querySelector('#terminal-popup-status');
  popout.textContent = localize('別ウインドウで開く', 'Open in new window');
  let popup;
  function closePopup() {
    if (popup && !popup.closed) popup.close();
    popup = undefined;
  }
  window.addEventListener('pagehide', closePopup);
  vm.exited.then(closePopup);

  popout.addEventListener('click', () => {
    if (popup && !popup.closed) {
      popup.focus();
      return;
    }
    const child = window.open('', '_blank', 'popup,width=900,height=560');
    if (!child) {
      popupStatus.hidden = false;
      popupStatus.textContent = localize('ポップアップがブロックされました。', 'The popup was blocked.');
      return;
    }
    popupStatus.hidden = true;
    popup = child;
    const doc = child.document;
    doc.documentElement.lang = document.documentElement.lang;
    doc.title = localize('ゲストのターミナル', 'Guest terminal');
    const stylesheet = doc.createElement('link');
    stylesheet.rel = 'stylesheet';
    stylesheet.href = new URL('./xterm.css', import.meta.url).href;
    doc.head.append(stylesheet);
    doc.body.append(doc.importNode(document.querySelector('#terminal-popup-template').content, true));
    doc.querySelector('#popup-title').textContent = doc.title;
    enableFileDrop(vm, localize, child);
    const session = openShell(vm, localize, doc.querySelector('#popup-screen'));
    child.addEventListener('pagehide', () => {
      session.dispose();
      if (popup === child) popup = undefined;
    }, { once: true });
    child.focus();
  });
}
