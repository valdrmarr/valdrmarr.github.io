(() => {
  'use strict';
  // This script runs only in the direct package. The WebView never fetches a
  // remote script or accepts a download URL from a server or a message.
  const link = 'https://github.com/valdrmarr/valdrmarr.github.io/releases/download/android-latest/Iron-Joker.apk';
  const releases = 'https://github.com/valdrmarr/valdrmarr.github.io/releases/tag/android-latest';
  const key = 'ij.direct.newer.7010';
  const pattern = /^ij-direct:7010:([1-9][0-9]{0,9}):([0-9]{1,5}\.[0-9]{1,5}\.[0-9]{1,5})$/;
  let next = '';
  function paint() {
    // Never place a download prompt over the table.
    const tools = document.querySelector('.lobby .homeTools');
    const settings = document.querySelector('.v-settings .settings section');
    if (!tools && !settings) return;
    let button = document.querySelector('#ij-download');
    if (!next && tools) {
      button?.remove();
      tools.closest('header').classList.remove('has-update');
      return;
    }
    if (!button) {
      button = document.createElement('a');
      button.id = 'ij-download';
      button.rel = 'noopener noreferrer';
      (tools || settings).prepend(button);
    }
    tools?.closest('header').classList.add('has-update');
    button.href = next ? link : releases;
    button.textContent = next ? (tools ? 'Обновить' : 'Обновить до ' + next + ' с GitHub') : 'Версии APK на GitHub';
    button.setAttribute('aria-label', next ? 'Обновить до ' + next + ' с GitHub' : button.textContent);
  }
  function apply(message, persist) {
    if (typeof message !== 'string') return;
    const match = pattern.exec(message);
    if (!match || Number(match[1]) > 2147483647) return;
    next = Number(match[1]) > 7010 ? match[2] : '';
    if (persist) {
      try {
        if (next) localStorage.setItem(key, JSON.stringify({message, time: Date.now()}));
        else localStorage.removeItem(key);
      } catch {}
    }
    paint();
  }
  try {
    const saved = JSON.parse(localStorage.getItem(key));
    const age = Date.now() - saved?.time;
    if (age >= 0 && age < 86400000) apply(saved.message, false);
  } catch {}
  window.addEventListener('message', event => {
    if (event.source && event.source !== window) return;
    apply(event.data, true);
  });
  window.IJDirect = Object.freeze({paint});
})();
