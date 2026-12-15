import L from 'leaflet';
import { toPng } from 'html-to-image';
import { MODE_LABELS, type RouteView } from '../types';
import { estimateLabel, formatPace } from './pace';
import { numberedArrowIcon, routeArrows } from './arrows';
import { downloadBlob, pngFileName } from './storage';
import { isClosed } from './routes';
import { iconSvg } from '../components/Icon';

export const PNG_WIDTH = 1080;
export const PNG_HEIGHT = 1350;
const MAP_HEIGHT = 820;
export const ATTRIBUTION = '© OpenStreetMap contributors · Routes: openrouteservice';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, style: Partial<CSSStyleDeclaration>, text?: string) {
  const node = document.createElement(tag);
  Object.assign(node.style, style);
  if (text !== undefined) node.textContent = text;
  return node;
}

function escapeXml(s: string): string {
  return s.replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

/** Small elevation chart as inline SVG. */
function elevationSvg(view: RouteView, width: number, height: number): string {
  const pts = view.profile;
  if (pts.length < 2) return '';
  const maxD = pts[pts.length - 1][0] || 1;
  const eles = pts.map((p) => p[1]);
  let min = Math.min(...eles);
  let max = Math.max(...eles);
  if (max - min < 10) {
    const mid = (max + min) / 2;
    min = mid - 5;
    max = mid + 5;
  }
  const pad = 6;
  const x = (d: number) => pad + (d / maxD) * (width - pad * 2);
  const y = (e: number) => pad + (1 - (e - min) / (max - min)) * (height - pad * 2 - 18);
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${x(p[0]).toFixed(1)},${y(p[1]).toFixed(1)}`).join(' ');
  const area = `${line} L${x(maxD).toFixed(1)},${height - 18} L${x(0).toFixed(1)},${height - 18} Z`;
  const label = (t: string, xx: number, anchor: string) =>
    `<text x="${xx}" y="${height - 2}" font-size="16" fill="#475569" text-anchor="${anchor}" font-family="system-ui, sans-serif">${escapeXml(t)}</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
<path d="${area}" fill="#fde68a"/>
<path d="${line}" fill="none" stroke="#b45309" stroke-width="3" stroke-linejoin="round"/>
${label('0 km', pad, 'start')}${label(`${maxD.toFixed(1)} km`, width - pad, 'end')}
${label(`${Math.round(min)}–${Math.round(max)} m`, width / 2, 'middle')}
</svg>`;
}

function markerIcon(text: string, bg: string) {
  return L.divIcon({
    className: 'rp-divicon',
    iconSize: [44, 44],
    iconAnchor: [22, 22],
    html: `<div style="width:44px;height:44px;border-radius:22px;background:${bg};border:4px solid #fff;color:#fff;font:700 17px system-ui,sans-serif;display:flex;align-items:center;justify-content:center;box-shadow:0 2px 6px rgba(0,0,0,.4)">${text}</div>`,
  });
}

function waitForTiles(layer: L.TileLayer, timeoutMs: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = window.setTimeout(resolve, timeoutMs);
    layer.once('load', () => {
      window.clearTimeout(timer);
      resolve();
    });
  });
}

/**
 * Renders a 1080×1350 share image (map + route, markers, stats, mini elevation chart, attribution)
 * off-screen with html-to-image and downloads it.
 */
export async function exportRoutePng(view: RouteView, paceSecPerKm: number): Promise<void> {
  const root = el('div', {
    position: 'fixed',
    left: '-20000px',
    top: '0',
    width: `${PNG_WIDTH}px`,
    height: `${PNG_HEIGHT}px`,
    background: '#ffffff',
    color: '#0f172a',
    fontFamily: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
    display: 'flex',
    flexDirection: 'column',
    overflow: 'hidden',
  });

  const header = el('div', { padding: '36px 48px 24px', background: '#0f172a', color: '#ffffff' });
  header.append(
    el('div', { fontSize: '24px', fontWeight: '600', color: '#facc15', letterSpacing: '1px' }, 'RUN-PLANNER'),
    el('div', { fontSize: '50px', fontWeight: '800', marginTop: '6px', lineHeight: '1.1' }, view.name),
    el('div', { fontSize: '26px', marginTop: '8px', color: '#cbd5e1' }, `${MODE_LABELS[view.mode]} · ${view.modeInfo}`),
  );

  const mapBox = el('div', { width: `${PNG_WIDTH}px`, height: `${MAP_HEIGHT}px`, position: 'relative' });

  const stats = el('div', {
    display: 'flex',
    justifyContent: 'space-between',
    padding: '24px 48px 8px',
    gap: '16px',
  });
  const stat = (label: string, value: string) => {
    const box = el('div', {});
    box.append(
      el('div', { fontSize: '22px', color: '#475569', fontWeight: '600' }, label),
      el('div', { fontSize: '40px', fontWeight: '800', marginTop: '2px' }, value),
    );
    return box;
  };
  const upDownStat = (ascent: number, descent: number) => {
    const box = stat('Up / Down', '');
    const value = box.lastElementChild as HTMLElement;
    Object.assign(value.style, { display: 'flex', alignItems: 'center', gap: '4px' });
    value.innerHTML = `${iconSvg('up', 32, '#0f172a', 3)}<span>${ascent} m</span><span style="width:12px"></span>${iconSvg('down', 32, '#0f172a', 3)}<span>${descent} m</span>`;
    return box;
  };
  stats.append(
    stat('Distance', `${view.distanceKm.toFixed(1)} km`),
    upDownStat(view.ascent, view.descent),
    stat(`Est. time @ ${formatPace(paceSecPerKm)}/km`, estimateLabel(view.distanceKm, paceSecPerKm)),
  );

  const chart = el('div', { padding: '4px 48px 0' });
  chart.innerHTML = elevationSvg(view, PNG_WIDTH - 96, 120);

  const footer = el('div', {
    marginTop: 'auto',
    padding: '10px 48px 18px',
    fontSize: '18px',
    color: '#475569',
    display: 'flex',
    justifyContent: 'space-between',
    gap: '16px',
  });
  const closed = isClosed(view.coords);
  const howTo = view.turnaround
    ? 'Start at S/F, follow arrows 1, 2, 3… to the orange turnaround, then return the same way'
    : closed
      ? `Start at S/F, follow arrows 1, 2, 3… back to S/F${view.laps && view.laps > 1 ? ` (× ${view.laps} laps)` : ''}`
      : 'Start at S, follow arrows 1, 2, 3… to F';
  footer.append(el('div', { fontWeight: '600', color: '#0f172a' }, howTo), el('div', {}, ATTRIBUTION));

  root.append(header, mapBox, stats, chart, footer);
  document.body.appendChild(root);

  const map = L.map(mapBox, {
    zoomControl: false,
    attributionControl: false,
    fadeAnimation: false,
    zoomAnimation: false,
    markerZoomAnimation: false,
    inertia: false,
    zoomSnap: 0.25,
  });
  try {
    const tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      crossOrigin: true,
      maxZoom: 19,
    });
    const latlngs = view.coords.map((c) => L.latLng(c[1], c[0]));
    L.polyline(latlngs, { color: '#ffffff', weight: 14, opacity: 0.9 }).addTo(map);
    L.polyline(latlngs, { color: '#e11d48', weight: 8, opacity: 1 }).addTo(map);
    routeArrows(view.coords, !!view.turnaround).forEach((a, i) => {
      L.marker(L.latLng(a.lat, a.lon), { icon: numberedArrowIcon(i + 1, a.bearing), interactive: false }).addTo(map);
    });
    const start = latlngs[0];
    L.marker(start, { icon: markerIcon(closed ? 'S/F' : 'S', '#16a34a') }).addTo(map);
    if (!closed) L.marker(latlngs[latlngs.length - 1], { icon: markerIcon('F', '#dc2626') }).addTo(map);
    if (view.turnaround) {
      L.marker(L.latLng(view.turnaround[1], view.turnaround[0]), { icon: markerIcon(iconSvg('turnaround', 24, '#fff', 3), '#d97706') }).addTo(map);
    }
    map.fitBounds(L.latLngBounds(latlngs), { padding: [70, 70] });
    const loaded = waitForTiles(tiles, 15000);
    tiles.addTo(map);
    await loaded;
    // Let the browser paint the last tiles before cloning.
    await new Promise((r) => setTimeout(r, 300));

    const dataUrl = await toPng(root, {
      width: PNG_WIDTH,
      height: PNG_HEIGHT,
      pixelRatio: 1,
      backgroundColor: '#ffffff',
      style: { left: '0', top: '0', position: 'static' },
    });
    const blob = await (await fetch(dataUrl)).blob();
    downloadBlob(blob, pngFileName(view.distanceKm));
  } finally {
    map.remove();
    root.remove();
  }
}
