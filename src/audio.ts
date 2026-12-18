import { assetUrl, type SoundCredit, type SoundCredits } from "./data";
import type { SpeciesId } from "./palette";

const STORAGE_KEY = "whale-dot:sound";
const VOLUME = 0.85;
const FADE_IN_MS = 180;
const FADE_OUT_MS = 450;
const SWITCH_FADE_MS = 120;

interface SoundState {
  enabled: boolean;
  playing: SpeciesId | null;
  /** The browser refused to play because the visitor has not clicked the page yet. */
  blocked: boolean;
}

function readStored(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === "on";
  } catch {
    return false;
  }
}

/** Plays one short species clip at a time. Off until the visitor turns it on; the choice persists. */
export class WhaleSounds {
  enabled = readStored();
  private clips = new Map<SpeciesId, HTMLAudioElement>();
  private fades = new Map<HTMLAudioElement, number>();
  private current: SpeciesId | null = null;
  private blocked = false;
  private listeners = new Set<(state: SoundState) => void>();

  constructor(private credits: SoundCredits) {
    for (const [id, credit] of Object.entries(credits) as [SpeciesId, SoundCredit][]) {
      const el = new Audio();
      el.preload = this.enabled ? "auto" : "none";
      el.src = assetUrl(credit.file);
      el.addEventListener("ended", () => {
        if (this.current === id) {
          this.current = null;
          this.emit();
        }
      });
      this.clips.set(id, el);
    }
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) this.stop(0);
    });
  }

  credit(id: SpeciesId): SoundCredit | undefined {
    return this.credits[id];
  }

  subscribe(listener: (state: SoundState) => void): void {
    this.listeners.add(listener);
    listener(this.state());
  }

  setEnabled(on: boolean): void {
    this.enabled = on;
    try {
      localStorage.setItem(STORAGE_KEY, on ? "on" : "off");
    } catch {
      /* private mode: the choice just will not persist */
    }
    if (on) for (const el of this.clips.values()) el.preload = "auto";
    else this.stop(SWITCH_FADE_MS);
    this.emit();
  }

  play(id: SpeciesId): void {
    const el = this.clips.get(id);
    if (!this.enabled || !el) return;
    if (this.current === id && !el.paused) return; // same species: let the clip keep playing
    // Only one clip at a time: quickly silence anything else that is still sounding.
    for (const other of this.clips.values()) {
      if (other !== el && !other.paused) this.fadeTo(other, 0, SWITCH_FADE_MS, () => other.pause());
    }
    this.cancelFade(el);
    el.currentTime = 0;
    el.volume = 0;
    this.current = id;
    this.emit();
    el.play().then(
      () => {
        this.blocked = false;
        this.fadeTo(el, VOLUME, FADE_IN_MS);
      },
      (err: unknown) => {
        this.blocked = (err as DOMException)?.name === "NotAllowedError";
        if (this.current === id) this.current = null;
        this.emit();
      },
    );
  }

  stop(fadeMs = FADE_OUT_MS): void {
    const id = this.current;
    if (!id) return;
    this.current = null;
    this.emit();
    const el = this.clips.get(id);
    if (!el) return;
    if (fadeMs === 0) {
      this.cancelFade(el);
      el.pause();
    } else {
      this.fadeTo(el, 0, fadeMs, () => el.pause());
    }
  }

  private state(): SoundState {
    return { enabled: this.enabled, playing: this.current, blocked: this.blocked };
  }

  private emit(): void {
    for (const listener of this.listeners) listener(this.state());
  }

  private cancelFade(el: HTMLAudioElement): void {
    const handle = this.fades.get(el);
    if (handle !== undefined) cancelAnimationFrame(handle);
    this.fades.delete(el);
  }

  private fadeTo(el: HTMLAudioElement, target: number, ms: number, done?: () => void): void {
    this.cancelFade(el);
    const from = el.volume;
    const t0 = performance.now();
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / ms);
      el.volume = from + (target - from) * k;
      if (k < 1) {
        this.fades.set(el, requestAnimationFrame(step));
      } else {
        this.fades.delete(el);
        done?.();
      }
    };
    this.fades.set(el, requestAnimationFrame(step));
  }
}
