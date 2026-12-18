// Downloads the source recordings from Wikimedia Commons, cuts the loudest 3 to 4 seconds (made to loop seamlessly)
// of each, and writes public/sounds/*.mp3 plus public/data/sounds.json with the credits.
// Needs ffmpeg on PATH. Usage: node scripts/build-sounds.mjs
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const rawDir = resolve(root, "data/raw/sounds");
const soundDir = resolve(root, "public/sounds");
const creditsFile = resolve(root, "public/data/sounds.json");

// Every recording here is public domain, CC0 or CC BY. Check the Commons page before adding one.
const CLIPS = [
  {
    species: "humpback",
    commonsFile: "Humpback-Whale-Song-on-the-Southern-Ocean-Feeding-Grounds-Implications-for-Cultural-Transmission-pone.0079422.s003.oga",
    seconds: 4,
    title: "Humpback song, New Caledonia 2010",
    creator: "Garland E, Gedamke J, Rekdahl M, Noad M, Garrigue C, Gales N",
    license: "CC BY 2.5",
    licenseUrl: "https://creativecommons.org/licenses/by/2.5/",
    origin: "Acoustic File S3, PLOS ONE (2013), doi:10.1371/journal.pone.0079422",
    note: "",
  },
  {
    species: "blue",
    commonsFile: "Blue Whale South Pacific.ogg",
    seconds: 4,
    title: "Southern blue whale call",
    creator: "NOAA Pacific Marine Environmental Laboratory",
    license: "Public domain (US government work)",
    licenseUrl: "https://commons.wikimedia.org/wiki/Template:PD-USGov-NOAA",
    origin: "https://www.pmel.noaa.gov/acoustics/whales/sounds/sounds_whales_blue.html",
    note: "Sped up 10 times by NOAA so the low-frequency call is audible.",
  },
  {
    species: "sperm",
    commonsFile: "Sperm Whale Normal Clicks.ogg",
    seconds: 3,
    title: "Sperm whale clicks",
    creator: "NOAA Southwest Fisheries Science Center",
    license: "Public domain (US government work)",
    licenseUrl: "https://commons.wikimedia.org/wiki/Template:PD-USGov-NOAA",
    origin: "https://www.fisheries.noaa.gov/west-coast/science-data/marine-mammal-sounds",
    note: "",
  },
  {
    species: "orca",
    url: "https://upload.wikimedia.org/wikipedia/commons/e/eb/Killer_whale_residents_broadband.ogg",
    page: "https://commons.wikimedia.org/wiki/File:Killer_whale_residents_broadband.ogg",
    seconds: 4,
    title: "Killer whale calls, Glacier Bay",
    creator: "US National Park Service",
    license: "Public domain (US government work)",
    licenseUrl: "https://commons.wikimedia.org/wiki/Template:PD-USGov-NPS",
    origin: "Hydrophone near the mouth of Glacier Bay, Alaska",
    note: "",
  },
  {
    species: "fin",
    url: "https://www.fisheries.noaa.gov/s3/2023-04/Baph-song-NOAA-PAGroup-05-x5speed-fin-clip.mp3",
    page: "https://www.fisheries.noaa.gov/national/science-data/sounds-ocean-mammals",
    seconds: 4,
    title: "Fin whale song",
    creator: "NOAA Northeast Fisheries Science Center, Passive Acoustics Branch",
    license: "Public domain (US government work)",
    licenseUrl: "https://www.fisheries.noaa.gov/national/science-data/sounds-ocean-mammals",
    origin: "NOAA Fisheries, Sounds in the Ocean: marine mammals",
    note: "Played 5 times faster by NOAA so the low-frequency song is audible.",
  },
  {
    species: "right",
    url: "https://www.fisheries.noaa.gov/s3/2023-04/Eugl-upcall-NOAA-PAGroup-01-right-clip-1.mp3",
    page: "https://www.fisheries.noaa.gov/national/science-data/sounds-ocean-mammals",
    seconds: 4,
    title: "North Atlantic right whale upcall",
    creator: "NOAA Northeast Fisheries Science Center, Passive Acoustics Branch",
    license: "Public domain (US government work)",
    licenseUrl: "https://www.fisheries.noaa.gov/national/science-data/sounds-ocean-mammals",
    origin: "NOAA Fisheries, Sounds in the Ocean: marine mammals",
    note: "",
  },
];

const SAMPLE_RATE = 22050;
const WINDOW_SECONDS = 0.25;
const CROSSFADE_SECONDS = 0.5; // the end of each clip blends into its start so it can loop without a click

// A clip is either a Wikimedia Commons file (commonsFile) or a direct download (url, with page as its credit link).
async function download(clip) {
  const file = clip.commonsFile ?? clip.url.split("/").pop();
  const dest = resolve(rawDir, file);
  if (existsSync(dest)) return dest;
  const url = clip.url ?? `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(file)}`;
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(url, { headers: { "user-agent": "whale-dot (github.com/buddhikageasman/whale-dot)" }, redirect: "follow" });
    if (res.ok) {
      await writeFile(dest, Buffer.from(await res.arrayBuffer()));
      return dest;
    }
    if (attempt >= 3) throw new Error(`${res.status} ${url}`);
    const retryAfter = Number(res.headers.get("retry-after")); // Wikimedia asks scrapers to wait, sometimes 10 minutes
    await new Promise((r) => setTimeout(r, Math.min(retryAfter || 15, 900) * 1000));
  }
}

// Start time of the window with the highest mean energy.
function loudestStart(path, seconds) {
  const pcm = execFileSync("ffmpeg", ["-v", "error", "-i", path, "-ac", "1", "-ar", String(SAMPLE_RATE), "-f", "f32le", "-"], { maxBuffer: 1 << 28 });
  const samples = new Float32Array(pcm.buffer, pcm.byteOffset, Math.floor(pcm.byteLength / 4));
  const win = Math.round(WINDOW_SECONDS * SAMPLE_RATE);
  const energy = [];
  for (let i = 0; i + win <= samples.length; i += win) {
    let sum = 0;
    for (let j = i; j < i + win; j++) sum += samples[j] * samples[j];
    energy.push(sum / win);
  }
  const need = Math.round(seconds / WINDOW_SECONDS);
  let best = 0;
  let bestSum = -1;
  for (let i = 0; i + need <= energy.length; i++) {
    let sum = 0;
    for (let j = i; j < i + need; j++) sum += energy[j];
    if (sum > bestSum) [best, bestSum] = [i, sum];
  }
  return { start: best * WINDOW_SECONDS, totalSeconds: samples.length / SAMPLE_RATE };
}

await mkdir(rawDir, { recursive: true });
await mkdir(soundDir, { recursive: true });
const credits = {};
for (const clip of CLIPS) {
  const input = await download(clip);
  const { start, totalSeconds } = loudestStart(input, clip.seconds + CROSSFADE_SECONDS);
  const seconds = Math.min(clip.seconds, totalSeconds - CROSSFADE_SECONDS);
  const xf = CROSSFADE_SECONDS;
  // Cut seconds + xf. The first xf seconds are mixed with the extra xf seconds after the end
  // (fading in against fading out), so the last sample flows straight into the first.
  const filter = [
    "[0:a]loudnorm=I=-20:TP=-2:LRA=7,asplit=3[h][t][b]",
    `[h]atrim=0:${xf},asetpts=PTS-STARTPTS,afade=t=in:d=${xf}[hf]`,
    `[t]atrim=${seconds}:${seconds + xf},asetpts=PTS-STARTPTS,afade=t=out:d=${xf}[tf]`,
    `[b]atrim=${xf}:${seconds},asetpts=PTS-STARTPTS[bd]`,
    "[hf][tf]amix=inputs=2:normalize=0[ov]",
    "[ov][bd]concat=n=2:v=0:a=1[out]",
  ].join(";");
  const out = resolve(soundDir, `${clip.species}.mp3`);
  execFileSync("ffmpeg", [
    "-v", "error", "-y", "-ss", String(start), "-t", String(seconds + xf), "-i", input,
    "-ac", "1", "-ar", "32000", "-filter_complex", filter, "-map", "[out]",
    "-c:a", "libmp3lame", "-b:a", "56k", out,
  ]);
  credits[clip.species] = {
    file: `sounds/${clip.species}.mp3`,
    seconds,
    title: clip.title,
    creator: clip.creator,
    license: clip.license,
    licenseUrl: clip.licenseUrl,
    origin: clip.origin,
    note: clip.note,
    sourceUrl: clip.page ?? `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(clip.commonsFile.replaceAll(" ", "_"))}`,
    sourceStart: start,
  };
  console.log(`${clip.species}: ${seconds}s from ${start}s of ${totalSeconds.toFixed(1)}s`);
}
await writeFile(creditsFile, JSON.stringify(credits, null, 2));
