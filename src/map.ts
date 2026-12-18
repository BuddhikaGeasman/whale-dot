import { geoCentroid, geoDistance, geoGraticule10, geoOrthographic, geoPath } from "d3-geo";
import type { MultiLineString } from "geojson";
import { clamp01, reducedMotion } from "./anim";
import type { WhaleSounds } from "./audio";
import type { Track } from "./data";
import { land as coarseLand, loadDetailedLand } from "./land";
import { MAP, SPECIES, speciesById, type SpeciesId } from "./palette";

const nf = new Intl.NumberFormat("en-US");
const RAD = Math.PI / 180;
const DAY_MS = 864e5;
const OVERVIEW = { lon: -70, lat: -22, k: 1 };
const SPIN_DEG_PER_S = 6;
const DWELL_MS = 110; // the pointer must rest on a path this long before the globe moves
const HIT_PX = 9;
const MAX_ZOOM = 14;
const TRAIL_DELAY_MS = 350;
const MAX_DPR = 2;
const DETAIL_ZOOM = 1.2; // sharper coastlines only once the globe is zoomed and still

interface Fix {
  lon: number;
  lat: number;
  day: number;
  /** Unit vector of the fix. Dot products with the view basis give its screen position. */
  x: number;
  y: number;
  z: number;
}

interface Prepared {
  track: Track;
  color: string;
  segs: Fix[][];
  flat: Fix[];
  center: [number, number];
  /** Largest angle, in radians, between the centre and any fix. */
  reach: number;
}

/** The view as three unit vectors: toward the viewer (c), screen right (e), screen up (n). */
interface Basis {
  cx: number;
  cy: number;
  cz: number;
  ex: number;
  ey: number;
  nx: number;
  ny: number;
  nz: number;
}

const fmtMonth = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
const fmtDate = (ms: number) => new Date(ms).toLocaleDateString("en-US", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

function prepare(track: Track): Prepared {
  const segs = track.segs.map((seg) =>
    seg.map(([lon, lat, day]): Fix => {
      const cl = Math.cos(lat * RAD);
      return { lon, lat, day, x: cl * Math.cos(lon * RAD), y: cl * Math.sin(lon * RAD), z: Math.sin(lat * RAD) };
    }),
  );
  const geometry: MultiLineString = { type: "MultiLineString", coordinates: segs.map((s) => s.map((f) => [f.lon, f.lat])) };
  const center = geoCentroid(geometry);
  const flat = segs.flat();
  const reach = Math.max(...flat.map((f) => geoDistance(center, [f.lon, f.lat])));
  return { track, color: speciesById(track.sp).color, segs, flat, center, reach };
}

function segmentDistance2(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : clamp01(((px - ax) * dx + (py - ay) * dy) / len2);
  const cx = ax + t * dx - px;
  const cy = ay + t * dy - py;
  return cx * cx + cy * cy;
}

export function mountMap(root: HTMLElement, tracks: Track[], sounds: WhaleSounds): void {
  const prepared = tracks.map(prepare);
  const bySpecies = SPECIES.map((s) => ({ species: s, list: prepared.filter((p) => p.track.sp === s.id) }));
  const hidden = new Set<SpeciesId>();
  const counts = Object.fromEntries(SPECIES.map((s) => [s.id, tracks.filter((t) => t.sp === s.id).length]));

  root.innerHTML = `
    <div class="panel-head">
      <h2>Migration paths</h2>
      <p>One line per tagged whale, one position per day. Rest the pointer on a line: the globe turns and zooms to that whale's journey, and the track draws itself from the first day to the last.</p>
    </div>
    <div class="map-controls">
      <div class="chips" role="group" aria-label="Species">
        ${SPECIES.map(
          (s) =>
            `<button class="chip" type="button" data-species="${s.id}" aria-pressed="true"><i style="background:${s.color}"></i>${s.label}<small>${counts[s.id]}</small></button>`,
        ).join("")}
      </div>
    </div>
    <div class="stage globe">
      <canvas role="img" aria-label="Globe showing satellite-tag tracks for humpback, blue and sperm whales"></canvas>
      <div class="globe-card" hidden></div>
    </div>
    <p class="now-playing" aria-live="polite"></p>
    <p class="fine">Distances are straight lines between daily positions, so real swims are longer. Tracks with fewer than 7 days of data are left out. Click empty ocean or move off the globe to zoom back out.</p>`;

  const stage = root.querySelector<HTMLElement>(".stage")!;
  const canvas = root.querySelector<HTMLCanvasElement>("canvas")!;
  const card = root.querySelector<HTMLElement>(".globe-card")!;
  const nowPlaying = root.querySelector<HTMLElement>(".now-playing")!;
  const ctx = canvas.getContext("2d")!;

  let W = 0;
  let H = 0;
  let R = 0;
  let dpr = 1;
  const view = { ...OVERVIEW };
  const target = { ...OVERVIEW };
  let detailedLand: typeof coarseLand | null = null;
  // The sea, graticule and coastlines only change when the view does, so they are painted
  // once per view into this canvas and copied each frame.
  let background: HTMLCanvasElement | null = null;
  let backgroundKey = "";
  let backgroundDetailed = false;
  let focus: Prepared | null = null;
  let focusAt = 0;
  let progress = 1;
  let dim = 0;
  let hovered: Prepared | null = null;
  let dwellTimer = 0;
  let pointerInside = false;
  let visible = false;
  let raf = 0;
  let moveRaf = 0;
  let last = 0;
  let shownDay = -1;

  const kick = () => {
    if (!raf && visible) raf = requestAnimationFrame(frame);
  };

  function basisOf(): Basis {
    const lo = view.lon * RAD;
    const la = view.lat * RAD;
    const sl = Math.sin(lo);
    const cl = Math.cos(lo);
    const sp = Math.sin(la);
    const cp = Math.cos(la);
    return { cx: cp * cl, cy: cp * sl, cz: sp, ex: -sl, ey: cl, nx: -sp * cl, ny: -sp * sl, nz: cp };
  }

  function focusView(p: Prepared): { lon: number; lat: number; k: number } {
    const fit = 0.36 * Math.min(W, H);
    const angle = Math.min(Math.max(p.reach * 1.1, 0.02), 1.45);
    const k = Math.min(MAX_ZOOM, Math.max(1.35, fit / (R * Math.sin(angle))));
    return { lon: p.center[0], lat: p.center[1], k };
  }

  function setFocus(p: Prepared | null): void {
    focus = p;
    if (p) {
      focusAt = performance.now();
      progress = reducedMotion ? 1 : 0;
      shownDay = -1;
      Object.assign(target, focusView(p));
      const sp = speciesById(p.track.sp);
      card.hidden = false;
      card.innerHTML = `<strong><i style="background:${sp.color}"></i>${sp.label}</strong>
        <span class="card-big">${nf.format(p.track.km)}<small>km</small></span>
        <span>${nf.format(p.track.days)} days · ${fmtMonth(p.track.start)} to ${fmtMonth(p.track.end)}</span>
        <span class="card-day"><b data-date></b></span>`;
    } else {
      target.lon = view.lon;
      target.lat = OVERVIEW.lat;
      target.k = 1;
      card.hidden = true;
    }
    kick();
  }

  function pick(x: number, y: number): Prepared | null {
    const b = basisOf();
    const s = R * view.k;
    const ox = W / 2;
    const oy = H / 2;
    let best: Prepared | null = null;
    let bestD2 = HIT_PX * HIT_PX;
    for (const p of prepared) {
      if (hidden.has(p.track.sp)) continue;
      for (const seg of p.segs) {
        let px = Number.NaN;
        let py = Number.NaN;
        for (const f of seg) {
          let sx = Number.NaN;
          let sy = Number.NaN;
          if (f.x * b.cx + f.y * b.cy + f.z * b.cz > 0.02) {
            sx = ox + s * (f.x * b.ex + f.y * b.ey);
            sy = oy - s * (f.x * b.nx + f.y * b.ny + f.z * b.nz);
          }
          if (!Number.isNaN(px) && !Number.isNaN(sx)) {
            const d2 = segmentDistance2(x, y, px, py, sx, sy);
            if (d2 < bestD2) [best, bestD2] = [p, d2];
          }
          px = sx;
          py = sy;
        }
      }
    }
    return best;
  }

  function onHit(hit: Prepared | null): void {
    if (hit === hovered) return;
    hovered = hit;
    window.clearTimeout(dwellTimer);
    if (!hit) {
      sounds.stop();
      return;
    }
    if (hit === focus) {
      sounds.play(hit.track.sp);
      return;
    }
    dwellTimer = window.setTimeout(() => {
      if (hovered !== hit) return;
      setFocus(hit);
      sounds.play(hit.track.sp);
    }, DWELL_MS);
  }

  function resetView(): void {
    window.clearTimeout(dwellTimer);
    hovered = null;
    sounds.stop();
    if (focus) setFocus(null);
  }

  const pointerAt = (e: PointerEvent) => {
    const box = canvas.getBoundingClientRect();
    return pick(e.clientX - box.left, e.clientY - box.top);
  };
  stage.addEventListener("pointerenter", () => {
    pointerInside = true;
  });
  // Hit testing walks every fix, so it runs at most once per frame however fast the pointer moves.
  let moveX = 0;
  let moveY = 0;
  canvas.addEventListener("pointermove", (e) => {
    pointerInside = true;
    const box = canvas.getBoundingClientRect();
    moveX = e.clientX - box.left;
    moveY = e.clientY - box.top;
    if (!moveRaf) {
      moveRaf = requestAnimationFrame(() => {
        moveRaf = 0;
        onHit(pick(moveX, moveY));
      });
    }
  });
  canvas.addEventListener("pointerdown", (e) => {
    const hit = pointerAt(e);
    if (hit) {
      window.clearTimeout(dwellTimer);
      hovered = hit;
      if (hit !== focus) setFocus(hit);
      sounds.play(hit.track.sp);
    } else if (focus) {
      resetView();
    }
  });
  stage.addEventListener("pointerleave", (e) => {
    pointerInside = false;
    if (e.pointerType !== "touch") resetView();
    kick();
  });

  function relayout(): void {
    W = stage.clientWidth;
    if (!W) return;
    H = Math.round(Math.min(Math.max(W * 0.56, 380), 640));
    R = Math.min(W, H) * 0.46;
    dpr = Math.min(MAX_DPR, window.devicePixelRatio || 1);
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    canvas.style.height = `${H}px`;
    backgroundKey = "";
    if (focus) Object.assign(target, focusView(focus));
    kick();
  }

  function frame(now: number): void {
    raf = 0;
    if (!visible) {
      last = 0;
      return;
    }
    const dt = last ? Math.min(64, now - last) : 16;
    last = now;
    const ease = reducedMotion ? 1 : 1 - Math.exp(-dt / 230);
    let busy = false;
    const [lon0, lat0, k0] = [view.lon, view.lat, view.k];

    if (!focus && !pointerInside && !reducedMotion) {
      view.lon += (SPIN_DEG_PER_S * dt) / 1000;
      target.lon = view.lon;
      busy = true;
    }
    const dLon = ((target.lon - view.lon + 540) % 360) - 180;
    const dLat = target.lat - view.lat;
    const dK = Math.log(target.k / view.k);
    view.lon += dLon * ease;
    view.lat += dLat * ease;
    view.k *= Math.exp(dK * ease);
    if (Math.abs(dLon) < 0.04 && Math.abs(dLat) < 0.04 && Math.abs(dK) < 0.003) {
      view.lon = target.lon;
      view.lat = target.lat;
      view.k = target.k;
    }
    view.lon = ((view.lon + 540) % 360) - 180;
    const viewMoved = view.lon !== lon0 || view.lat !== lat0 || view.k !== k0;
    if (viewMoved) busy = true; // one more frame once it stops, to swap in the sharper coastlines

    if (focus && progress < 1) {
      const duration = Math.min(3400, Math.max(1600, focus.track.days * 9));
      progress = clamp01((now - focusAt - TRAIL_DELAY_MS) / duration);
      if (progress < 1) busy = true;
    }
    const dimTarget = focus ? 1 : 0;
    dim += (dimTarget - dim) * ease;
    if (Math.abs(dimTarget - dim) < 0.01) dim = dimTarget;
    else busy = true;

    draw(viewMoved);
    if (busy) kick();
    else last = 0;
  }

  function paintBackground(detailed: boolean): void {
    const bg = background!;
    const bctx = bg.getContext("2d")!;
    const radius = R * view.k;
    const projection = geoOrthographic()
      .rotate([-view.lon, -view.lat])
      .translate([W / 2, H / 2])
      .scale(radius)
      .precision(1.5);
    const path = geoPath(projection, bctx);
    bctx.setTransform(1, 0, 0, 1, 0, 0);
    bctx.clearRect(0, 0, bg.width, bg.height);
    bctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const sea = bctx.createRadialGradient(W / 2 - radius * 0.3, H / 2 - radius * 0.3, radius * 0.05, W / 2, H / 2, radius);
    sea.addColorStop(0, "#0d0814");
    sea.addColorStop(1, MAP.ocean);
    bctx.beginPath();
    path({ type: "Sphere" });
    bctx.fillStyle = sea;
    bctx.fill();
    bctx.strokeStyle = MAP.rim;
    bctx.lineWidth = 1.2;
    bctx.stroke();

    bctx.beginPath();
    path(geoGraticule10());
    bctx.strokeStyle = MAP.grid;
    bctx.lineWidth = 0.6;
    bctx.stroke();

    bctx.beginPath();
    path(detailed && detailedLand ? detailedLand : coarseLand);
    bctx.fillStyle = MAP.land;
    bctx.fill();
    bctx.strokeStyle = MAP.landLine;
    bctx.lineWidth = 0.7;
    bctx.stroke();
  }

  function updateBackground(viewMoved: boolean): void {
    const wantDetailed = !viewMoved && view.k > DETAIL_ZOOM && detailedLand !== null;
    const key = `${view.lon}|${view.lat}|${view.k}|${W}|${H}|${dpr}`;
    if (background && key === backgroundKey && (backgroundDetailed || !wantDetailed)) return;
    if (!background) background = document.createElement("canvas");
    if (background.width !== canvas.width || background.height !== canvas.height) {
      background.width = canvas.width;
      background.height = canvas.height;
    }
    backgroundKey = key;
    backgroundDetailed = wantDetailed;
    paintBackground(wantDetailed);
  }

  /** Adds the visible stretches of a track to the current path. `limit` stops after that many fixes. */
  function addRuns(p: Prepared, b: Basis, s: number, limit = Number.POSITIVE_INFINITY): void {
    const ox = W / 2;
    const oy = H / 2;
    let left = limit;
    for (const seg of p.segs) {
      if (left <= 0) return;
      let drawing = false;
      for (const f of seg) {
        if (left-- <= 0) return;
        if (f.x * b.cx + f.y * b.cy + f.z * b.cz <= 0) {
          drawing = false;
          continue;
        }
        const sx = ox + s * (f.x * b.ex + f.y * b.ey);
        const sy = oy - s * (f.x * b.nx + f.y * b.ny + f.z * b.nz);
        if (drawing) ctx.lineTo(sx, sy);
        else {
          ctx.moveTo(sx, sy);
          drawing = true;
        }
      }
    }
  }

  function draw(viewMoved: boolean): void {
    updateBackground(viewMoved);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "copy";
    ctx.drawImage(background!, 0, 0);
    ctx.globalCompositeOperation = "source-over";
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const b = basisOf();
    const s = R * view.k;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.globalCompositeOperation = "lighter";
    ctx.lineWidth = 1.4;
    ctx.globalAlpha = 0.62 * (1 - 0.88 * dim);
    // One stroke per species rather than one per whale.
    for (const { species, list } of bySpecies) {
      if (hidden.has(species.id)) continue;
      ctx.beginPath();
      for (const p of list) if (p !== focus) addRuns(p, b, s);
      ctx.strokeStyle = species.color;
      ctx.stroke();
    }
    ctx.globalCompositeOperation = "source-over";
    if (focus) drawFocus(b, s);
    ctx.globalAlpha = 1;
  }

  function drawFocus(b: Basis, s: number): void {
    const p = focus!;
    ctx.strokeStyle = p.color;
    ctx.globalAlpha = 0.3;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    addRuns(p, b, s);
    ctx.stroke();

    const total = p.flat.length;
    const upto = Math.max(2, Math.round(progress * total));
    // The glow is two wider, fainter strokes under the line. Canvas shadow blur is far slower.
    ctx.beginPath();
    addRuns(p, b, s, upto);
    ctx.globalAlpha = 0.14;
    ctx.lineWidth = 11;
    ctx.stroke();
    ctx.globalAlpha = 0.3;
    ctx.lineWidth = 6;
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.lineWidth = 3;
    ctx.stroke();

    const head = p.flat[Math.min(total - 1, upto - 1)];
    if (head.x * b.cx + head.y * b.cy + head.z * b.cz > 0) {
      const sx = W / 2 + s * (head.x * b.ex + head.y * b.ey);
      const sy = H / 2 - s * (head.x * b.nx + head.y * b.ny + head.z * b.nz);
      ctx.fillStyle = p.color;
      ctx.globalAlpha = 0.25;
      ctx.beginPath();
      ctx.arc(sx, sy, 14, 0, 2 * Math.PI);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.fillStyle = "#fff2c2";
      ctx.beginPath();
      ctx.arc(sx, sy, 4.5, 0, 2 * Math.PI);
      ctx.fill();
    }
    if (head.day !== shownDay) {
      shownDay = head.day;
      const dateEl = card.querySelector<HTMLElement>("[data-date]");
      if (dateEl) dateEl.textContent = `Day ${Math.max(1, head.day)} of ${nf.format(p.track.days)} · ${fmtDate(Date.parse(`${p.track.start}T00:00:00Z`) + head.day * DAY_MS)}`;
    }
  }

  root.querySelectorAll<HTMLButtonElement>("[data-species]").forEach((btn) =>
    btn.addEventListener("click", () => {
      const id = btn.dataset.species as SpeciesId;
      if (hidden.has(id)) hidden.delete(id);
      else hidden.add(id);
      btn.setAttribute("aria-pressed", String(!hidden.has(id)));
      if (focus && hidden.has(focus.track.sp)) resetView();
      kick();
    }),
  );

  sounds.subscribe(({ enabled, playing, blocked }) => {
    if (playing) {
      const credit = sounds.credit(playing);
      nowPlaying.className = "now-playing is-on";
      nowPlaying.innerHTML = credit
        ? `<b>Now playing</b> ${credit.title} · ${credit.creator} · ${credit.license}${credit.note ? ` · ${credit.note}` : ""}`
        : "";
    } else if (enabled && blocked) {
      nowPlaying.className = "now-playing";
      nowPlaying.textContent = "Your browser needs one click on the page before it will play sound. Click anywhere, then hover a path.";
    } else if (enabled) {
      nowPlaying.className = "now-playing";
      nowPlaying.textContent = "Sound is on. Hover a path to hear that species.";
    } else {
      nowPlaying.className = "now-playing";
      nowPlaying.innerHTML = `Sound is off. <button type="button" class="link" data-sound-toggle>Turn it on</button>, then hover a path.`;
    }
  });

  new ResizeObserver(relayout).observe(stage);
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (visible) kick();
    else last = 0;
  }).observe(stage);
  relayout();
  window.setTimeout(() => {
    loadDetailedLand()
      .then((detailed) => {
        detailedLand = detailed;
        kick();
      })
      .catch(() => {
        /* the bundled outline stays */
      });
  }, 1200);
}
