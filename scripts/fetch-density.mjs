// Downloads OBIS record counts on a 1.40625 degree grid and writes public/data/density.json.
// The OBIS grid endpoint needs no key. Usage: node scripts/fetch-density.mjs
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const outFile = resolve(root, "public/data/density.json");

const SPECIES = {
  humpback: "Megaptera novaeangliae",
  blue: "Balaenoptera musculus",
  sperm: "Physeter macrocephalus",
  fin: "Balaenoptera physalus",
  orca: "Orcinus orca",
  gray: "Eschrichtius robustus",
  right: "Eubalaena glacialis", // North Atlantic right whale
};
const GRID_PRECISION = 3; // geohash precision 3 on OBIS: 1.40625 x 1.40625 degree cells
const CELL_DEGREES = 1.40625;

async function getJson(url) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { headers: { "user-agent": "whale-dot (github.com/buddhikageasman/whale-dot)" }, signal: AbortSignal.timeout(30000) });
      if (!res.ok) throw new Error(`${res.status} ${url}`);
      return await res.json();
    } catch (err) {
      if (attempt >= 4) throw err;
      await new Promise((r) => setTimeout(r, 2000 * attempt));
    }
  }
}

const result = { generated: new Date().toISOString().slice(0, 10), cellDegrees: CELL_DEGREES, species: {} };
for (const [key, scientificName] of Object.entries(SPECIES)) {
  const name = encodeURIComponent(scientificName);
  const grid = await getJson(`https://api.obis.org/v3/occurrence/grid/${GRID_PRECISION}?scientificname=${name}`);
  const { total } = await getJson(`https://api.obis.org/v3/occurrence?scientificname=${name}&size=0`);
  // [centre longitude, centre latitude, record count]
  const cells = grid.features.map((f) => {
    const ring = f.geometry.coordinates[0];
    const lons = ring.map((p) => p[0]);
    const lats = ring.map((p) => p[1]);
    const lon = (Math.min(...lons) + Math.max(...lons)) / 2;
    const lat = (Math.min(...lats) + Math.max(...lats)) / 2;
    return [Math.round(lon * 1000) / 1000, Math.round(lat * 1000) / 1000, f.properties.n];
  });
  result.species[key] = { scientificName, records: total, cells };
  console.log(`${key}: ${cells.length} cells, ${total} records`);
}

await mkdir(dirname(outFile), { recursive: true });
await writeFile(outFile, JSON.stringify(result));
console.log(`-> ${outFile}`);
