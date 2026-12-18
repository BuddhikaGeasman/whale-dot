import { clamp01, easeOutCubic, reducedMotion, whenVisible } from "./anim";
import type { Track } from "./data";
import { MAP, ramp, speciesById } from "./palette";

const COLS = 10;
const DOTS = COLS * COLS;
const FLIP_MS = 460; // one dot: pulse, ring, colour change at the midpoint
const FLIP_STAGGER_MS = 16; // gap between one dot starting and the next
const BAR_MS = 1000;
const MONO = "ui-monospace, 'SF Mono', Menlo, Consolas, monospace";
const SANS = "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Helvetica, Arial, sans-serif";

interface View {
  id: string;
  chip: string;
  /** Humpback share, whole percent. The other bar and the remaining dots are 100 minus this. */
  humpback: number;
}

interface Flip {
  from: string;
  to: string;
  startAt: number;
}

const percent = (part: number, whole: number) => Math.round((part / whole) * 100);

/** A 10 by 10 dot grid next to two bars. Switching view flips the dots one by one while the bars and numbers follow. */
export function mountShare(root: HTMLElement, tracks: Track[]): void {
  const humpbackTracks = tracks.filter((t) => t.sp === "humpback");
  const km = (list: Track[]) => list.reduce((sum, t) => sum + t.km, 0);
  const views: View[] = [
    { id: "whales", chip: "Share of whales", humpback: percent(humpbackTracks.length, tracks.length) },
    { id: "distance", chip: "Share of distance", humpback: percent(km(humpbackTracks), km(tracks)) },
  ];
  const humpbackColor = speciesById("humpback").color;
  const otherColor = ramp(0.18);

  root.innerHTML = `
    <div class="panel-head">
      <h2>How the tags split</h2>
      <p class="share-caption" aria-live="polite"></p>
    </div>
    <div class="map-controls">
      <div class="chips" role="group" aria-label="Measure">
        ${views.map((v, i) => `<button class="chip" type="button" data-view="${i}" aria-pressed="${i === 0}">${v.chip}</button>`).join("")}
      </div>
    </div>
    <div class="stage share-stage"><canvas role="img"></canvas></div>
    <p class="fine">Hover a bar to flip between the two measures. Each dot is one percent. Humpbacks are the most tagged species, and the longest swimmers, so they take a bigger share of distance than of whales.</p>`;

  const stage = root.querySelector<HTMLElement>(".stage")!;
  const canvas = root.querySelector("canvas")!;
  const ctx = canvas.getContext("2d")!;
  const caption = root.querySelector<HTMLElement>(".share-caption")!;
  const chips = [...root.querySelectorAll<HTMLButtonElement>("[data-view]")];

  let width = 0;
  let height = 0;
  let current = 0;
  let shownPercent = views[0].humpback;
  let barFrom = views[0].humpback;
  let barStart = -1e9;
  let dotColors: string[] = Array.from({ length: DOTS }, (_, i) => (i < views[0].humpback ? humpbackColor : otherColor));
  let flips: (Flip | null)[] = Array(DOTS).fill(null);
  let raf = 0;
  let animating = false;
  let hoverBar = -1;
  const barRects: { x: number; y: number; w: number; h: number }[] = [];

  const kick = () => {
    if (!raf) raf = requestAnimationFrame(frame);
  };

  function describe(view: View): string {
    const other = 100 - view.humpback;
    return view.id === "whales"
      ? `${view.humpback}% of the tagged whales are humpbacks. The other ${other}% are sperm and blue whales.`
      : `Humpbacks swam ${view.humpback}% of all distance tracked. Sperm and blue whales swam the other ${other}%.`;
  }

  function go(index: number, now = performance.now()): void {
    const view = views[index];
    current = index;
    chips.forEach((chip, i) => chip.setAttribute("aria-pressed", String(i === index)));
    caption.textContent = describe(view);
    canvas.setAttribute("aria-label", `Ten by ten dot grid and two bars: ${view.humpback}% humpback, ${100 - view.humpback}% other species`);
    barFrom = shownPercent;
    barStart = reducedMotion ? -1e9 : now;
    // Dots 0..humpback-1 are humpback colour. Only the dots whose colour changes flip, in reading order.
    let order = 0;
    flips = flips.map((_, i) => {
      const to = i < view.humpback ? humpbackColor : otherColor;
      if (to === dotColors[i]) return null;
      const flip: Flip = { from: dotColors[i], to, startAt: now + order * FLIP_STAGGER_MS };
      order++;
      return flip;
    });
    if (reducedMotion) {
      dotColors = flips.map((f, i) => f?.to ?? dotColors[i]);
      flips = Array(DOTS).fill(null);
    }
    kick();
  }

  function layout(): void {
    width = stage.clientWidth;
    if (!width) return;
    const grid = Math.min(Math.max(width * 0.42, 210), 340);
    height = Math.round(grid + 76);
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    canvas.style.height = `${height}px`;
    kick();
  }

  function frame(now: number): void {
    raf = 0;
    let busy = false;
    const dpr = window.devicePixelRatio || 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const grid = Math.min(Math.max(width * 0.42, 210), 340);
    const pitch = grid / COLS;
    const left = Math.max(20, width * 0.05);
    const top = 28;

    for (let i = 0; i < DOTS; i++) {
      const cx = left + ((i % COLS) + 0.5) * pitch;
      const cy = top + (Math.floor(i / COLS) + 0.5) * pitch;
      const flip = flips[i];
      let color = dotColors[i];
      let radius = pitch * 0.38;
      if (flip) {
        const t = clamp01((now - flip.startAt) / FLIP_MS);
        if (t >= 1) {
          dotColors[i] = flip.to;
          flips[i] = null;
          color = flip.to;
        } else {
          busy = true;
          color = t < 0.5 ? flip.from : flip.to;
          if (t > 0) {
            radius *= 1 + 0.38 * Math.sin(Math.PI * t);
            ctx.globalAlpha = (1 - t) * 0.9;
            ctx.strokeStyle = flip.to;
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.arc(cx, cy, pitch * 0.38 + pitch * 0.55 * easeOutCubic(t), 0, 2 * Math.PI);
            ctx.stroke();
            ctx.globalAlpha = 1;
          }
        }
      }
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, 2 * Math.PI);
      ctx.fill();
    }

    // Bars: the number and the height follow the same eased progress.
    const target = views[current].humpback;
    const k = easeOutCubic(clamp01((now - barStart) / BAR_MS));
    if (k < 1) busy = true;
    shownPercent = barFrom + (target - barFrom) * k;
    const barsLeft = left + grid + Math.max(36, width * 0.08);
    const barsWidth = Math.min(width - barsLeft - 20, 420);
    const barW = Math.max(60, (barsWidth - 16) / 2);
    const base = top + grid;
    const bars = [
      { value: shownPercent, color: humpbackColor, text: "#1a0d00", label: "Humpback" },
      { value: 100 - shownPercent, color: otherColor, text: "#f3e9fb", label: "Sperm and blue" },
    ];
    ctx.fillStyle = MAP.label;
    ctx.font = `12px ${MONO}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillText(views[current].chip.toUpperCase(), barsLeft, 6);
    bars.forEach((bar, i) => {
      const x = barsLeft + i * (barW + 16);
      barRects[i] = { x, y: top, w: barW, h: grid };
      const h = (bar.value / 100) * grid;
      ctx.fillStyle = MAP.emptyDot;
      ctx.fillRect(x, top, barW, grid);
      ctx.fillStyle = bar.color;
      ctx.fillRect(x, base - h, barW, h);
      if (hoverBar === i) {
        ctx.strokeStyle = "#fff2c2";
        ctx.lineWidth = 2;
        ctx.strokeRect(x - 1, top - 1, barW + 2, grid + 2);
      }
      ctx.fillStyle = bar.text;
      ctx.font = `900 ${Math.round(Math.min(34, barW * 0.4))}px ${SANS}`;
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      const label = `${Math.round(bar.value)}%`;
      // Keep the number inside a short bar; fall back to above it.
      const inside = h > 44;
      ctx.fillStyle = inside ? bar.text : "#f3e9fb";
      ctx.fillText(label, x + 10, inside ? base - h + 8 : base - h - 40);
      ctx.fillStyle = MAP.label;
      ctx.font = `12px ${MONO}`;
      ctx.textBaseline = "top";
      ctx.fillText(bar.label, x, base + 10);
    });
    animating = busy;
    if (busy) kick();
  }

  chips.forEach((chip) =>
    chip.addEventListener("click", () => {
      const index = Number(chip.dataset.view);
      if (index !== current) go(index);
    }),
  );

  // Hovering (or tapping) a bar flips to the other measure once. Re-entering a bar flips it again.
  function barAt(e: PointerEvent): number {
    const box = canvas.getBoundingClientRect();
    const x = e.clientX - box.left;
    const y = e.clientY - box.top;
    return barRects.findIndex((r) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h);
  }
  const onBarPointer = (e: PointerEvent) => {
    const index = barAt(e);
    if (index === hoverBar) return;
    hoverBar = index;
    canvas.style.cursor = index >= 0 ? "pointer" : "default";
    if (index >= 0 && !animating) go((current + 1) % views.length);
    kick();
  };
  canvas.addEventListener("pointermove", onBarPointer);
  canvas.addEventListener("pointerdown", onBarPointer);
  canvas.addEventListener("pointerleave", () => {
    hoverBar = -1;
    kick();
  });

  new ResizeObserver(layout).observe(stage);
  layout();
  caption.textContent = describe(views[0]);
  canvas.setAttribute("aria-label", `Ten by ten dot grid and two bars: ${views[0].humpback}% humpback`);
  barStart = -1e9;
  kick();
  whenVisible(stage, () => {
    // Replay the first state as an intro, then start flipping between views.
    dotColors = Array.from({ length: DOTS }, () => otherColor);
    shownPercent = 0;
    go(0);
  }, 0.4);
}
