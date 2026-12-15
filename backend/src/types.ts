import type { Feature, LineString } from 'geojson';
import type { Coord, ProfilePoint } from './geo.js';
import type { OrsClient } from './ors.js';

export type Mode = 'shortLoops' | 'explore' | 'outAndBack' | 'custom';
export const MODES: Mode[] = ['shortLoops', 'explore', 'outAndBack', 'custom'];
/** Modes that build a loop of the target distance from the start. */
export type LoopMode = Exclude<Mode, 'custom'>;

export interface Preferences {
  avoidBusyRoads: boolean;
  preferFlat: boolean;
}

export interface SearchParams {
  mode: Mode;
  /** [lon, lat] */
  start: [number, number];
  /** Required for loop modes; optional (null) for custom, where it stretches the route with a detour. */
  targetKm: number | null;
  preferences: Preferences;
  /** Custom mode: start, stops…, finish as [lon, lat] (finish = start for a route back to the start). */
  waypoints?: [number, number][];
  /** 0 for the first search; 1, 2, … for "Generate more" (other seeds, bearings and detours). */
  round: number;
  /** Routes already shown ([lon, lat] lines); results that duplicate one of them are dropped. */
  exclude: Coord[][];
}

export interface ModeContext {
  client: OrsClient;
  start: [number, number];
  targetKm: number;
  quiet: boolean;
  /** "Generate more" round, 0 for the first search. */
  round: number;
}

export interface CustomContext {
  client: OrsClient;
  waypoints: [number, number][];
  targetKm: number | null;
  quiet: boolean;
  round: number;
}

/** A route produced by one of the modes, before sorting, dedupe and naming. */
export interface Candidate {
  /** Geometry drawn on the map (one loop for Short Loops). [lon, lat, ele] */
  coords: Coord[];
  /** Total distance including repeats, km */
  distanceKm: number;
  /** Total ascent/descent including repeats, m */
  ascent: number;
  descent: number;
  laps?: number;
  loopKm?: number;
  overlapPct?: number;
  turnaround?: Coord;
  /** Custom mode: an extra waypoint was added to reach the target distance. */
  detour?: boolean;
}

export interface RouteResult {
  id: string;
  /** e.g. "Route A – North" */
  name: string;
  mode: Mode;
  distanceKm: number;
  ascent: number;
  descent: number;
  /** e.g. "1.0 km loop × 3 = 3.0 km" or "Repeated roads: 4%" */
  modeInfo: string;
  geojson: Feature<LineString>;
  /** [distanceKm, elevationM, lon, lat] along the drawn geometry */
  profile: ProfilePoint[];
  laps?: number;
  loopKm?: number;
  overlapPct?: number;
  /** [lon, lat] */
  turnaround?: [number, number];
}
