import type { Feature, LineString } from 'geojson';

export type Mode = 'shortLoops' | 'explore' | 'outAndBack' | 'custom';
/** Modes that build a loop of the target distance from the start point. */
export type LoopMode = Exclude<Mode, 'custom'>;
export const LOOP_MODES: LoopMode[] = ['shortLoops', 'explore', 'outAndBack'];

export const MODE_LABELS: Record<Mode, string> = {
  shortLoops: 'Short Loops',
  explore: 'Explore',
  outAndBack: 'Out & Back',
  custom: 'Custom',
};

/** "loop": a loop of the target distance from the start; "custom": through the user's own points. */
export type PlanType = 'loop' | 'custom';

export interface Preferences {
  avoidBusyRoads: boolean;
  preferFlat: boolean;
}

/** [distanceKm, elevationM, lon, lat] */
export type ProfilePoint = [number, number, number, number];

/** As returned by POST /api/route */
export interface RouteResult {
  id: string;
  name: string;
  mode: Mode;
  distanceKm: number;
  ascent: number;
  descent: number;
  modeInfo: string;
  geojson: Feature<LineString>;
  profile: ProfilePoint[];
  laps?: number;
  loopKm?: number;
  overlapPct?: number;
  turnaround?: [number, number];
}

export interface Favorite {
  id: string;
  /** id of the generated route it was saved from */
  routeId?: string;
  name: string;
  mode: Mode;
  /** simplified with turf.simplify, coordinates [lon, lat, ele] */
  geojson: Feature<LineString>;
  distanceKm: number;
  ascent: number;
  descent: number;
  /** ISO date-time */
  date: string;
  modeInfo: string;
  turnaround?: [number, number];
}

/** What the map, cards and PNG export work with (a search result or an opened favorite). */
export interface RouteView {
  id: string;
  name: string;
  mode: Mode;
  distanceKm: number;
  ascent: number;
  descent: number;
  modeInfo: string;
  /** [lon, lat, ele?] */
  coords: number[][];
  profile: ProfilePoint[];
  turnaround?: [number, number];
  laps?: number;
  favoriteId?: string;
}

export interface Home {
  lat: number;
  lon: number;
}

/** Any point picked on the map (start, stop, finish). */
export type LatLon = Home;

/** What the map is waiting for the user to tap, if anything. Taps do nothing otherwise. */
export type PickTarget = { kind: 'home' } | { kind: 'start' } | { kind: 'finish' } | { kind: 'stop'; index: number };

/** Body of POST /api/route */
export interface RouteRequest {
  mode: Mode;
  /** [lon, lat] */
  start: [number, number];
  targetKm: number | null;
  preferences: Preferences;
  /** Custom: start, stops…, finish as [lon, lat] */
  waypoints?: [number, number][];
  round?: number;
  exclude?: [number, number][][];
}
