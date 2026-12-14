// A two-way engraved back. Every line is self-contained when an animated card is cloned.
window.TableBack = (() => {
  "use strict";

  function diamondLattice() {
    const strokes = [];
    for (let x = -120; x <= 208; x += 8) {
      strokes.push(`M${x} 0l82 122m0-122L${x} 122`);
    }
    return strokes.join("");
  }

  const template = document.createElement("template");
  template.innerHTML = `
    <svg xmlns="http://www.w3.org/2000/svg" class="card-print" viewBox="0 0 100 146" aria-hidden="true" focusable="false">
      <rect width="100" height="146" rx="5.6" fill="#24292c"/>
      <rect x="3.5" y="3.5" width="93" height="139" rx="3" fill="none" stroke="#b49b6a" stroke-width=".9"/>
      <path d="M12 7h76l5 5v122l-5 5H12l-5-5V12Z" fill="none" stroke="#8d7852" stroke-width=".6"/>
      <svg x="10" y="12" width="80" height="122" viewBox="0 0 80 122" overflow="hidden">
        <path d="${diamondLattice()}" fill="none" stroke="#6a6457" stroke-width=".55"/>
      </svg>
      <path d="M50 10l5 5-5 5-5-5Zm0 116 5 5-5 5-5-5Z" fill="#262b2c" stroke="#af9667" stroke-width=".8"/>
      <path d="M50 39l26 34-26 34-26-34Z" fill="#24292c" stroke="#ad9568" stroke-width=".9"/>
      <path d="M50 45.5 71 73l-21 27.5L29 73Z" fill="none" stroke="#72674f" stroke-width=".65"/>
      <g fill="none" stroke="#b59d70" stroke-width=".8" stroke-linejoin="miter">
        <path d="m50 54 13.5 19L50 92l-13.5-19Zm0 0 5 19-5 19-5-19Z"/>
        <path d="M36.5 73H45m10 0h8.5"/>
      </g>
      <path d="m50 69 2.5 4-2.5 4-2.5-4Z" fill="#bba276"/>
    </svg>`;
  const plate = template.content.firstElementChild;
  return Object.freeze({art: () => plate.cloneNode(true)});
})();
