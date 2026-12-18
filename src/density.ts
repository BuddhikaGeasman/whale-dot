import { geoEquirectangular, geoPath } from "d3-geo";
import type { DensityFile } from "./data";
import { DotChart, type Dot, type Label } from "./dots";
import { land } from "./land";
import type { WhaleSounds } from "./audio";
import { mountNowPlaying } from "./now-playing";
import { MAP, RAMP_GRADIENT, ramp, WHALES, whaleById, type WhaleId } from "./palette";

const nf = new Intl.NumberFormat("en-US");
const TOP_LAT = 85;
const BOTTOM_LAT = -80;
const MERGE = 2; // OBIS cells are 1.40625 degrees; merge 2x2 so dots are big enough to read

interface Patch {
  lon0: number;
  lon1: number;
  lat0: number;
  lat1: number;
  n: number;
  share: number;
  busierThan: number;
}

const degrees = (v: number, pos: string, neg: string) => `${Math.abs(Math.round(v * 10) / 10)}°${v >= 0 ? pos : neg}`;

function mergeCells(data: DensityFile, id: WhaleId): { patches: Patch[]; max: number } {
  const size = data.cellDegrees * MERGE;
  const bins = new Map<string, { col: number; row: number; n: number }>();
  for (const [lon, lat, n] of data.species[id].cells) {
    if (lat > TOP_LAT || lat < BOTTOM_LAT) continue;
    const col = Math.floor((lon + 180) / size);
    const row = Math.floor((TOP_LAT - lat) / size);
    const bin = bins.get(`${col}:${row}`);
    if (bin) bin.n += n;
    else bins.set(`${col}:${row}`, { col, row, n });
  }
  const sorted = [...bins.values()].sort((a, b) => a.n - b.n);
  const total = sorted.reduce((sum, b) => sum + b.n, 0);
  const patches = sorted.map((b, rank) => {
    const lon0 = -180 + b.col * size;
    const lat1 = TOP_LAT - b.row * size;
    return { lon0, lon1: lon0 + size, lat0: lat1 - size, lat1, n: b.n, share: b.n / total, busierThan: rank / sorted.length };
  });
  return { patches, max: sorted.at(-1)!.n };
}

export function mountDensity(root: HTMLElement, data: DensityFile, sounds: WhaleSounds): void {
  let active: WhaleId = "humpback";
  const merged = new Map(WHALES.map((w) => [w.id, mergeCells(data, w.id)]));

  root.innerHTML = `
    <div class="panel-head">
      <h2>Where whales are seen</h2>
      <p>Each dot is a patch of ocean about ${(data.cellDegrees * MERGE).toFixed(1)}° wide. Bigger, warmer dots hold more sighting and survey records. Hover a dot for the details, and to hear that species.</p>
    </div>
    <div class="map-controls">
      <div class="chips" role="group" aria-label="Species">
        ${WHALES.map(
          (w) =>
            `<button class="chip" type="button" data-density="${w.id}" aria-pressed="${w.id === active}">${w.label}<small>${nf.format(data.species[w.id].records)}</small></button>`,
        ).join("")}
      </div>
      <div class="scale" aria-hidden="true"><span>few records</span><i style="background:${RAMP_GRADIENT}"></i><span>many</span></div>
    </div>
    <div class="stage"></div>
    <p class="now-playing"></p>
    <p class="fine" data-silent hidden>There is no open recording of a gray whale, so this species is silent.</p>
    <p class="fine">Right whale here means the North Atlantic right whale. Counts are OBIS records per grid cell, shown on a log scale. Records come from many surveys, so dots show where people looked as well as where whales are.</p>`;

  const chart = new DotChart<Patch>({
    stage: root.querySelector<HTMLElement>(".stage")!,
    ariaLabel: "Dot-matrix map of whale records per patch of ocean",
    layout(width) {
      const height = Math.round((width * (TOP_LAT - BOTTOM_LAT)) / 360);
      const { patches, max } = merged.get(active)!;
      const cell = (data.cellDegrees * MERGE * width) / 360;
      const rMax = cell * 0.52;
      const rMin = Math.max(0.9, cell * 0.12);
      const logMax = Math.log10(1 + max);
      const dots: Dot<Patch>[] = patches.map((p) => {
        const t = Math.log10(1 + p.n) / logMax;
        return {
          x: (((p.lon0 + p.lon1) / 2 + 180) / 360) * width,
          y: ((TOP_LAT - (p.lat0 + p.lat1) / 2) / (TOP_LAT - BOTTOM_LAT)) * height,
          r: rMin + (rMax - rMin) * t,
          color: ramp(t),
          data: p,
        };
      });
      const labels: Label[] = [60, 30, 0, -30, -60].map((lat) => ({
        x: 8,
        y: ((TOP_LAT - lat) / (TOP_LAT - BOTTOM_LAT)) * height - 8,
        text: lat === 0 ? "0°" : degrees(lat, "N", "S"),
        color: "rgba(141,131,152,0.7)",
      }));
      return { height, dots, labels, hitRadius: Math.max(7, cell * 0.6) };
    },
    underlay(ctx, width, height) {
      const k = width / (2 * Math.PI);
      const projection = geoEquirectangular().scale(k).translate([width / 2, (TOP_LAT * Math.PI * k) / 180]);
      ctx.beginPath();
      geoPath(projection, ctx)(land);
      ctx.fillStyle = MAP.land;
      ctx.fill();
      ctx.strokeStyle = MAP.landLine;
      ctx.lineWidth = 0.7;
      ctx.stroke();
      ctx.strokeStyle = MAP.grid;
      ctx.beginPath();
      for (const lat of [60, 30, 0, -30, -60]) {
        const y = ((TOP_LAT - lat) / (TOP_LAT - BOTTOM_LAT)) * height;
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
      }
      ctx.stroke();
    },
    tooltip(p) {
      const sp = whaleById(active);
      return `<strong>${sp.label}</strong>
        <span>${degrees(p.lat0, "N", "S")} to ${degrees(p.lat1, "N", "S")}, ${degrees(p.lon0, "E", "W")} to ${degrees(p.lon1, "E", "W")}</span>
        <span>${nf.format(p.n)} records</span>
        <span>${p.share < 0.0001 ? "under 0.01" : (p.share * 100).toFixed(p.share < 0.01 ? 2 : 1)}% of all mapped records</span>
        <span>Busier than ${Math.round(p.busierThan * 100)}% of mapped patches</span>`;
    },
    onHover: (patch) => (patch ? sounds.play(active) : sounds.stop()),
  });
  mountNowPlaying(root.querySelector<HTMLElement>(".now-playing")!, sounds, "dot");
  const silentNote = root.querySelector<HTMLElement>("[data-silent]")!;

  root.querySelectorAll<HTMLButtonElement>("[data-density]").forEach((btn) =>
    btn.addEventListener("click", () => {
      active = btn.dataset.density as WhaleId;
      sounds.stop();
      silentNote.hidden = sounds.credit(active) !== undefined;
      root.querySelectorAll<HTMLButtonElement>("[data-density]").forEach((b) => b.setAttribute("aria-pressed", String(b === btn)));
      chart.refresh();
    }),
  );
}
