import { clamp01, easeOutBack, reducedMotion, whenVisible } from "./anim";
import { MAP } from "./palette";

export interface Dot<T> {
  x: number;
  y: number;
  r: number;
  color: string;
  /** Dots without data are decoration: they are never hovered. */
  data?: T;
}

export interface Label {
  x: number;
  y: number;
  text: string;
  align?: CanvasTextAlign;
  color?: string;
  font?: string;
}

interface Layout<T> {
  height: number;
  dots: Dot<T>[];
  labels: Label[];
  /** Pointer distance, in pixels, at which a dot counts as hovered. */
  hitRadius: number;
}

interface DotChartOptions<T> {
  stage: HTMLElement;
  ariaLabel: string;
  layout: (width: number) => Layout<T>;
  underlay?: (ctx: CanvasRenderingContext2D, width: number, height: number) => void;
  tooltip: (data: T) => string;
  /** Called with the hovered dot's data, or null when the pointer leaves it. */
  onHover?: (data: T | null) => void;
}

const SWEEP_MS = 800; // the intro sweeps left to right over this long
const SCATTER_MS = 250; // plus a per-dot offset so the sweep is not a hard edge
const DOT_MS = 420;
const INTRO_TOTAL_MS = SWEEP_MS + SCATTER_MS + DOT_MS + 30;
const MAX_DPR = 2;
const LABEL_FONT = "11px ui-monospace, 'SF Mono', Menlo, Consolas, monospace";

function fillDot(c: CanvasRenderingContext2D, x: number, y: number, r: number, color: string): void {
  c.fillStyle = color;
  c.beginPath();
  c.arc(x, y, r, 0, 2 * Math.PI);
  c.fill();
}

/**
 * Canvas dot matrix with a staggered intro, a hover that grows and glows the dot and dims its
 * neighbours, and a tooltip. Used for every dot chart on the page.
 *
 * Drawing every dot every frame is what makes a few thousand dots stutter, so after the intro the
 * static parts (map, labels, resting dots) are painted once into layers and each frame only copies
 * them and redraws the dots that are growing or shrinking.
 */
export class DotChart<T> {
  private canvas = document.createElement("canvas");
  private ctx = this.canvas.getContext("2d")!;
  private base = document.createElement("canvas"); // underlay, labels, and decoration dots
  private dataLayer = document.createElement("canvas"); // dots that carry data, at rest
  private tip = document.createElement("div");
  private layout: Layout<T> = { height: 0, dots: [], labels: [], hitRadius: 8 };
  private width = 0;
  private dpr = 1;
  private hover = -1;
  private grow = new Float32Array(0);
  private active = new Set<number>(); // dots that are hovered or still shrinking back
  private dim = 0;
  private introAt = Number.POSITIVE_INFINITY;
  private layersReady = false;
  private raf = 0;
  private last = 0;

  constructor(private opts: DotChartOptions<T>) {
    const { stage } = opts;
    this.canvas.setAttribute("role", "img");
    this.canvas.setAttribute("aria-label", opts.ariaLabel);
    this.tip.className = "tip";
    this.tip.hidden = true;
    stage.append(this.canvas, this.tip);

    this.canvas.addEventListener("pointermove", (e) => this.onPointer(e));
    this.canvas.addEventListener("pointerdown", (e) => this.onPointer(e));
    this.canvas.addEventListener("pointerleave", () => this.setHover(-1));
    new ResizeObserver(() => this.relayout()).observe(stage);
    whenVisible(stage, () => this.replay(), 0.25);
  }

  /** Recomputes the layout from fresh data and plays the intro again. */
  refresh(): void {
    this.relayout();
    this.replay();
  }

  private replay(): void {
    this.introAt = reducedMotion ? -1e9 : performance.now();
    this.layersReady = false;
    if (this.width) this.paintBase(false);
    this.kick();
  }

  private relayout(): void {
    const width = this.opts.stage.clientWidth;
    if (width === 0) return;
    this.width = width;
    this.layout = this.opts.layout(width);
    this.dpr = Math.min(MAX_DPR, window.devicePixelRatio || 1);
    const pixelW = Math.round(width * this.dpr);
    const pixelH = Math.round(this.layout.height * this.dpr);
    for (const c of [this.canvas, this.base, this.dataLayer]) {
      c.width = pixelW;
      c.height = pixelH;
    }
    this.canvas.style.height = `${this.layout.height}px`;
    this.grow = new Float32Array(this.layout.dots.length);
    this.active.clear();
    this.hover = -1;
    this.tip.hidden = true;
    this.layersReady = false;
    this.paintBase(false);
    this.kick();
  }

  private layer(c: HTMLCanvasElement): CanvasRenderingContext2D {
    const g = c.getContext("2d")!;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, c.width, c.height);
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    return g;
  }

  private paintBase(withDecoration: boolean): void {
    const g = this.layer(this.base);
    this.opts.underlay?.(g, this.width, this.layout.height);
    g.textBaseline = "middle";
    for (const label of this.layout.labels) {
      g.font = label.font ?? LABEL_FONT;
      g.fillStyle = label.color ?? MAP.label;
      g.textAlign = label.align ?? "left";
      g.fillText(label.text, label.x, label.y);
    }
    if (withDecoration) for (const d of this.layout.dots) if (d.data === undefined) fillDot(g, d.x, d.y, d.r, d.color);
  }

  private paintDataLayer(): void {
    const g = this.layer(this.dataLayer);
    for (const d of this.layout.dots) if (d.data !== undefined) fillDot(g, d.x, d.y, d.r, d.color);
  }

  private kick(): void {
    if (!this.raf) this.raf = requestAnimationFrame((now) => this.frame(now));
  }

  private frame(now: number): void {
    this.raf = 0;
    const dt = this.last ? Math.min(64, now - this.last) : 16;
    this.last = now;
    if (this.draw(now, dt)) this.kick();
    else this.last = 0;
  }

  /** Draws one frame and says whether another is needed. */
  private draw(now: number, dt: number): boolean {
    const { ctx, width, dpr } = this;
    const { dots } = this.layout;
    const ease = 1 - Math.exp(-dt / 70);
    let busy = false;

    for (const i of this.active) {
      const target = i === this.hover ? 1 : 0;
      const next = this.grow[i] + (target - this.grow[i]) * ease;
      this.grow[i] = Math.abs(target - next) < 0.004 ? target : next;
      if (this.grow[i] === target) {
        if (target === 0) this.active.delete(i);
      } else {
        busy = true;
      }
    }
    const dimTarget = this.hover >= 0 ? 1 : 0;
    this.dim += (dimTarget - this.dim) * ease;
    if (Math.abs(dimTarget - this.dim) < 0.004) this.dim = dimTarget;
    else busy = true;

    const sinceIntro = now - this.introAt;
    if (!this.layersReady && sinceIntro >= INTRO_TOTAL_MS) {
      this.paintBase(true);
      this.paintDataLayer();
      this.layersReady = true;
    }

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "copy";
    ctx.drawImage(this.base, 0, 0);
    ctx.globalCompositeOperation = "source-over";

    if (this.layersReady) {
      ctx.globalAlpha = 1 - 0.6 * this.dim;
      ctx.drawImage(this.dataLayer, 0, 0);
      ctx.globalAlpha = 1;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      for (const i of this.active) this.drawRaised(dots[i], this.grow[i]);
    } else if (sinceIntro > -1e8 && Number.isFinite(sinceIntro)) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      busy = true;
      for (let i = 0; i < dots.length; i++) {
        const d = dots[i];
        const delay = (d.x / width) * SWEEP_MS + (((i * 37) % 97) / 97) * SCATTER_MS;
        const t = clamp01((sinceIntro - delay) / DOT_MS);
        if (t <= 0) continue;
        fillDot(ctx, d.x, d.y, d.r * easeOutBack(t), d.color);
      }
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    return busy;
  }

  /** A hovered or shrinking dot: bigger, with a soft halo and a ring. */
  private drawRaised(d: Dot<T>, g: number): void {
    const { ctx } = this;
    const r = d.r * (1 + 0.9 * g);
    ctx.globalAlpha = 0.22 * g;
    fillDot(ctx, d.x, d.y, r + 9 * g, d.color);
    ctx.globalAlpha = 1;
    fillDot(ctx, d.x, d.y, r, d.color);
    if (g > 0.02) {
      ctx.globalAlpha = g * 0.85;
      ctx.strokeStyle = d.color;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(d.x, d.y, r + 3 + 3 * g, 0, 2 * Math.PI);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }

  private onPointer(e: PointerEvent): void {
    const box = this.canvas.getBoundingClientRect();
    const x = e.clientX - box.left;
    const y = e.clientY - box.top;
    const index = this.pick(x, y);
    if (index !== this.hover) this.setHover(index);
    if (index >= 0) this.moveTip(x, y);
  }

  private pick(x: number, y: number): number {
    if (!this.layersReady) return -1;
    let best = -1;
    let bestD2 = Number.POSITIVE_INFINITY;
    const { dots, hitRadius } = this.layout;
    for (let i = 0; i < dots.length; i++) {
      const d = dots[i];
      if (d.data === undefined) continue;
      const reach = Math.max(hitRadius, d.r + 2);
      const d2 = (d.x - x) ** 2 + (d.y - y) ** 2;
      if (d2 <= reach * reach && d2 < bestD2) [best, bestD2] = [i, d2];
    }
    return best;
  }

  private setHover(index: number): void {
    this.hover = index;
    if (index >= 0) this.active.add(index);
    const data = index >= 0 ? this.layout.dots[index].data : undefined;
    this.opts.onHover?.(data ?? null);
    this.canvas.style.cursor = index >= 0 ? "pointer" : "default";
    if (data === undefined) {
      this.tip.hidden = true;
    } else {
      this.tip.innerHTML = this.opts.tooltip(data);
      this.tip.hidden = false;
    }
    this.kick();
  }

  private moveTip(x: number, y: number): void {
    const maxX = this.width - this.tip.offsetWidth - 8;
    const maxY = this.layout.height - this.tip.offsetHeight - 8;
    const tx = x + 18 > maxX ? x - 18 - this.tip.offsetWidth : x + 18;
    this.tip.style.transform = `translate(${Math.max(8, tx)}px, ${Math.max(8, Math.min(y + 18, maxY))}px)`;
  }
}
