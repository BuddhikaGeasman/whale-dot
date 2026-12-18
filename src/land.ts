import { feature } from "topojson-client";
import type { GeometryCollection, Topology } from "topojson-specification";
import coarse from "world-atlas/land-110m.json";
import detailedUrl from "world-atlas/land-50m.json?url";

const toLand = (topology: unknown) => {
  const topo = topology as Topology<{ land: GeometryCollection }>;
  return feature(topo, topo.objects.land);
};

/** Small outline, bundled, enough for the flat dot map. */
export const land = toLand(coarse);

/** Sharper outline for the zoomed globe. A separate file, fetched after the page is up. */
export async function loadDetailedLand(): Promise<typeof land> {
  const res = await fetch(detailedUrl);
  if (!res.ok) throw new Error(`Could not load land outline: ${res.status}`);
  return toLand(await res.json());
}
