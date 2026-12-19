import "./style.css";
import { WhaleSounds } from "./audio";
import { loadJson, type DensityFile, type SoundCredit, type SoundCredits, type TracksFile } from "./data";
import { mountDensity } from "./density";
import { mountFlow } from "./flow";
import { mountMap } from "./map";
import { mountShare } from "./share";
import { mountSoundPanel } from "./sound-panel";
import { mountSummary } from "./summary";
import { mountCommuter } from "./story";
import { whaleCutoutSvg } from "./cutout";
import { WHALES, type WhaleId } from "./palette";

const el = (id: string) => document.getElementById(id)!;

// The paper whale blows its spout while the data files download.
const loading = document.createElement("div");
loading.className = "loading";
loading.setAttribute("role", "status");
loading.innerHTML = `${whaleCutoutSvg({ spout: true })}<p>Waking the whales…</p>`;
document.querySelector(".hero")!.after(loading);

const [tracksFile, density, soundCredits] = await Promise.all([
  loadJson<TracksFile>("data/tracks.json"),
  loadJson<DensityFile>("data/density.json"),
  loadJson<SoundCredits>("data/sounds.json"),
]);

const sounds = new WhaleSounds(soundCredits);
mountSoundPanel(document.querySelector<HTMLElement>("[data-sound-settings]")!, sounds);

const globe = mountMap(el("map"), tracksFile.tracks, sounds);
mountCommuter(el("commuter"), tracksFile.tracks, globe, sounds);
mountSummary(el("summary"), tracksFile.tracks);
mountShare(el("share"), tracksFile.tracks);
mountFlow(el("flow"), tracksFile.tracks);
mountDensity(el("density"), density, sounds);
mountCredits(el("credits"));
loading.classList.add("is-done");
loading.addEventListener("transitionend", () => loading.remove(), { once: true });
window.setTimeout(() => loading.remove(), 1000);

// Every toggle button on the page (header and the hint under the map) shares one state.
document.addEventListener("click", (e) => {
  if ((e.target as Element).closest("[data-sound-toggle]")) sounds.setEnabled(!sounds.enabled);
});
sounds.subscribe(({ enabled }) => {
  document.querySelectorAll<HTMLElement>(".sound[data-sound-toggle]").forEach((btn) => {
    btn.setAttribute("aria-pressed", String(enabled));
    btn.querySelector("[data-sound-label]")!.textContent = enabled ? "Sound on" : "Sound off";
  });
});

function mountCredits(root: HTMLElement): void {
  const label = (id: WhaleId) => WHALES.find((w) => w.id === id)?.label ?? id;
  root.innerHTML = `
    <div class="panel-head"><h2>Data and sound credits</h2><p>Everything here is open data. Processed files were built on ${tracksFile.generated}.</p></div>
    <div class="credits-grid">
      <div>
        <h3>Satellite tracks</h3>
        <ul>${tracksFile.sources
          .map((s) => `<li>${label(s.species)}: <a href="${s.doi}">${s.title}</a>, ${s.license}, via <a href="${s.url}">GBIF</a>.</li>`)
          .join("")}</ul>
        <p class="fine">Only records licensed CC0 or CC BY are used. Positions are cleaned of impossible jumps and thinned to one per day.</p>
      </div>
      <div>
        <h3>Presence map</h3>
        <ul><li>Record counts per grid cell from <a href="https://obis.org">OBIS</a>, the Ocean Biodiversity Information System, fetched ${density.generated}. Only totals per cell are republished, never individual records. Datasets in OBIS carry their own licenses (mostly CC0, CC BY and CC BY-NC).</li></ul>
      </div>
      <div>
        <h3>Whale sounds</h3>
        <ul>${(Object.entries(soundCredits) as [WhaleId, SoundCredit][])
          .map(
            ([id, c]) =>
              `<li>${label(id)}: <a href="${c.sourceUrl}">${c.title}</a> by ${c.creator}, <a href="${c.licenseUrl}">${c.license}</a>.${c.note ? ` ${c.note}` : ""} Clips are trimmed to ${Math.round(c.seconds)} seconds, volume-normalised and looped seamlessly.</li>`,
          )
          .join("")}</ul>
      </div>
      <div>
        <h3>Code and base map</h3>
        <ul>
          <li>Land outlines from <a href="https://github.com/topojson/world-atlas">world-atlas</a> (Natural Earth, public domain).</li>
          <li>Source and data scripts on <a href="https://github.com/buddhikageasman/whale-dot">GitHub</a>.</li>
        </ul>
      </div>
    </div>`;
}
