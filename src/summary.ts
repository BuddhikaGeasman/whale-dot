import { arc } from "d3-shape";
import { animate, countUp, easeOutCubic, whenVisible } from "./anim";
import type { Track } from "./data";
import { ramp, SPECIES, speciesById } from "./palette";

const nf = new Intl.NumberFormat("en-US");
const EARTH_CIRCUMFERENCE_KM = 40075;
const ARC_COUNT = 14;
const SWEEP = 1.5 * Math.PI; // a full-length bar sweeps 270 degrees
const COUNT_MS = 1600;
const ARC_MS = 900;
const ARC_STAGGER_MS = 70;

export function mountSummary(root: HTMLElement, tracks: Track[]): void {
  const ranked = [...tracks].sort((a, b) => b.km - a.km);
  const totalKm = tracks.reduce((sum, t) => sum + t.km, 0);
  const laps = totalKm / EARTH_CIRCUMFERENCE_KM;
  const speciesCount = new Set(tracks.map((t) => t.sp)).size;
  const longest = ranked[0];
  const longestSpecies = speciesById(longest.sp);

  const rows = [
    { lead: "Satellite tags followed", value: tracks.length, decimals: 0, unit: "whales" },
    { lead: `across ${speciesCount} species, covering`, value: totalKm, decimals: 0, unit: "km" },
    { lead: "that is like circling the Earth", value: laps, decimals: 1, unit: "times" },
    {
      lead: `and the longest single journey, by a ${longestSpecies.label.toLowerCase()} over ${nf.format(longest.days)} days, was`,
      value: longest.km,
      decimals: 0,
      unit: "km",
    },
  ];

  const top = ranked.slice(0, ARC_COUNT);
  const outer = 244;
  const gap = 17;
  const shapes = top.map((t, rank) => {
    const r = outer - rank * gap;
    const geometry = { innerRadius: r - 5.5, outerRadius: r + 5.5 };
    return { t, r, geometry, fraction: t.km / longest.km };
  });
  const arcPath = (g: { innerRadius: number; outerRadius: number }, end: number) => arc()({ ...g, startAngle: 0, endAngle: end }) ?? "";

  const arcs = shapes
    .map(
      ({ t, r, geometry }, i) => `<path class="arc-track" d="${arcPath(geometry, SWEEP)}"/>
        <path class="arc-bar" data-arc="${i}" fill="${speciesById(t.sp).color}"/>
        <text class="arc-label${i % 2 ? " alt" : ""}" x="-8" y="${-r + 4}" text-anchor="end">${nf.format(t.km)} km</text>`,
    )
    .join("");
  const ticks = [0.25, 0.5, 0.75, 1]
    .map((f) => {
      const a = f * SWEEP;
      const x = Math.sin(a);
      const y = -Math.cos(a);
      const anchor = x < -0.1 ? "end" : x > 0.1 ? "start" : "middle";
      return `<line class="axis" x1="0" y1="0" x2="${x * 270}" y2="${y * 270}"/>
        <text class="axis-label" x="${x * 280}" y="${y * 280 + 4}" text-anchor="${anchor}">${nf.format(Math.round(longest.km * f))}</text>`;
    })
    .join("");

  root.innerHTML = `
    <div class="panel-head">
      <h2>The journey in numbers</h2>
      <p>Totals across every satellite track shown on the globe.</p>
    </div>
    <div class="summary-grid">
      <div class="stats">
        ${rows
          .map(
            (r) => `<div class="stat">
              <p class="lead">${r.lead}</p>
              <p class="big"><span data-count>0</span><small>${r.unit}</small></p>
            </div>`,
          )
          .join("")}
      </div>
      <figure class="arcs">
        <svg viewBox="-350 -300 680 590" role="img" aria-label="Arc chart of the ${top.length} longest tracked journeys">
          <circle class="hub" r="6"/>
          ${ticks}
          ${arcs}
        </svg>
        <figcaption>
          The ${top.length} longest journeys. Each arc is one whale; a full arc is ${nf.format(longest.km)} km.
          <span class="legend">${SPECIES.map((s) => `<span><i style="background:${s.color}"></i>${s.label}</span>`).join("")}</span>
        </figcaption>
      </figure>
    </div>`;

  const counters = root.querySelectorAll<HTMLElement>("[data-count]");
  const bars = root.querySelectorAll<SVGPathElement>(".arc-bar");
  root.querySelector<SVGCircleElement>(".hub")!.setAttribute("fill", ramp(1));

  const drawBars = (elapsedMs: number) => {
    shapes.forEach(({ geometry, fraction }, i) => {
      const t = easeOutCubic(Math.min(1, Math.max(0, (elapsedMs - i * ARC_STAGGER_MS) / ARC_MS)));
      bars[i].setAttribute("d", arcPath(geometry, fraction * SWEEP * t));
    });
  };
  drawBars(0);

  whenVisible(root.querySelector(".summary-grid")!, () => {
    rows.forEach((r, i) => countUp(counters[i], r.value, r.decimals, COUNT_MS, i * 220));
    const total = ARC_MS + ARC_STAGGER_MS * shapes.length;
    animate(total, (t) => drawBars(t * total));
  });
}
