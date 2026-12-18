import type { WhaleSounds } from "./audio";

/** Keeps a status line in step with the sound: what is playing, or what the visitor needs to do. `target` is what they hover. */
export function mountNowPlaying(el: HTMLElement, sounds: WhaleSounds, target: "path" | "dot"): void {
  sounds.subscribe(({ enabled, playing, blocked, mode }) => {
    el.className = "now-playing";
    const credit = playing ? sounds.credit(playing) : undefined;
    if (credit) {
      el.className = "now-playing is-on";
      el.innerHTML = `<b>${mode === "mix" ? "Featuring" : "Now playing"}</b> ${credit.title} · ${credit.creator} · ${credit.license}${credit.note ? ` · ${credit.note}` : ""}`;
    } else if (enabled && blocked) {
      el.textContent = `Your browser needs one click on the page before it will play sound. Click anywhere, then hover a ${target}.`;
    } else if (enabled) {
      el.textContent =
        mode === "mix" ? `Mix is on: every species plays quietly. Hover a ${target} to bring that species forward.` : `Sound is on. Hover a ${target} to hear that species.`;
    } else {
      el.innerHTML = `Sound is off. <button type="button" class="link" data-sound-toggle>Turn it on</button>, then hover a ${target}.`;
    }
  });
}
