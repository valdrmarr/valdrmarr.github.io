(() => {
  "use strict";

  const copy = document.querySelector(".copy");
  const code = document.querySelector("code");
  const status = document.querySelector("details [role=status]");
  if (navigator.clipboard && navigator.clipboard.writeText) {
    copy.hidden = false;
    copy.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(code.textContent.trim());
        status.textContent = "Скопировано";
      } catch {
        const range = document.createRange();
        range.selectNodeContents(code);
        const selection = window.getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
        status.textContent = "Скопируй выделенный текст вручную.";
      }
    });
  }

  // The anchors still open the full-size files in browsers without native dialogs.
  const viewer = document.querySelector("dialog");
  if (typeof viewer.showModal !== "function") return;
  const shots = Array.from(document.querySelectorAll(".shot"));
  const preview = viewer.querySelector("img");
  const caption = viewer.querySelector(".controls span");
  let current = 0;
  function show(index) {
    current = (index + shots.length) % shots.length;
    const target = shots[current];
    preview.src = target.href;
    preview.alt = target.querySelector("img").alt;
    caption.textContent = target.querySelector("span").textContent;
  }

  shots.forEach((shot, index) => {
    shot.setAttribute("aria-haspopup", "dialog");
    shot.addEventListener("click", event => {
      if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
      event.preventDefault();
      show(index);
      viewer.showModal();
    });
  });

  viewer.querySelector(".prev").addEventListener("click", () => show(current - 1));
  viewer.querySelector(".next").addEventListener("click", () => show(current + 1));
  viewer.querySelector(".close").addEventListener("click", () => viewer.close());
  viewer.addEventListener("click", event => {
    if (event.target === viewer) viewer.close();
  });
  viewer.addEventListener("keydown", event => {
    if (event.key === "ArrowRight") show(current + 1);
    if (event.key === "ArrowLeft") show(current - 1);
  });

  let start;
  preview.addEventListener("touchstart", event => {
    start = event.touches.length === 1 ? event.touches[0] : null;
  }, {passive: true});
  preview.addEventListener("touchend", event => {
    if (!start) return;
    const dx = event.changedTouches[0].clientX - start.clientX;
    const dy = event.changedTouches[0].clientY - start.clientY;
    if (Math.abs(dx) > 46 && Math.abs(dx) > Math.abs(dy) * 1.5) show(current + (dx > 0 ? -1 : 1));
    start = null;
  }, {passive: true});
})();
