import type { Track } from "./data";
import { DotChart, type Dot, type Label } from "./dots";
import { MAP, RAMP_GRADIENT, ramp, SPECIES, speciesById, type SpeciesId } from "./palette";

const HEADING = "#e6dcef"; // species names are plain text: colour in this chart means speed only

const nf = new Intl.NumberFormat("en-US");
const DAY_MS = 864e5;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const COLS = 7; // each month is a small calendar block: 7 dots across, 5 down
const ROWS = 5;
const NO_SPEED_COLOR = "#3a1f55";

interface DayCell {
  whales: number;
  speedSum: number;
  speedN: number;
}

interface Band {
  species: SpeciesId;
  year: number;
  /** Keyed by month * 32 + day of month. */
  days: Map<number, DayCell>;
}

interface Hover {
  species: SpeciesId;
  year: number;
  month: number;
  day: number;
  whales: number;
  speed: number | null;
}

const toRad = (d: number) => (d * Math.PI) / 180;
function haversineKm(a: [number, number, number], b: [number, number, number]): number {
  const dLat = toRad(b[1] - a[1]);
  const dLon = toRad(b[0] - a[0]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a[1])) * Math.cos(toRad(b[1])) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

function buildBands(tracks: Track[]): Band[] {
  const bands = new Map<string, Band>();
  for (const t of tracks) {
    const start = Date.parse(`${t.start}T00:00:00Z`);
    for (const seg of t.segs) {
      let prev: [number, number, number] | null = null;
      for (const fix of seg) {
        const date = new Date(start + fix[2] * DAY_MS);
        const year = date.getUTCFullYear();
        const key = `${t.sp}|${year}`;
        let band = bands.get(key);
        if (!band) bands.set(key, (band = { species: t.sp, year, days: new Map() }));
        const dayKey = date.getUTCMonth() * 32 + date.getUTCDate();
        let cell = band.days.get(dayKey);
        if (!cell) band.days.set(dayKey, (cell = { whales: 0, speedSum: 0, speedN: 0 }));
        cell.whales++;
        if (prev) {
          const gap = fix[2] - prev[2];
          if (gap >= 1 && gap <= 3) {
            cell.speedSum += haversineKm(prev, fix) / gap;
            cell.speedN++;
          }
        }
        prev = fix;
      }
    }
  }
  const order = (id: SpeciesId) => SPECIES.findIndex((s) => s.id === id);
  return [...bands.values()].sort((a, b) => order(a.species) - order(b.species) || a.year - b.year);
}

export function mountFlow(root: HTMLElement, tracks: Track[]): void {
  const bands = buildBands(tracks);
  const cells = bands.flatMap((b) => [...b.days.values()]);
  const maxWhales = Math.max(...cells.map((c) => c.whales));
  const speeds = cells.filter((c) => c.speedN > 0).map((c) => c.speedSum / c.speedN).sort((a, b) => a - b);
  const speedMax = speeds[Math.floor(speeds.length * 0.95)] ?? 1;

  const present = SPECIES.filter((sp) => bands.some((b) => b.species === sp.id));
  const shown = new Set<SpeciesId>(present.map((sp) => sp.id));
  const whalesOf = (id: SpeciesId) => tracks.filter((t) => t.sp === id).length;

  root.innerHTML = `
    <div class="panel-head">
      <h2>When tags were reporting</h2>
      <p>One block per species, one row per year, one small calendar per month and one dot per day. Dot size is how many whales were tracked that day. Colour is how far they moved, from slow purple to fast yellow.</p>
    </div>
    <div class="map-controls">
      <div class="chips" role="group" aria-label="Species shown">
        ${present.map((sp) => `<button class="chip" type="button" data-show="${sp.id}" aria-pressed="true">${sp.label}<small>${whalesOf(sp.id)} tags</small></button>`).join("")}
      </div>
      <div class="scale" aria-hidden="true"><span>slow</span><i style="background:${RAMP_GRADIENT}"></i><span>${Math.round(speedMax)}+ km per day</span></div>
    </div>
    <div class="scroll"><div class="stage flow-stage"></div></div>
    <p class="fine">Blank dots are days with no tag reporting. Tags were fitted in different seasons, so this shows when tagging happened as much as when whales move. Humpback tags, for example, were mostly fitted in the southern summer. Use the species buttons to show one block at a time.</p>`;

  const chart = new DotChart<Hover>({
    stage: root.querySelector<HTMLElement>(".flow-stage")!,
    ariaLabel: "Calendar dot grid of whale tracking days per species and year, sized by whales tracked and coloured by speed",
    layout(width) {
      const labelW = width < 640 ? 52 : 72;
      const plotW = width - labelW - 8;
      const gap = Math.max(6, plotW * 0.01);
      const blockW = (plotW - 11 * gap) / 12;
      const pitch = blockW / COLS;
      const blockH = pitch * ROWS;
      const headerH = 28;
      const groupH = 34; // species heading above each block of years
      const bandH = blockH + Math.max(10, pitch * 0.9);
      const dots: Dot<Hover>[] = [];
      const labels: Label[] = MONTHS.map((m, i) => ({ x: labelW + i * (blockW + gap), y: headerH / 2, text: m, color: MAP.label }));

      let y0 = headerH;
      bands
        .filter((band) => shown.has(band.species))
        .forEach((band, bi, visibleBands) => {
          if (bi === 0 || visibleBands[bi - 1].species !== band.species) {
            const sp = speciesById(band.species);
            labels.push({ x: 0, y: y0 + groupH / 2 + 4, text: sp.label.toUpperCase(), color: HEADING, font: "700 12px ui-monospace, 'SF Mono', Menlo, Consolas, monospace" });
            y0 += groupH;
          }
          const top = y0;
          y0 += bandH;
          labels.push({ x: 0, y: top + blockH / 2, text: String(band.year), color: MAP.label });
          for (let month = 0; month < 12; month++) {
            const length = new Date(Date.UTC(band.year, month + 1, 0)).getUTCDate();
            const left = labelW + month * (blockW + gap);
            for (let day = 1; day <= length; day++) {
              const slot = day - 1;
              const x = left + ((slot % COLS) + 0.5) * pitch;
              const y = top + (Math.floor(slot / COLS) + 0.5) * pitch;
              const cell = band.days.get(month * 32 + day);
              if (!cell) {
                dots.push({ x, y, r: Math.max(0.7, pitch * 0.07), color: MAP.emptyDot });
                continue;
              }
              const speed = cell.speedN > 0 ? cell.speedSum / cell.speedN : null;
              const size = Math.sqrt(cell.whales / maxWhales);
              dots.push({
                x,
                y,
                r: pitch * (0.17 + 0.3 * size),
                color: speed === null ? NO_SPEED_COLOR : ramp(Math.min(1, speed / speedMax)),
                data: { species: band.species, year: band.year, month, day, whales: cell.whales, speed },
              });
            }
          }
        });
      return { height: Math.ceil(y0 + 4), dots, labels, hitRadius: Math.max(5, pitch * 0.55) };
    },
    tooltip(h) {
      const sp = speciesById(h.species);
      return `<strong>${sp.label}</strong>
        <span>${h.day} ${MONTHS[h.month]} ${h.year}</span>
        <span>${nf.format(h.whales)} ${h.whales === 1 ? "whale" : "whales"} tracked</span>
        <span>${h.speed === null ? "first fix, no speed yet" : `${nf.format(Math.round(h.speed))} km per day on average`}</span>`;
    },
  });

  root.querySelectorAll<HTMLButtonElement>("[data-show]").forEach((btn) =>
    btn.addEventListener("click", () => {
      const id = btn.dataset.show as SpeciesId;
      if (shown.has(id) && shown.size === 1) return; // keep at least one block on screen
      if (shown.has(id)) shown.delete(id);
      else shown.add(id);
      btn.setAttribute("aria-pressed", String(shown.has(id)));
      chart.refresh();
    }),
  );
}
