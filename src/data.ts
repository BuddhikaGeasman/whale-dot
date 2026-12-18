import type { SpeciesId, WhaleId } from "./palette";

export interface Track {
  id: string;
  sp: SpeciesId;
  start: string;
  end: string;
  days: number;
  fixes: number;
  km: number;
  /** Line segments of [longitude, latitude, whole days since `start`], one fix per day. */
  segs: [number, number, number][][];
}

interface TrackSource {
  species: SpeciesId;
  title: string;
  doi: string;
  url: string;
  license: string;
}

export interface TracksFile {
  generated: string;
  sources: TrackSource[];
  tracks: Track[];
}

export interface DensityFile {
  generated: string;
  cellDegrees: number;
  species: Record<WhaleId, { scientificName: string; records: number; cells: [number, number, number][] }>;
}

export interface SoundCredit {
  file: string;
  seconds: number;
  title: string;
  creator: string;
  license: string;
  licenseUrl: string;
  origin: string;
  note: string;
  sourceUrl: string;
}

/** Gray whales have no open recording, so they are missing here. */
export type SoundCredits = Partial<Record<WhaleId, SoundCredit>>;

export const assetUrl = (path: string): string => `${import.meta.env.BASE_URL}${path}`;

export async function loadJson<T>(path: string): Promise<T> {
  const res = await fetch(assetUrl(path));
  if (!res.ok) throw new Error(`Could not load ${path}: ${res.status}`);
  return res.json() as Promise<T>;
}
