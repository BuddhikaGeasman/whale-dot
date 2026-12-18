import { interpolateRgb, piecewise } from "d3-interpolate";

// Colours are sampled from the two reference images: the warm-to-purple traffic grid
// and the glowing density maps on black.

/** Sequential ramp for quantities: purple is low, orange is high, pale yellow is highest. */
const RAMP_STOPS = ["#3a1a75", "#7a2f9e", "#b0356f", "#f08a3a", "#fbd367", "#fff2c2"] as const;
export const ramp: (t: number) => string = piecewise(interpolateRgb, [...RAMP_STOPS]);
export const RAMP_GRADIENT = `linear-gradient(90deg, ${RAMP_STOPS.join(", ")})`;

/** Base map: black with faint grey-purple lines, like the reference maps. */
export const MAP = {
  ocean: "#000000",
  land: "#130e1b",
  landLine: "rgba(190, 168, 214, 0.5)",
  grid: "rgba(190, 168, 214, 0.07)",
  rim: "rgba(176, 53, 111, 0.55)",
  emptyDot: "#1d1526",
  label: "#8d8398",
} as const;

export type SpeciesId = "humpback" | "blue" | "sperm";

export interface Species {
  id: SpeciesId;
  label: string;
  latin: string;
  color: string;
}

export const SPECIES: readonly Species[] = [
  { id: "humpback", label: "Humpback whale", latin: "Megaptera novaeangliae", color: "#f2a33a" },
  { id: "sperm", label: "Sperm whale", latin: "Physeter macrocephalus", color: "#d4357f" },
  { id: "blue", label: "Blue whale", latin: "Balaenoptera musculus", color: "#5db030" },
];

export const speciesById = (id: SpeciesId): Species => SPECIES.find((s) => s.id === id)!;

/** Every species the presence map and the sounds cover. Only the three tagged species have tracks. */
export type WhaleId = SpeciesId | "fin" | "orca" | "gray" | "right";

interface Whale {
  id: WhaleId;
  label: string;
  latin: string;
}

export const WHALES: readonly Whale[] = [
  ...SPECIES.map(({ id, label, latin }): Whale => ({ id, label, latin })),
  { id: "fin", label: "Fin whale", latin: "Balaenoptera physalus" },
  { id: "orca", label: "Orca", latin: "Orcinus orca" },
  { id: "gray", label: "Gray whale", latin: "Eschrichtius robustus" },
  { id: "right", label: "Right whale", latin: "Eubalaena glacialis" },
];

export const whaleById = (id: WhaleId): Whale => WHALES.find((w) => w.id === id)!;
