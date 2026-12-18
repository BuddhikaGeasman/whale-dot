// Downloads satellite-tag fixes from GBIF and writes public/data/tracks.json.
// Only records whose own license is CC0 or CC BY are kept, so the site can republish them.
// Raw pages are cached in data/raw so reruns are cheap. Usage: node scripts/fetch-tracks.mjs
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const rawDir = resolve(root, "data/raw");
const outFile = resolve(root, "public/data/tracks.json");

const GBIF = "https://api.gbif.org/v1";
const ACCEPTED_LICENSES = new Set([
  "http://creativecommons.org/publicdomain/zero/1.0/legalcode",
  "http://creativecommons.org/licenses/by/4.0/legalcode",
]);

// One entry per tag dataset. `tagId` turns a GBIF record into an id for one tagged animal.
const SOURCES = [
  {
    species: "humpback",
    scientificName: "Megaptera novaeangliae",
    datasetKey: "b86fe411-8e62-4cd0-aab2-914d75401598",
    tagId: (r) => (r.occurrenceID ?? "").split(":")[0],
  },
  {
    species: "blue",
    scientificName: "Balaenoptera musculus",
    datasetKey: "6942e235-3ac0-418a-a042-f515cc7da235",
    tagId: (r) => r.organismID,
  },
  {
    species: "sperm",
    scientificName: "Physeter macrocephalus",
    datasetKey: "f353d213-008e-4ee1-835b-f30c17e261d6",
    tagId: (r) => r.organismID,
  },
];

const MAX_SPEED_KMH = 20; // faster than this between two fixes is an Argos location error
const SEGMENT_GAP_DAYS = 7; // a longer silence starts a new line segment
const MIN_TRACK_DAYS = 7;

async function getJson(url, cacheName) {
  const cacheFile = resolve(rawDir, cacheName);
  if (existsSync(cacheFile)) return JSON.parse(await readFile(cacheFile, "utf8"));
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { headers: { "user-agent": "whale-dot (github.com/buddhikageasman/whale-dot)" }, signal: AbortSignal.timeout(30000) });
      if (!res.ok) throw new Error(`${res.status} ${url}`);
      const json = await res.json();
      await writeFile(cacheFile, JSON.stringify(json));
      return json;
    } catch (err) {
      if (attempt >= 4) throw err;
      await new Promise((r) => setTimeout(r, 2000 * attempt));
    }
  }
}

// GBIF gets slow and unreliable past a few thousand rows, so each (year, month) slice is paged on its own.
async function fetchRecords(source) {
  const filter = `datasetKey=${source.datasetKey}&scientificName=${encodeURIComponent(source.scientificName)}&hasCoordinate=true&hasGeospatialIssue=false`;
  const years = await getJson(`${GBIF}/occurrence/search?${filter}&limit=0&facet=year&facetLimit=200`, `${source.species}-years.json`);
  const slices = [];
  for (const { name: year } of years.facets[0].counts) {
    for (let month = 1; month <= 12; month++) slices.push({ year, month });
  }
  const records = [];
  for (let i = 0; i < slices.length; i += 4) {
    const batch = await Promise.all(
      slices.slice(i, i + 4).map(async ({ year, month }) => {
        const base = `${GBIF}/occurrence/search?${filter}&year=${year}&month=${month}&limit=300`;
        const out = [];
        for (let offset = 0; ; offset += 300) {
          const page = await getJson(`${base}&offset=${offset}`, `${source.species}-${year}-${month}-${offset}.json`);
          out.push(...page.results);
          if (page.endOfRecords) return out;
        }
      }),
    );
    records.push(...batch.flat());
    process.stdout.write(`\r${source.species}: ${Math.min(i + 4, slices.length)}/${slices.length} slices, ${records.length} records`);
  }
  process.stdout.write("\n");
  return records;
}

const toRad = (d) => (d * Math.PI) / 180;
function haversineKm(a, b) {
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

// Sort by time, drop fixes that imply an impossible speed, keep the first fix of each UTC day.
function cleanFixes(fixes) {
  fixes.sort((a, b) => a.t - b.t);
  const kept = [];
  for (const fix of fixes) {
    const prev = kept.at(-1);
    if (prev) {
      const hours = (fix.t - prev.t) / 3.6e6;
      if (hours > 0 && haversineKm(prev, fix) / hours > MAX_SPEED_KMH) continue;
    }
    kept.push(fix);
  }
  const daily = [];
  let lastDay = null;
  for (const fix of kept) {
    const day = Math.floor(fix.t / 864e5);
    if (day !== lastDay) daily.push(fix);
    lastDay = day;
  }
  return { kept: kept.length, daily };
}

function toSegments(daily) {
  const segments = [];
  let current = [];
  for (const fix of daily) {
    const prev = current.at(-1);
    if (prev && (fix.t - prev.t) / 864e5 > SEGMENT_GAP_DAYS) {
      segments.push(current);
      current = [];
    }
    current.push(fix);
  }
  if (current.length) segments.push(current);
  return segments.filter((s) => s.length > 1);
}

async function datasetCredit(datasetKey) {
  const d = await getJson(`${GBIF}/dataset/${datasetKey}`, `dataset-${datasetKey}.json`);
  const doi = d.doi ? `https://doi.org/${d.doi.replace(/^doi:/, "")}` : `https://www.gbif.org/dataset/${datasetKey}`;
  return { title: d.title, doi, url: `https://www.gbif.org/dataset/${datasetKey}`, license: d.license.includes("zero") ? "CC0 1.0" : "CC BY 4.0" };
}

await mkdir(rawDir, { recursive: true });
await mkdir(dirname(outFile), { recursive: true });

const tracks = [];
const sources = [];
const stats = {};
for (const source of SOURCES) {
  const records = await fetchRecords(source);
  const licensed = records.filter((r) => ACCEPTED_LICENSES.has(r.license) && r.eventDate && r.decimalLatitude != null);
  const byTag = new Map();
  for (const r of licensed) {
    const id = source.tagId(r);
    if (!id) continue;
    const t = Date.parse(r.eventDate.endsWith("Z") || r.eventDate.length <= 10 ? r.eventDate : `${r.eventDate}Z`);
    if (Number.isNaN(t)) continue;
    if (!byTag.has(id)) byTag.set(id, []);
    byTag.get(id).push({ t, lat: r.decimalLatitude, lon: r.decimalLongitude });
  }
  let kept = 0;
  let made = 0;
  for (const [id, fixes] of byTag) {
    const { kept: n, daily } = cleanFixes(fixes);
    const spanDays = daily.length > 1 ? (daily.at(-1).t - daily[0].t) / 864e5 : 0;
    if (spanDays < MIN_TRACK_DAYS) continue;
    const segs = toSegments(daily);
    let km = 0;
    for (const seg of segs) for (let i = 1; i < seg.length; i++) km += haversineKm(seg[i - 1], seg[i]);
    kept += n;
    made++;
    tracks.push({
      id: `${source.species}-${id}`,
      sp: source.species,
      start: new Date(daily[0].t).toISOString().slice(0, 10),
      end: new Date(daily.at(-1).t).toISOString().slice(0, 10),
      days: Math.round(spanDays),
      fixes: n,
      km: Math.round(km),
      // [longitude, latitude, whole days since the first fix]
      segs: segs.map((s) => s.map((f) => [Math.round(f.lon * 100) / 100, Math.round(f.lat * 100) / 100, Math.round((f.t - daily[0].t) / 864e5)])),
    });
  }
  stats[source.species] = { downloaded: records.length, licenseOk: licensed.length, tags: byTag.size, tracksKept: made, fixesKept: kept };
  sources.push({ species: source.species, ...(await datasetCredit(source.datasetKey)) });
}

tracks.sort((a, b) => b.km - a.km);
await writeFile(outFile, JSON.stringify({ generated: new Date().toISOString().slice(0, 10), sources, tracks }));
console.table(stats);
console.log(`${tracks.length} tracks -> ${outFile}`);
