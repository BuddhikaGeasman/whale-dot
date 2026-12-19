import { geoDistance, geoEquirectangular, geoPath } from "d3-geo";
import type { Feature, LineString } from "geojson";
import { animate, easeOutCubic, reducedMotion, whenVisible } from "./anim";
import type { WhaleSounds } from "./audio";
import type { Track } from "./data";
import { whaleCutoutGroup } from "./cutout";
import { land } from "./land";
import type { GlobeHandle } from "./map";
import { MAP } from "./palette";

const nf = new Intl.NumberFormat("en-US");
const EARTH_RADIUS_KM = 6371;
const LONDON_TO_SINGAPORE_KM = 10850; // approximate flight route
const WIDTH = 360;
const HEIGHT = 600;
const SWIM_MS = 7000;
const WHALE_PX = 104;
const DAY_MS = 864e5;

const monthYear = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
const fullDate = (ms: number) => new Date(ms).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

interface Stop {
  x: number;
  y: number;
  day: number;
  /** Share of the journey's distance covered when the whale reaches this fix. */
  share: number;
}

/** The longest humpback that started in the Antarctic and ended in the tropics. */
function pickCommuter(tracks: Track[]): Track | undefined {
  return tracks
    .filter((t) => t.sp === "humpback")
    .sort((a, b) => b.km - a.km)
    .find((t) => {
      const fixes = t.segs.flat();
      return fixes[0][1] < -55 && fixes[fixes.length - 1][1] > -20;
    });
}

export function mountCommuter(root: HTMLElement, tracks: Track[], globe: GlobeHandle, sounds: WhaleSounds): void {
  const track = pickCommuter(tracks);
  if (!track) {
    root.hidden = true;
    return;
  }
  const fixes = track.segs.flat();
  const line: Feature<LineString> = { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: fixes.map((f) => [f[0], f[1]]) } };

  const projection = geoEquirectangular().fitExtent(
    [
      [56, 34],
      [WIDTH - 56, HEIGHT - 56],
    ],
    line,
  );
  const path = geoPath(projection);
  const points = fixes.map((f) => projection([f[0], f[1]])!);

  // Position along the route by distance covered, so the counter and the whale agree.
  const legs = fixes.slice(1).map((f, i) => geoDistance([fixes[i][0], fixes[i][1]], [f[0], f[1]]) * EARTH_RADIUS_KM);
  const legTotal = legs.reduce((a, b) => a + b, 0);
  let covered = 0;
  const stops: Stop[] = fixes.map((f, i) => {
    if (i > 0) covered += legs[i - 1];
    return { x: points[i][0], y: points[i][1], day: f[2], share: covered / legTotal };
  });
  const crowKm = geoDistance([fixes[0][0], fixes[0][1]], [fixes[fixes.length - 1][0], fixes[fixes.length - 1][1]]) * EARTH_RADIUS_KM;

  const at = (share: number) => {
    const s = Math.min(1, Math.max(0, share));
    let i = 1;
    while (i < stops.length - 1 && stops[i].share < s) i++;
    const a = stops[i - 1];
    const b = stops[i];
    const u = b.share === a.share ? 0 : (s - a.share) / (b.share - a.share);
    return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u, day: a.day + (b.day - a.day) * u, index: i, u };
  };

  const startMs = Date.parse(`${track.start}T00:00:00Z`);
  const trailTo = (share: number) => {
    const head = at(share);
    const pts = stops.slice(0, head.index).map((s) => `${s.x.toFixed(1)} ${s.y.toFixed(1)}`);
    return `M${pts.join("L")}L${head.x.toFixed(1)} ${head.y.toFixed(1)}`;
  };

  const equator = projection([0, 0])![1];
  const first = stops[0];
  const last = stops[stops.length - 1];

  root.innerHTML = `
    <div class="chapter-head">
      <p class="chapter-no">Chapter 1</p>
      <h2>The commuter</h2>
    </div>
    <div class="chapter-grid">
      <div class="chapter-copy">
        <p class="story">In ${monthYear(track.start)}, a humpback left the Antarctic Peninsula. ${nf.format(track.days)} days later it was off Ecuador.</p>
        <p class="big"><span data-km>0</span><small>km swum</small></p>
        <p class="story">That is London to Singapore, swum. No roads, no signs, nobody to ask.</p>
        <p class="fine">Daily positions add up to ${nf.format(track.km)} km. As the crow flies it is ${nf.format(Math.round(crowKm / 10) * 10)} km, so this whale took the scenic route. London to Singapore is about ${nf.format(LONDON_TO_SINGAPORE_KM)} km by air.</p>
        <nav class="chapter-links" aria-label="Explore this whale in the charts">
          <button class="chip" type="button" data-fly>See it on the globe</button>
          <button class="chip" type="button" data-hear aria-pressed="false">Hear a humpback</button>
          <a class="chip" href="#summary">Rank the longest journeys</a>
          <a class="chip" href="#flow">Humpbacks in the calendar</a>
          <button class="chip" type="button" data-replay>Swim it again</button>
        </nav>
      </div>
      <figure class="poster">
        <svg viewBox="0 0 ${WIDTH} ${HEIGHT}" role="img" aria-label="Map of the route: from the Antarctic Peninsula north along the Pacific coast of South America to just south of the equator, off Ecuador.">
          <path d="${path(land) ?? ""}" fill="${MAP.land}" stroke="${MAP.landLine}" stroke-width="0.8"/>
          <line x1="0" x2="${WIDTH}" y1="${equator}" y2="${equator}" stroke="${MAP.landLine}" stroke-width="0.8" stroke-dasharray="3 5"/>
          <text class="map-note" x="${WIDTH - 10}" y="${equator - 6}" text-anchor="end">Equator</text>
          <path class="route-faint" d="${path(line) ?? ""}"/>
          <path class="route-glow" data-trail-glow d="M0 0"/>
          <path class="route-line" data-trail d="M0 0"/>
          <circle cx="${first.x}" cy="${first.y}" r="5" fill="#fff2c2"/>
          <text class="map-note" x="${first.x - 12}" y="${first.y + 22}" text-anchor="end">Antarctic Peninsula</text>
          <circle cx="${last.x}" cy="${last.y}" r="5" fill="none" stroke="#fff2c2" stroke-width="2"/>
          <text class="map-note" x="${last.x - 40}" y="${last.y + 4}" text-anchor="end">Ecuador</text>
          <g data-whale>${whaleCutoutGroup()}</g>
        </svg>
        <figcaption><b data-day>Day 1 of ${nf.format(track.days)}</b> <span data-date>${fullDate(startMs)}</span></figcaption>
      </figure>
    </div>`;

  const kmEl = root.querySelector<HTMLElement>("[data-km]")!;
  const trail = root.querySelector<SVGPathElement>("[data-trail]")!;
  const glow = root.querySelector<SVGPathElement>("[data-trail-glow]")!;
  const whale = root.querySelector<SVGGElement>("[data-whale]")!;
  const dayEl = root.querySelector<HTMLElement>("[data-day]")!;
  const dateEl = root.querySelector<HTMLElement>("[data-date]")!;
  
  let flipped = false;
  let flipValue = 1;
  const draw = (share: number) => {
    const head = at(share);
    // The whale faces the way it has been going overall, so the daily zigzags in the track do not spin it.
    const ahead = at(share + 0.05);
    const behind = at(share - 0.25);
    const heading = Math.atan2(ahead.y - behind.y, ahead.x - behind.x);
    // Turning clearly west flips the paper whale over, so it never swims upside down. The dead zone
    // around north keeps small wobbles from flipping it back and forth.
    const eastward = Math.cos(heading);
    if (eastward > 0.35) flipped = false;
    else if (eastward < -0.35) flipped = true;
    flipValue = reducedMotion ? (flipped ? -1 : 1) : flipValue + ((flipped ? -1 : 1) - flipValue) * 0.2;
    const sideways = Math.abs(flipValue) < 0.05 ? 0.05 : flipValue;
    const d = trailTo(share);
    trail.setAttribute("d", d);
    glow.setAttribute("d", d);
    whale.setAttribute(
      "transform",
      `translate(${head.x.toFixed(1)} ${head.y.toFixed(1)}) rotate(${((heading * 180) / Math.PI).toFixed(1)}) scale(${WHALE_PX / 400} ${((WHALE_PX / 400) * sideways).toFixed(3)})`,
    );
    kmEl.textContent = nf.format(Math.round(track.km * share));
    dayEl.textContent = `Day ${Math.max(1, Math.round(head.day))} of ${nf.format(track.days)}`;
    dateEl.textContent = fullDate(startMs + head.day * DAY_MS);
  };
  draw(0);

  let swimming = 0;
  const swim = () => {
    swimming += 1;
    const run = swimming;
    animate(SWIM_MS, (t) => {
      if (run === swimming) draw(easeOutCubic(t));
    });
  };
  whenVisible(root.querySelector(".chapter-grid")!, swim, 0.35);

  root.querySelector("[data-replay]")!.addEventListener("click", () => {
    if (reducedMotion) return draw(1);
    draw(0);
    swim();
  });
  root.querySelector("[data-fly]")!.addEventListener("click", () => {
    document.getElementById("map")!.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth", block: "start" });
    globe.showTrack(track.id);
  });

  const hear = root.querySelector<HTMLButtonElement>("[data-hear]")!;
  let hearTimer = 0;
  const stopHearing = () => {
    window.clearTimeout(hearTimer);
    sounds.stop(0);
    hear.setAttribute("aria-pressed", "false");
    hear.textContent = "Hear a humpback";
  };
  hear.addEventListener("click", () => {
    if (hear.getAttribute("aria-pressed") === "true") return stopHearing();
    sounds.setEnabled(true);
    sounds.play("humpback");
    hear.setAttribute("aria-pressed", "true");
    hear.textContent = "Listening. Tap to stop";
    hearTimer = window.setTimeout(stopHearing, 12000);
  });
}
