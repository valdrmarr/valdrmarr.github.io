(() => {
  'use strict';
  // Only the direct Android package loads this script. The download destination
  // never comes from a message or from the release description.
  const apk = 'https://github.com/valdrmarr/valdrmarr.github.io/releases/download/android-latest/Iron-Joker.apk';
  const key = 'ij.direct.newer.7017';
  const pattern = /^ij-direct:7017:([1-9][0-9]{0,9}):([0-9]{1,5}\.[0-9]{1,5}\.[0-9]{1,5})$/;
  let next = '', port, pending, sent, dialog, status, details, download, retry;

  function paint() {
    const tools = document.querySelector('#app .lobby .homeTools');
    const settings = document.querySelector('#app .v-settings .settings section');
    if (!tools && !settings) return;
    let button = document.querySelector('#app #ij-download');
    if (!button) {
      button = document.createElement('button');
      button.type = 'button';
      button.id = 'ij-download';
      button.setAttribute('aria-label', 'Обновить');
      button.addEventListener('click', open);
      (tools || settings).prepend(button);
    }
    tools?.closest('header')?.classList.add('has-update');
    button.classList.toggle('ij-new', !!next);
    button.textContent = next && settings ? 'Обновить до ' + next : 'Обновить';
  }

  function apply(message, persist) {
    const match = typeof message === 'string' && pattern.exec(message);
    if (!match || Number(match[1]) > 2147483647) return false;
    next = Number(match[1]) > 7017 ? match[2] : '';
    if (persist) {
      try {
        if (next) localStorage.setItem(key, JSON.stringify({message, time: Date.now()}));
        else localStorage.removeItem(key);
      } catch {}
    }
    paint();
    return true;
  }

  function finish(message) {
    if (!pending) return;
    clearTimeout(pending);
    pending = sent = null;
    const ok = apply(message, true);
    if (!dialog?.open) return;
    status.textContent = !ok ? 'Не удалось проверить версию' :
      next ? 'Доступна версия ' + next : 'Установлена последняя версия';
    details.textContent = !ok ? 'Проверьте подключение к интернету или скачайте APK с GitHub.' :
      next ? 'Откройте скачанный APK и нажмите «Обновить». Удалять игру не нужно.' : '';
    retry.hidden = ok;
    download.hidden = ok && !next;
    download.textContent = ok ? 'Скачать APK ' + next : 'Скачать APK с GitHub';
  }

  function send() {
    if (!port || !pending || sent === port) return;
    try {
      port.postMessage('check');
      sent = port;
    } catch { finish('error'); }
  }

  function check() {
    status.textContent = 'Проверяем версию…';
    details.textContent = '';
    retry.hidden = download.hidden = true;
    if (!pending) pending = setTimeout(() => finish('error'), 15000);
    send();
  }

  function open() {
    if (dialog?.open) return;
    const box = dialog = document.createElement('dialog');
    box.id = 'ij-version';
    box.setAttribute('aria-labelledby', 'ij-version-title');
    function add(tag, text) {
      const el = document.createElement(tag);
      el.textContent = text;
      box.append(el);
      return el;
    }
    add('h2', 'Обновление игры').id = 'ij-version-title';
    add('p', 'Ирон Джокер · Android 0.7.17');
    status = add('strong', '');
    status.setAttribute('role', 'status');
    details = add('p', '');
    retry = add('button', 'Повторить проверку');
    retry.type = 'button';
    retry.onclick = check;
    download = add('a', '');
    download.href = apk;
    download.rel = 'noopener noreferrer';
    const close = add('button', 'Закрыть');
    close.type = 'button';
    close.onclick = () => box.close();
    box.addEventListener('close', () => {
      if (dialog === box) dialog = null;
      box.remove();
    }, {once: true});
    document.body.append(box);
    check();
    box.showModal();
  }

  try {
    const saved = JSON.parse(localStorage.getItem(key));
    const age = Date.now() - saved?.time;
    if (age >= 0 && age < 86400000) apply(saved.message, false);
  } catch {}

  window.addEventListener('message', event => {
    if (event.source && event.source !== window) return;
    if (event.data === 'ij-update-port' && event.ports?.length === 1) {
      port?.close();
      const channel = port = event.ports[0];
      channel.onmessage = ({data}) => {
        if (port !== channel) return;
        if (data === 'ij-update-probe') channel.postMessage('ready');
        else if (sent === channel) finish(data);
      };
      channel.postMessage('ready');
      send();
    } else if (!pending) apply(event.data, true);
  });
  window.IJDirect = Object.freeze({paint});
})();
