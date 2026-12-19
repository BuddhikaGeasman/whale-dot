/**
 * A humpback whale cut from layered paper, facing right. Drawn in a 400 by 180 box.
 * Each layer sits a few units under the one above it, so the shapes read as stacked card.
 */
const BODY =
  "M66 90 C108 82 152 54 212 50 C226 38 242 40 250 50 C302 38 366 46 388 82 C398 98 390 114 372 122 C330 156 250 158 196 140 C140 124 96 110 66 102 Q60 96 66 90 Z";
const BELLY =
  "M386 102 C388 112 382 118 372 122 C330 156 250 158 196 140 C140 124 96 110 66 102 C112 106 160 112 222 114 C292 116 352 112 386 102 Z";
const TAIL = "M76 90 C50 80 30 62 6 52 C12 70 22 84 36 96 C22 102 8 114 2 134 C30 126 54 114 76 102 Z";
const FLIPPER = "M246 128 C232 160 198 186 166 178 C156 174 164 164 176 160 C202 150 218 134 232 120 Z";
const GROOVES = ["M310 122 C340 120 364 114 382 104", "M276 130 C316 134 354 126 376 112", "M240 130 C286 142 336 136 370 120"];
const BUMPS: [number, number][] = [
  [360, 58],
  [346, 55],
  [332, 54],
];

export interface CutoutOptions {
  /** Draws a paper spout above the blowhole, for the loading state. */
  spout?: boolean;
}

/** The whale as an SVG group centred on its middle, 400 units wide. Put it inside an svg. */
export function whaleCutoutGroup({ spout = false }: CutoutOptions = {}): string {
  return `<g class="cutout" transform="translate(-200 -90)">
    <g transform="translate(5 8)" fill="#1d1526">
      <path d="${BODY}"/><path d="${TAIL}"/><path d="${FLIPPER}"/>
    </g>
    <path d="${TAIL}" fill="#3a1a75"/>
    <path d="${FLIPPER}" fill="#b0356f"/>
    <path d="${BODY}" fill="#7a2f9e" stroke="#c56bd8" stroke-opacity="0.55" stroke-width="1.4"/>
    <path d="${BELLY}" fill="#f08a3a"/>
    ${GROOVES.map((d) => `<path d="${d}" fill="none" stroke="#b0356f" stroke-width="2" stroke-linecap="round"/>`).join("")}
    ${BUMPS.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="3" fill="#a343b8"/>`).join("")}
    <circle cx="350" cy="92" r="5.5" fill="#050407"/>
    <circle cx="352" cy="90" r="1.8" fill="#fff2c2"/>
    <path d="M374 108 C364 114 350 113 340 106" fill="none" stroke="#050407" stroke-width="2.4" stroke-linecap="round"/>
    <circle cx="344" cy="104" r="7" fill="#fbd367" opacity="0.28"/>
    ${
      spout
        ? `<g class="spout" fill="#fff2c2" transform="translate(292 44)">
            ${[-32, 0, 32]
              .map(
                (a, i) =>
                  `<g transform="rotate(${a})"><path class="drop d${i + 1}" d="M0 0 C-7 -12 -7 -26 0 -40 C7 -26 7 -12 0 0Z"/></g>`,
              )
              .join("")}
          </g>`
        : ""
    }
  </g>`;
}

/** A standalone whale for places that only need a picture. */
export function whaleCutoutSvg(options: CutoutOptions & { label?: string } = {}): string {
  const label = options.label ? `role="img" aria-label="${options.label}"` : `aria-hidden="true"`;
  return `<svg viewBox="-210 -140 420 240" ${label}>${whaleCutoutGroup(options)}</svg>`;
}
