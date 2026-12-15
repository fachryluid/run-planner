import L from 'leaflet';
import { arrowsAlong, type Arrow } from './profile';

/** Same arrow count and spacing on the map and in the PNG, so the numbers match. */
const MAX_ARROWS = 8;
const MIN_SPACING_M = 200;

/** Numbered direction arrows for a route. Out & back returns on the same road, so only the way out is numbered. */
export function routeArrows(coords: number[][], outAndBack: boolean): Arrow[] {
  const way = outAndBack ? coords.slice(0, Math.ceil(coords.length / 2)) : coords;
  return arrowsAlong(way, MAX_ARROWS, MIN_SPACING_M);
}

/**
 * Numbered direction marker: a dark disc with a pointer facing the running direction
 * (rotated by `bearing`) and the step number upright in the middle. One SVG, so html-to-image keeps the number.
 */
export function numberedArrowIcon(n: number, bearing: number, size = 60) {
  const c = 30;
  return L.divIcon({
    className: 'rp-divicon',
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    html: `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 60 60" style="display:block;overflow:visible">
<g transform="rotate(${bearing.toFixed(1)} ${c} ${c})">
<path d="M${c} 1L${c + 12} 17H${c - 12}Z" fill="#0f172a" stroke="#fff" stroke-width="3" stroke-linejoin="round"/>
<circle cx="${c}" cy="${c}" r="18" fill="#0f172a" stroke="#fff" stroke-width="3"/>
<path d="M${c - 9} 18L${c} 5L${c + 9} 18Z" fill="#0f172a"/>
</g>
<text x="${c}" y="${c}" dy="0.36em" text-anchor="middle" fill="#ffffff" font-family="system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif" font-weight="800" font-size="${n >= 10 ? 17 : 21}">${n}</text>
</svg>`,
  });
}
