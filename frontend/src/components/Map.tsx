import { useEffect, useMemo, useRef } from 'react';
import L from 'leaflet';
import {
  AttributionControl,
  CircleMarker,
  MapContainer,
  Marker,
  Pane,
  Polyline,
  TileLayer,
  Tooltip,
  useMap,
  useMapEvents,
} from 'react-leaflet';
import type { Home, LatLon, PickTarget, RouteView } from '../types';
import { numberedArrowIcon, routeArrows } from '../lib/arrows';
import { ROUTE_COLORS, isClosed } from '../lib/routes';
import { iconSvg } from './Icon';

interface Props {
  home: Home | null;
  /** Start point when it is not home (null = start at home). */
  start: LatLon | null;
  /** Custom route: stops in order, and the finish when it is not the start. */
  stops: LatLon[];
  finish: LatLon | null;
  /** The user's last known position, shown as a blue dot. */
  myLocation: LatLon | null;
  /** What a tap (or a drag of that marker) sets right now; taps do nothing when null. */
  picking: PickTarget | null;
  onPick: (point: LatLon) => void;
  routes: RouteView[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  /** [lat, lon] of the point hovered on the elevation chart */
  hoverPoint: [number, number] | null;
  /** Changes whenever the map should fit the routes */
  fitKey: number;
  /** Changes whenever the map should center on `centerOn` */
  centerKey: number;
  centerOn: LatLon | null;
}

const DEFAULT_CENTER: [number, number] = [20, 0];

const homeIcon = L.divIcon({
  className: 'rp-divicon',
  iconSize: [40, 48],
  iconAnchor: [20, 46],
  html: `<svg width="40" height="48" viewBox="0 0 40 48" xmlns="http://www.w3.org/2000/svg">
<path d="M20 47C20 47 37 29 37 18A17 17 0 0 0 3 18C3 29 20 47 20 47Z" fill="#0f172a" stroke="#fff" stroke-width="3"/>
<path d="M11 21L20 13L29 21V29H23V24H17V29H11Z" fill="#facc15"/></svg>`,
});

function badgeIcon(text: string, bg: string) {
  return L.divIcon({
    className: 'rp-divicon',
    iconSize: [34, 34],
    iconAnchor: [17, 17],
    html: `<div style="width:34px;height:34px;border-radius:17px;background:${bg};border:3px solid #fff;color:#fff;font:700 12px system-ui,sans-serif;display:flex;align-items:center;justify-content:center;box-shadow:0 1px 4px rgba(0,0,0,.45)">${text}</div>`,
  });
}

const startFinishIcon = badgeIcon('S/F', '#16a34a');
const startOnlyIcon = badgeIcon('S', '#16a34a');
const finishOnlyIcon = badgeIcon('F', '#dc2626');
const turnIcon = badgeIcon(iconSvg('turnaround', 18, '#fff', 3), '#d97706');

/** Teardrop pin for a planned point (start, stop, finish); a different shape from the round route badges. */
function pinIcon(label: string, bg: string, active: boolean) {
  const ring = active ? '#facc15' : '#ffffff';
  return L.divIcon({
    className: 'rp-divicon',
    iconSize: [36, 46],
    iconAnchor: [18, 44],
    html: `<svg width="36" height="46" viewBox="0 0 36 46" xmlns="http://www.w3.org/2000/svg">
<path d="M18 45C18 45 34 28 34 17A16 16 0 0 0 2 17C2 28 18 45 18 45Z" fill="${bg}" stroke="${ring}" stroke-width="3"/>
<text x="18" y="17" dy="0.36em" text-anchor="middle" fill="#fff" font-family="system-ui,sans-serif" font-weight="800" font-size="${label.length > 1 ? 12 : 15}">${label}</text></svg>`,
  });
}

/** Map taps only set a point while the user is picking one, so a stray tap never moves anything. */
function PickOnMap({ picking, onPick }: { picking: PickTarget | null; onPick: (p: LatLon) => void }) {
  const map = useMap();
  useEffect(() => {
    const el = map.getContainer();
    el.style.cursor = picking ? 'crosshair' : '';
    return () => {
      el.style.cursor = '';
    };
  }, [map, picking]);
  useMapEvents({
    click(e) {
      if (picking) onPick({ lat: e.latlng.lat, lon: e.latlng.lng });
    },
  });
  return null;
}

const sameTarget = (a: PickTarget | null, b: PickTarget) =>
  a !== null && a.kind === b.kind && (a.kind !== 'stop' || (b.kind === 'stop' && a.index === b.index));

function FitRoutes({ routes, fitKey }: { routes: RouteView[]; fitKey: number }) {
  const map = useMap();
  const routesRef = useRef(routes);
  routesRef.current = routes;
  useEffect(() => {
    const list = routesRef.current;
    if (fitKey === 0 || list.length === 0) return;
    const bounds = L.latLngBounds([]);
    list.forEach((r) => r.coords.forEach((c) => bounds.extend([c[1], c[0]])));
    if (bounds.isValid()) {
      map.fitBounds(bounds, { padding: [40, 40], maxZoom: 17 });
    }
  }, [fitKey, map]);
  return null;
}

function CenterOn({ point, centerKey }: { point: LatLon | null; centerKey: number }) {
  const map = useMap();
  const pointRef = useRef(point);
  pointRef.current = point;
  useEffect(() => {
    const p = pointRef.current;
    if (centerKey === 0 || !p) return;
    map.setView([p.lat, p.lon], Math.max(map.getZoom(), 15));
  }, [centerKey, map]);
  return null;
}

/** Keeps Leaflet's size in sync when the layout (side panel / bottom sheet) changes. */
function AutoResize() {
  const map = useMap();
  useEffect(() => {
    const container = map.getContainer();
    const observer = new ResizeObserver(() => map.invalidateSize());
    observer.observe(container);
    return () => observer.disconnect();
  }, [map]);
  return null;
}

function PlannedPoint({
  point,
  target,
  label,
  color,
  title,
  picking,
  onPick,
}: {
  point: LatLon;
  target: PickTarget;
  label: string;
  color: string;
  title: string;
  picking: PickTarget | null;
  onPick: (p: LatLon) => void;
}) {
  const active = sameTarget(picking, target);
  const icon = useMemo(() => pinIcon(label, color, active), [label, color, active]);
  const handlers = useMemo(
    () => ({
      dragend(e: L.LeafletEvent) {
        const ll = (e.target as L.Marker).getLatLng();
        onPick({ lat: ll.lat, lon: ll.lng });
      },
    }),
    [onPick],
  );
  return (
    <Marker position={[point.lat, point.lon]} icon={icon} draggable={active} eventHandlers={handlers} zIndexOffset={900}>
      <Tooltip direction="top" offset={[0, -42]}>
        {active ? `${title} (drag or tap the map)` : title}
      </Tooltip>
    </Marker>
  );
}

export default function Map({
  home,
  start,
  stops,
  finish,
  myLocation,
  picking,
  onPick,
  routes,
  selectedId,
  onSelect,
  hoverPoint,
  fitKey,
  centerKey,
  centerOn,
}: Props) {
  const selected = routes.find((r) => r.id === selectedId) ?? null;
  const arrows = useMemo(() => {
    if (!selected) return [];
    return routeArrows(selected.coords, !!selected.turnaround).map((a, i) => ({
      ...a,
      icon: numberedArrowIcon(i + 1, a.bearing, 40),
    }));
  }, [selected]);
  const ordered = useMemo(() => {
    const withColor = routes.map((r, i) => ({ route: r, color: ROUTE_COLORS[i % ROUTE_COLORS.length] }));
    return [...withColor.filter((x) => x.route.id !== selectedId), ...withColor.filter((x) => x.route.id === selectedId)];
  }, [routes, selectedId]);

  const editingHome = picking?.kind === 'home';
  const homeHandlers = useMemo(
    () => ({
      dragend(e: L.LeafletEvent) {
        const ll = (e.target as L.Marker).getLatLng();
        onPick({ lat: ll.lat, lon: ll.lng });
      },
    }),
    [onPick],
  );
  const selectedClosed = selected ? isClosed(selected.coords) : true;

  return (
    <MapContainer
      center={home ? [home.lat, home.lon] : DEFAULT_CENTER}
      zoom={home ? 15 : 2}
      className="h-full w-full"
      attributionControl={false}
      worldCopyJump
    >
      <TileLayer
        url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors · Routes: <a href="https://openrouteservice.org" target="_blank" rel="noreferrer">openrouteservice</a>'
        crossOrigin={true}
        maxZoom={19}
      />
      <AttributionControl position="topright" prefix={false} />
      <PickOnMap picking={picking} onPick={onPick} />
      <FitRoutes routes={routes} fitKey={fitKey} />
      <CenterOn point={centerOn} centerKey={centerKey} />
      <AutoResize />

      {ordered.map(({ route, color }) => {
        const isSelected = route.id === selectedId;
        const positions = route.coords.map((c) => [c[1], c[0]] as [number, number]);
        return (
          <Polyline
            key={route.id}
            positions={positions}
            pathOptions={{
              color,
              weight: isSelected ? 7 : 5,
              opacity: isSelected ? 1 : 0.35,
              lineJoin: 'round',
              bubblingMouseEvents: false,
            }}
            eventHandlers={{
              click() {
                onSelect(route.id);
              },
            }}
          />
        );
      })}

      {arrows.map((a, i) => (
        <Marker key={`arrow-${i}`} position={[a.lat, a.lon]} icon={a.icon} interactive={false} />
      ))}

      {selected && selected.coords.length > 0 && (
        <Marker
          position={[selected.coords[0][1], selected.coords[0][0]]}
          icon={selectedClosed ? startFinishIcon : startOnlyIcon}
          interactive
        >
          <Tooltip direction="top" offset={[0, -16]}>
            {selectedClosed ? 'Start / Finish' : 'Start'}
          </Tooltip>
        </Marker>
      )}
      {selected && !selectedClosed && (
        <Marker
          position={[selected.coords[selected.coords.length - 1][1], selected.coords[selected.coords.length - 1][0]]}
          icon={finishOnlyIcon}
          interactive
        >
          <Tooltip direction="top" offset={[0, -16]}>
            Finish
          </Tooltip>
        </Marker>
      )}
      {selected?.turnaround && (
        <Marker position={[selected.turnaround[1], selected.turnaround[0]]} icon={turnIcon}>
          <Tooltip direction="top" offset={[0, -16]}>
            Turnaround
          </Tooltip>
        </Marker>
      )}

      {home && (
        <Marker
          position={[home.lat, home.lon]}
          icon={homeIcon}
          draggable={editingHome}
          eventHandlers={homeHandlers}
          zIndexOffset={1000}
        >
          <Tooltip direction="top" offset={[0, -44]}>
            {editingHome ? 'Home (drag or tap the map)' : 'Home'}
          </Tooltip>
        </Marker>
      )}
      {start && (
        <PlannedPoint point={start} target={{ kind: 'start' }} label="S" color="#16a34a" title="Start" picking={picking} onPick={onPick} />
      )}
      {stops.map((p, i) => (
        <PlannedPoint
          key={`stop-${i}`}
          point={p}
          target={{ kind: 'stop', index: i }}
          label={`P${i + 1}`}
          color="#7c3aed"
          title={`Stop ${i + 1}`}
          picking={picking}
          onPick={onPick}
        />
      ))}
      {finish && (
        <PlannedPoint point={finish} target={{ kind: 'finish' }} label="F" color="#dc2626" title="Finish" picking={picking} onPick={onPick} />
      )}

      {myLocation && (
        <CircleMarker
          center={[myLocation.lat, myLocation.lon]}
          radius={8}
          pathOptions={{ color: '#ffffff', weight: 3, fillColor: '#2563eb', fillOpacity: 1 }}
          interactive={false}
        />
      )}

      <Pane name="hover-point" style={{ zIndex: 700 }}>
        {hoverPoint && (
          <CircleMarker
            center={hoverPoint}
            radius={9}
            pane="hover-point"
            pathOptions={{ color: '#ffffff', weight: 3, fillColor: '#0f172a', fillOpacity: 1 }}
            interactive={false}
          />
        )}
      </Pane>
    </MapContainer>
  );
}
