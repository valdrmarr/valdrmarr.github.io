// Runs at document start only in the first-party bundled page.
(() => {
  'use strict';
  if (location.protocol !== 'ironclub:' || location.host !== 'localhost') return;
  const server = 'https://iron-joker.youngcarp32.chatgpt.site';
  const send = (action, fields = {}) => window.webkit.messageHandlers.club.postMessage({action, ...fields});
  // Some engines treat custom-scheme query changes as a new document.
  // Keep the live table and its save even if its address cannot be shortened.
  const setState = history.replaceState.bind(history);
  history.replaceState = (state, title, href) => {
    if (href == null) return setState(state, title);
    try { return setState(state, title, href); }
    catch (error) {
      const target = new URL(href, location.href);
      if (error.name !== 'SecurityError' || target.protocol !== location.protocol ||
          target.host !== location.host || target.pathname !== location.pathname ||
          target.username || target.password) throw error;
      return setState(state, title);
    }
  };
  const localFetch = window.fetch.bind(window);
  const api = /^\/api\/(?:table\/S[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}|account\/(?:create|login|me|save|sessions|revoke|logout|delete))$/;
  // No arbitrary URL, request headers, cookies or response headers cross the bridge.
  window.fetch = async (input, options = {}) => {
    const url = new URL(input instanceof Request ? input.url : input, document.baseURI);
    const local = url.protocol === 'ironclub:' && url.host === 'localhost';
    if (url.username || url.password) throw new TypeError('Недопустимый адрес');
    if (!url.pathname.startsWith('/api/')) {
      if (local || url.protocol === 'blob:' || url.protocol === 'data:') return localFetch(input, options);
      throw new TypeError('Внешний ресурс недоступен');
    }
    const headers = new Headers(options.headers);
    if ((!local && url.origin !== server) || url.search || url.hash || !api.test(url.pathname) ||
        options.method !== 'POST' || headers.get('Content-Type')?.split(';')[0] !== 'application/json' ||
        typeof options.body !== 'string') throw new TypeError('Недопустимый запрос');
    const signal = options.signal;
    if (signal?.aborted) throw new DOMException('Отменено', 'AbortError');
    const result = await send('post', {
      path: url.pathname, body: options.body, authorization: headers.get('Authorization') || ''
    });
    if (signal?.aborted) throw new DOMException('Отменено', 'AbortError');
    return new Response(result.text, {status: result.status, headers: {'Content-Type': 'application/json'}});
  };

  const rotate = mode => send('orientation', {mode});
  // The shared table already uses this orientation API on mobile.
  window.Capacitor = {
    isNativePlatform: () => true,
    Plugins: {TableOrientation: {setOrientation: ({orientation}) => rotate(orientation)}}
  };
  if (!navigator.vibrate) Object.defineProperty(navigator, 'vibrate', {value(duration) {
    if (+duration > 0 && !document.hidden) send('impact').catch(() => {});
    return true;
  }});
  window.clubInsets = (top, right, bottom, left) => {
    const style = document.documentElement.style;
    for (const [edge, short, value] of [['top','top',top],['right','r',right],['bottom','bottom',bottom],['left','l',left]]) {
      const px = 'max(' + value + 'px,env(safe-area-inset-' + edge + ',0px))';
      style.setProperty('--' + short, px);
      style.setProperty('--safe-' + edge, px);
    }
  };

  window.clubBack = () => {
    const focus = document.activeElement;
    if (focus?.matches('input:not([type=range]), textarea, [contenteditable=true]')) { focus.blur(); return; }
    if (document.getElementById('app')) {
      document.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true, cancelable: true}));
      return;
    }
    const dialog = focus?.closest('dialog[open]') || Array.from(document.querySelectorAll('dialog[open]')).pop();
    if (dialog) {
      if (dialog.dispatchEvent(new Event('cancel', {cancelable: true}))) dialog.close();
      return;
    }
    const target = {room:'room-back', watch:'watch-exit', game:'rules-open'}[document.body.dataset.screen];
    if (target) document.getElementById(target)?.click();
  };

  document.addEventListener('DOMContentLoaded', () => {
    const root = document.getElementById('app');
    if (root) {
      const frame = document.getElementById('game');
      let previous;
      const sync = () => {
        let mode = 'auto';
        try { mode = localStorage.getItem('iron-joker.orientation.v1') || mode; } catch {}
        if (previous !== mode) rotate(mode).catch(() => {});
        previous = mode;
      };
      new MutationObserver(sync).observe(frame, {attributes: true, attributeFilter:['class']});
      sync();
    }
    const share = document.getElementById('room-copy-link');
    if (share) {
      share.textContent = 'Поделиться';
      share.addEventListener('click', event => {
        event.stopImmediatePropagation();
        const code = document.getElementById('room-code').textContent.trim();
        send('share', {code}).catch(() => {
          document.getElementById('room-copy-status').textContent = 'Выделите и отправьте код стола.';
        });
      }, true);
    }
  });
  document.addEventListener('click', async event => {
    const link = event.target.closest('a#sheet-png');
    if (!link || link.protocol !== 'blob:') return;
    event.preventDefault();
    try {
      const blob = await (await localFetch(link.href)).blob();
      const png = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = reject;
        reader.onload = () => resolve(reader.result.split(',')[1]);
        reader.readAsDataURL(blob);
      });
      await send('score', {png});
    } catch {
      document.getElementById('sheet-export-note').textContent = 'Удерживайте изображение для сохранения.';
    }
  }, true);
})();
