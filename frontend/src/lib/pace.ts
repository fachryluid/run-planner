export const DEFAULT_PACE = '7:30';

/** "7:30" → 450 seconds per km. Returns null when the text is not a valid mm:ss pace. */
export function parsePace(text: string): number | null {
  const match = /^\s*(\d{1,2}):([0-5]\d)\s*$/.exec(text);
  if (!match) return null;
  const seconds = Number(match[1]) * 60 + Number(match[2]);
  if (seconds < 120 || seconds > 30 * 60) return null;
  return seconds;
}

/** 450 → "7:30" */
export function formatPace(secondsPerKm: number): string {
  const total = Math.round(secondsPerKm);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

/** time = distance_km × pace */
export function estimateSeconds(distanceKm: number, paceSecPerKm: number): number {
  return distanceKm * paceSecPerKm;
}

/** 1350 → "22:30", 3930 → "1:05:30" */
export function formatDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.round(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const ss = String(sec).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

export function estimateLabel(distanceKm: number, paceSecPerKm: number): string {
  return formatDuration(estimateSeconds(distanceKm, paceSecPerKm));
}
