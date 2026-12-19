import { assetUrl, type SoundCredit, type SoundCredits } from "./data";
import { WHALES, type WhaleId } from "./palette";

const ENABLED_KEY = "whale-dot:sound";
const PREFS_KEY = "whale-dot:sound-mix";
const ATTACK_S = 0.15; // time constant when a voice gets louder
const RELEASE_S = 0.35; // and when it gets quieter
const LEAVE_GRACE_MS = 280; // moving from one line to the next must not drop the sound in between
const MIX_RESTING = 0.5; // mix mode: level of every species when no line is hovered
const MIX_BEHIND = 0.2; // mix mode: level of the other species while one line is hovered

export type SoundMode = "hover" | "mix";
type Levels = Record<WhaleId, number>;

interface Prefs {
  volume: number;
  mode: SoundMode;
  levels: Levels;
}

interface SoundState {
  enabled: boolean;
  /** The species whose line is under the pointer and is audible. */
  playing: WhaleId | null;
  /** The browser refuses to run audio until the visitor clicks the page. */
  blocked: boolean;
  mode: SoundMode;
  volume: number;
  levels: Levels;
}

type AudioContextConstructor = typeof AudioContext;
const AudioContextClass: AudioContextConstructor =
  window.AudioContext ?? (window as unknown as { webkitAudioContext: AudioContextConstructor }).webkitAudioContext;

const clamp01 = (v: unknown, fallback: number): number => (typeof v === "number" && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : fallback);

function readEnabled(): boolean {
  try {
    return localStorage.getItem(ENABLED_KEY) === "on";
  } catch {
    return false;
  }
}

function readPrefs(): Prefs {
  const levels = Object.fromEntries(WHALES.map((w) => [w.id, 1])) as Levels;
  const prefs: Prefs = { volume: 0.5, mode: "hover", levels };
  try {
    const saved = JSON.parse(localStorage.getItem(PREFS_KEY) ?? "null") as Partial<Prefs> | null;
    if (saved) {
      prefs.volume = clamp01(saved.volume, prefs.volume);
      if (saved.mode === "mix") prefs.mode = "mix";
      for (const w of WHALES) levels[w.id] = clamp01(saved.levels?.[w.id], 1);
    }
  } catch {
    /* unreadable or unavailable storage: defaults */
  }
  return prefs;
}

/**
 * One continuous soundscape. Every species clip loops silently from the moment sound is turned on, and
 * hovering only changes how loud each loop is, so moving between lines never restarts a clip. In
 * "hover" mode one species is audible at a time; in "mix" mode all of them are, with the hovered one
 * brought forward. Off until the visitor turns it on; the choice and the mix are remembered.
 */
export class WhaleSounds {
  enabled = readEnabled();
  private prefs = readPrefs();
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private voices = new Map<WhaleId, GainNode>();
  private loading: Promise<void> | null = null;
  private hovered: WhaleId | null = null;
  private leaveTimer = 0;
  private listeners = new Set<(state: SoundState) => void>();

  constructor(private credits: SoundCredits) {
    if (this.enabled) this.start();
    // A page that opens with sound already on is silent until the first click or key press.
    const resume = () => {
      if (this.enabled && this.ctx?.state === "suspended") void this.ctx.resume();
    };
    document.addEventListener("pointerdown", resume, { capture: true });
    document.addEventListener("keydown", resume, { capture: true });
    document.addEventListener("visibilitychange", () => {
      if (!this.ctx) return;
      if (document.hidden) void this.ctx.suspend();
      else if (this.enabled) void this.ctx.resume();
    });
  }

  credit(id: WhaleId): SoundCredit | undefined {
    return this.credits[id];
  }

  subscribe(listener: (state: SoundState) => void): void {
    this.listeners.add(listener);
    listener(this.state());
  }

  setEnabled(on: boolean): void {
    this.enabled = on;
    try {
      localStorage.setItem(ENABLED_KEY, on ? "on" : "off");
    } catch {
      /* private mode: the choice just will not persist */
    }
    if (on) this.start();
    this.applyGains();
    if (!on) {
      window.setTimeout(() => {
        if (!this.enabled) void this.ctx?.suspend();
      }, 800);
    }
    this.emit();
  }

  setVolume(volume: number): void {
    this.prefs.volume = clamp01(volume, this.prefs.volume);
    this.changed();
  }

  setMode(mode: SoundMode): void {
    this.prefs.mode = mode;
    this.changed();
  }

  setLevel(id: WhaleId, level: number): void {
    this.prefs.levels[id] = clamp01(level, this.prefs.levels[id]);
    this.changed();
  }

  /** A line of this species is under the pointer. Cancels a pending fade-out from the previous line. */
  play(id: WhaleId): void {
    if (!this.enabled || !this.credits[id]) return; // a species without a recording stays silent
    window.clearTimeout(this.leaveTimer);
    this.hovered = id;
    this.applyGains();
    this.emit();
  }

  /** The pointer left a line. Waits briefly in case it lands on another line. */
  stop(graceMs = LEAVE_GRACE_MS): void {
    window.clearTimeout(this.leaveTimer);
    if (this.hovered === null) return;
    const release = () => {
      this.hovered = null;
      this.applyGains();
      this.emit();
    };
    if (graceMs === 0) release();
    else this.leaveTimer = window.setTimeout(release, graceMs);
  }

  private start(): void {
    if (!this.ctx) {
      const ctx = new AudioContextClass();
      const master = ctx.createGain();
      master.gain.value = 0;
      // Three loops can add up; the compressor keeps the sum from clipping.
      master.connect(ctx.createDynamicsCompressor()).connect(ctx.destination);
      ctx.addEventListener("statechange", () => this.emit());
      this.ctx = ctx;
      this.master = master;
    }
    void this.ctx.resume();
    void this.load();
  }

  private load(): Promise<void> {
    this.loading ??= Promise.all(
      (Object.entries(this.credits) as [WhaleId, SoundCredit][]).map(async ([id, credit]) => {
        const ctx = this.ctx!;
        const res = await fetch(assetUrl(credit.file));
        const buffer = await ctx.decodeAudioData(await res.arrayBuffer());
        const source = ctx.createBufferSource();
        source.buffer = buffer;
        source.loop = true;
        const gain = ctx.createGain();
        gain.gain.value = 0;
        source.connect(gain).connect(this.master!);
        source.start();
        this.voices.set(id, gain);
      }),
    ).then(
      () => this.applyGains(),
      () => {
        this.loading = null; // a failed download is retried the next time sound is turned on
      },
    );
    return this.loading;
  }

  private levelOf(id: WhaleId): number {
    if (!this.enabled) return 0;
    const level = this.prefs.levels[id];
    if (this.prefs.mode === "hover") return this.hovered === id ? level : 0;
    if (this.hovered === null) return level * MIX_RESTING;
    return level * (this.hovered === id ? 1 : MIX_BEHIND);
  }

  private applyGains(): void {
    const { ctx, master } = this;
    if (!ctx || !master) return;
    const now = ctx.currentTime;
    master.gain.setTargetAtTime(this.enabled ? this.prefs.volume ** 2 : 0, now, 0.08);
    for (const [id, gain] of this.voices) {
      const target = this.levelOf(id);
      gain.gain.setTargetAtTime(target, now, target > gain.gain.value ? ATTACK_S : RELEASE_S);
    }
  }

  private changed(): void {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(this.prefs));
    } catch {
      /* not persisted */
    }
    this.applyGains();
    this.emit();
  }

  private state(): SoundState {
    const blocked = this.enabled && this.ctx !== null && this.ctx.state !== "running";
    const audible = this.enabled && !blocked && this.hovered !== null && this.prefs.levels[this.hovered] > 0;
    return {
      enabled: this.enabled,
      playing: audible ? this.hovered : null,
      blocked,
      mode: this.prefs.mode,
      volume: this.prefs.volume,
      levels: { ...this.prefs.levels },
    };
  }

  private emit(): void {
    const state = this.state();
    for (const listener of this.listeners) listener(state);
  }
}
