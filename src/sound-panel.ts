import type { SoundMode, WhaleSounds } from "./audio";
import { WHALES, type WhaleId } from "./palette";

const MODE_HELP = {
  hover: "One species at a time: the one whose line or dot you are on. The sound carries on from where it was when you move to another.",
  mix: "All species play quietly together, and the one you hover comes forward. Set each level below.",
} as const;

/** The sound settings button and its panel: volume, mode, and a level per species. */
export function mountSoundPanel(root: HTMLElement, sounds: WhaleSounds): void {
  root.innerHTML = `
    <button class="sound-settings" type="button" aria-expanded="false" aria-controls="sound-panel" aria-label="Sound settings">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h9M17 7h3M4 17h3M11 17h9" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><circle cx="15" cy="7" r="2.2" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="9" cy="17" r="2.2" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>
    </button>
    <div class="sound-panel" id="sound-panel" role="group" aria-label="Sound settings" hidden>
      <label class="sound-row"><span>Volume</span><input type="range" min="0" max="100" step="1" data-volume /><output></output></label>
      <div class="chips" role="group" aria-label="Sound mode">
        <button class="chip" type="button" data-mode="hover" aria-pressed="true">Follow hover</button>
        <button class="chip" type="button" data-mode="mix" aria-pressed="false">Mix</button>
      </div>
      <p class="fine" data-mode-help></p>
      ${WHALES.filter((w) => sounds.credit(w.id))
        .map(
          (w) =>
            `<label class="sound-row"><span>${w.label.replace(" whale", "")}</span><input type="range" min="0" max="100" step="1" data-level="${w.id}" /><output></output></label>`,
        )
        .join("")}
    </div>`;

  const toggle = root.querySelector<HTMLButtonElement>(".sound-settings")!;
  const panel = root.querySelector<HTMLElement>(".sound-panel")!;
  const volume = root.querySelector<HTMLInputElement>("[data-volume]")!;
  const help = root.querySelector<HTMLElement>("[data-mode-help]")!;
  const modes = [...root.querySelectorAll<HTMLButtonElement>("[data-mode]")];
  const levels = [...root.querySelectorAll<HTMLInputElement>("[data-level]")];

  const setOpen = (open: boolean) => {
    panel.hidden = !open;
    toggle.setAttribute("aria-expanded", String(open));
  };
  toggle.addEventListener("click", () => setOpen(Boolean(panel.hidden)));
  document.addEventListener("pointerdown", (e) => {
    if (!panel.hidden && !panel.contains(e.target as Node) && !toggle.contains(e.target as Node)) setOpen(false);
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !panel.hidden) {
      setOpen(false);
      toggle.focus();
    }
  });

  const show = (input: HTMLInputElement, value: number) => {
    input.value = String(Math.round(value * 100));
    input.nextElementSibling!.textContent = `${Math.round(value * 100)}%`;
  };
  volume.addEventListener("input", () => sounds.setVolume(Number(volume.value) / 100));
  levels.forEach((input) => input.addEventListener("input", () => sounds.setLevel(input.dataset.level as WhaleId, Number(input.value) / 100)));
  modes.forEach((btn) => btn.addEventListener("click", () => sounds.setMode(btn.dataset.mode as SoundMode)));

  sounds.subscribe((state) => {
    show(volume, state.volume);
    levels.forEach((input) => show(input, state.levels[input.dataset.level as WhaleId]));
    modes.forEach((btn) => btn.setAttribute("aria-pressed", String(btn.dataset.mode === state.mode)));
    help.textContent = MODE_HELP[state.mode];
  });
}
