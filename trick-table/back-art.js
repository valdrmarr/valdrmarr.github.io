// The back is a two-way print. Its linework has no SVG fragment references,
// so a moving card can clone it even while the deck is hidden or replaced.
window.TableBack = (() => {
  "use strict";

  function engravedField() {
    const diamonds = [];
    const flowers = [];
    const lozenges = [];
    // Work around the centre of the field so both ends of the card match.
    for (let row = -9; row <= 9; row++) {
      const y = 62 + row * 7;
      const offset = Math.abs(row % 2) * 5;
      for (let column = -5; column <= 4; column++) {
        const x = 39 + column * 10 + offset;
        if (x < -5 || x > 83) continue;
        // Draw only the two lower edges. Adjacent rows complete each diamond.
        diamonds.push(`M${x - 5} ${y}l5 7 5-7`);
        if (offset) {
          flowers.push(`M${x} ${y - 2.6}q1.35 1.7 .55 2.15 1.2-.65 2 .45-.8 1.1-2 .45.8.45-.55 2.15-1.35-1.7-.55-2.15-1.2.65-2-.45.8-1.1 2-.45-.8-.45.55-2.15Z`);
        } else {
          lozenges.push(`M${x} ${y - 1.8}l1.05 1.8-1.05 1.8-1.05-1.8Z`);
        }
      }
    }
    return `
      <path d="${diamonds.join("")}" fill="none" stroke="#dc8891" stroke-width=".58"/>
      <path d="${flowers.join("")}" fill="#f1bbb4"/>
      <path d="${lozenges.join("")}" fill="#e69d9d"/>`;
  }

  const template = document.createElement("template");
  template.innerHTML = `
    <svg xmlns="http://www.w3.org/2000/svg" class="card-print" viewBox="0 0 100 146" aria-hidden="true" focusable="false">
      <rect width="100" height="146" rx="5.6" fill="#fffcf3"/>
      <rect x="4.5" y="4.5" width="91" height="137" rx="3.1" fill="#97273d"/>
      <rect x="6" y="6" width="88" height="134" rx="2.1" fill="none" stroke="#f8d3c4" stroke-width=".85"/>
      <rect x="8" y="8" width="84" height="130" rx="1" fill="none" stroke="#e9b4a9" stroke-width=".5"/>
      <rect x="10.5" y="10.5" width="79" height="125" fill="#ad3247" stroke="#f3c1b2" stroke-width=".7"/>
      <svg x="11" y="11" width="78" height="124" viewBox="0 0 78 124" overflow="hidden">
        ${engravedField()}
      </svg>
    </svg>`;
  const plate = template.content.firstElementChild;
  return Object.freeze({art: () => plate.cloneNode(true)});
})();
