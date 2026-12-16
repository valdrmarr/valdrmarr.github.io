// Compatibility for older WebKit. Native implementations always take precedence.
(function () {
  "use strict";

  function define(target, name, value) {
    if (!(name in target)) {
      Object.defineProperty(target, name, { value: value, writable: true, configurable: true });
    }
  }
  define(Object, "hasOwn", function (object, key) {
    return Object.prototype.hasOwnProperty.call(object, key);
  });
  define(Array.prototype, "at", function (index) {
    var i = Math.trunc(Number(index) || 0);
    if (i < 0) i += this.length;
    return i < 0 || i >= this.length ? undefined : this[i];
  });
  [Element.prototype, DocumentFragment.prototype].forEach(function (prototype) {
    define(prototype, "replaceChildren", function () {
      var fragment = document.createDocumentFragment();
      fragment.append.apply(fragment, arguments);
      this.textContent = "";
      this.appendChild(fragment);
    });
  });

  var root = document.documentElement;
  var legacyHeight = !CSS.supports("height", "100dvh");
  var legacyTable = !CSS.supports("height", "1cqh");
  var table;
  var scheduled = false;

  function measureTable() {
    if (!table) return;
    var height = table.clientHeight;
    if (!height) return;
    var wide = height <= 700 && table.clientWidth >= height * 1.15;
    var unit = height / 100 + "px";
    if (table.style.getPropertyValue("--felt-unit") !== unit) table.style.setProperty("--felt-unit", unit);
    table.classList.toggle("wide-felt", wide);
    table.classList.toggle("short-felt", wide && height <= 300);
  }
  function measure() {
    scheduled = false;
    if (legacyHeight && window.innerHeight) {
      var value = window.innerHeight + "px";
      if (root.style.getPropertyValue("--screen-height") !== value) root.style.setProperty("--screen-height", value);
    }
    if (legacyTable) measureTable();
  }
  if (legacyHeight || legacyTable) {
    measure();
    var queueMeasure = function () {
      if (scheduled) return;
      scheduled = true;
      requestAnimationFrame(measure);
    };
    window.addEventListener("resize", queueMeasure);
    window.addEventListener("pageshow", queueMeasure);
    window.addEventListener("orientationchange", queueMeasure);
  }

  // The markup uses only modal dialogs, including nested settings and pickers.
  function installDialogs() {
    if (document.createElement("dialog").showModal) return;
    var stack = [];
    var focusable = "button:enabled,input:enabled,select:enabled,a[href],summary,[tabindex]";
    function current() { return stack[stack.length - 1]; }
    function focus(dialog) {
      var target = dialog.querySelector("[autofocus]") || dialog.querySelector(focusable);
      if (!target || !target.getClientRects().length) target = dialog;
      target.focus({ preventScroll: true });
    }
    function update() {
      root.classList.toggle("has-modal", !!stack.length);
      stack.forEach(function (dialog) {
        dialog.classList.toggle("active-modal", dialog === current());
      });
    }
    document.querySelectorAll("dialog").forEach(function (dialog) {
      dialog.setAttribute("role", "dialog");
      dialog.setAttribute("aria-modal", "true");
      dialog.tabIndex = -1;
      Object.defineProperty(dialog, "open", {
        configurable: true,
        get: function () { return this.hasAttribute("open"); }
      });
      var previous;
      dialog.showModal = function () {
        if (dialog.open) return;
        previous = document.activeElement;
        stack.push(dialog);
        dialog.setAttribute("open", "");
        update();
        focus(dialog);
      };
      dialog.close = function () {
        if (!dialog.open) return;
        var top = current() === dialog;
        stack.splice(stack.indexOf(dialog), 1);
        dialog.removeAttribute("open");
        dialog.classList.remove("active-modal");
        update();
        if (top && previous && previous.isConnected) previous.focus({ preventScroll: true });
        if (current() && !current().contains(document.activeElement)) focus(current());
        dialog.dispatchEvent(new Event("close"));
      };
    });
    document.addEventListener("focusin", function (event) {
      if (current() && !current().contains(event.target)) focus(current());
    });
    document.addEventListener("keydown", function (event) {
      var dialog = current();
      if (!dialog || event.key !== "Escape") return;
      event.preventDefault();
      if (dialog.dispatchEvent(new Event("cancel", { cancelable: true }))) dialog.close();
    });
    document.addEventListener("click", function (event) {
      var dialog = current();
      if (dialog && !dialog.contains(event.target)) {
        event.preventDefault();
        event.stopPropagation();
        if (dialog.dispatchEvent(new Event("cancel", { cancelable: true }))) dialog.close();
      }
    }, true);
  }

  // Older touch browsers can pan the document even with overflow hidden.
  // Cancel the browser's pan, never the events used by the card handlers.
  function installTableLock() {
    var locked = false;
    // Modern engines honour the fixed table and touch-action in hold.css.
    // Avoid a synchronous, document-wide scroll blocker on every drag sample.
    var needsPanGuard = !("PointerEvent" in window) || !CSS.supports("touch-action", "none") ||
      !CSS.supports("overscroll-behavior", "none");
    function preventPan(event) {
      if (!event.cancelable || event.touches.length !== 1) return;
      var target = event.target;
      if (target.closest && target.closest("dialog[open]")) return;
      var pane = target.closest && target.closest('#decision, #reactions-menu, .status-dock > [aria-live]');
      if (pane && (pane.scrollHeight > pane.clientHeight || pane.scrollWidth > pane.clientWidth)) return;
      event.preventDefault();
    }
    function syncLock() {
      var inGame = document.body.dataset.screen === "game";
      if (locked === inGame) return;
      locked = inGame;
      root.classList.toggle("table-active", locked);
      if (locked) {
        window.scrollTo(0, 0);
        if (needsPanGuard) document.addEventListener("touchmove", preventPan, {capture:true, passive:false});
      } else if (needsPanGuard) {
        document.removeEventListener("touchmove", preventPan, true);
      }
    }
    new MutationObserver(syncLock).observe(document.body, {
      attributes:true, attributeFilter:["data-screen"]
    });
    syncLock();
  }

  function init() {
    installDialogs();
    installTableLock();
    if (!legacyTable) return;
    table = document.querySelector(".felt-body");
    if (!table) return;
    measureTable();
    if (window.ResizeObserver) {
      new ResizeObserver(measureTable).observe(table);
    } else {
      new MutationObserver(measureTable).observe(document.getElementById("game"), {
        attributes: true, attributeFilter: ["hidden", "data-format", "data-phase"]
      });
    }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
}());
