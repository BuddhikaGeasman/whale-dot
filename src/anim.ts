export const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export const clamp01 = (t: number): number => Math.min(1, Math.max(0, t));
export const easeOutCubic = (t: number): number => 1 - (1 - t) ** 3;
export const easeOutBack = (t: number): number => {
  const c1 = 1.70158;
  return 1 + (c1 + 1) * (t - 1) ** 3 + c1 * (t - 1) ** 2;
};

/** Runs once, the first time the element is on screen. */
export function whenVisible(el: Element, run: () => void, threshold = 0.15): void {
  const io = new IntersectionObserver((entries) => {
    if (entries.some((e) => e.isIntersecting)) {
      io.disconnect();
      run();
    }
  }, { threshold });
  io.observe(el);
}

/** Calls frame(0..1) every animation frame for `ms`, ending exactly on 1. */
export function animate(ms: number, frame: (t: number) => void): void {
  if (reducedMotion) return frame(1);
  const t0 = performance.now();
  const step = (now: number) => {
    const t = clamp01((now - t0) / ms);
    frame(t);
    if (t < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/** Counts a number up from zero with an ease-out. */
export function countUp(el: HTMLElement, value: number, decimals: number, ms: number, delayMs = 0): void {
  const formatter = new Intl.NumberFormat("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  if (reducedMotion) {
    el.textContent = formatter.format(value);
    return;
  }
  setTimeout(() => animate(ms, (t) => (el.textContent = formatter.format(value * easeOutCubic(t)))), delayMs);
}
