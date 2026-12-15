import { useEffect, useRef, useState, type ReactNode } from 'react';
import { LOOP_MODES, MODE_LABELS, type Home, type LatLon, type LoopMode, type PickTarget, type Preferences } from '../types';
import Icon, { type IconName } from './Icon';

export const QUICK_DISTANCES = [2, 3, 5, 7];
export const MIN_KM = 1;
export const MAX_KM = 30;
/** Custom routes: at most 8 stops between start and finish. */
export const MAX_STOPS = 8;

export function parseDistance(text: string): number | null {
  const value = Number(text.replace(',', '.'));
  if (!text.trim() || !Number.isFinite(value) || value < MIN_KM || value > MAX_KM) return null;
  return Math.round(value * 100) / 100;
}

const MODE_HINTS: Record<LoopMode, string> = {
  shortLoops: 'A 0.5–1 km loop near the start, repeated.',
  explore: 'One big loop with few repeated roads.',
  outAndBack: 'Run out half the distance, return the same way.',
};

/** How a start or finish point was chosen. The finish can also be left empty: back to the start. */
export type PointKind = 'home' | 'location' | 'map';
export type FinishKind = PointKind | 'none';

interface Props {
  home: Home | null;
  startKind: PointKind;
  /** The start, resolved (home or the chosen point); null until chosen. */
  start: LatLon | null;
  onChooseStart: (kind: PointKind) => void;
  onSaveStartAsHome: () => void;
  locating: boolean;

  stops: LatLon[];
  onAddStop: () => void;
  onRemoveStop: (index: number) => void;
  finishKind: FinishKind;
  /** The finish, resolved; null when empty or not picked yet. */
  finish: LatLon | null;
  onChooseFinish: (kind: FinishKind) => void;
  /** True when the finish or stops make this a route through the user's points rather than a loop. */
  custom: boolean;

  picking: PickTarget | null;
  onPick: (target: PickTarget) => void;

  distanceText: string;
  onDistanceChange: (text: string) => void;
  /** Custom only: stretch the route to the distance */
  useTarget: boolean;
  onUseTargetChange: (on: boolean) => void;

  mode: LoopMode;
  onModeChange: (mode: LoopMode) => void;
  preferences: Preferences;
  onPreferencesChange: (p: Preferences) => void;
  paceText: string;
  onPaceChange: (text: string) => void;
  paceValid: boolean;
  loading: boolean;
  onGenerate: () => void;
}

const fmt = (p: LatLon) => `${p.lat.toFixed(4)}, ${p.lon.toFixed(4)}`;

function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div className={`grid gap-1 rounded-xl bg-slate-200 p-1`} style={{ gridTemplateColumns: `repeat(${options.length}, 1fr)` }} role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={`rounded-lg px-2 py-2 text-sm font-bold ${value === o.value ? 'bg-slate-900 text-white shadow' : 'text-slate-900'}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

const isPicking = (picking: PickTarget | null, t: PickTarget) =>
  picking !== null && picking.kind === t.kind && (t.kind !== 'stop' || (picking.kind === 'stop' && picking.index === t.index));

const KIND_LABELS: Record<PointKind, string> = { home: 'Home', location: 'My location', map: 'Point on map' };
const KIND_ICONS: Record<PointKind, IconName> = { home: 'home', location: 'locate', map: 'pin' };

/** Round badge matching the pin colors on the map. */
function Badge({ label, color }: { label: string; color: string }) {
  return (
    <span className={`z-[1] flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 border-white text-[11px] font-extrabold text-white shadow ${color}`}>
      {label}
    </span>
  );
}

interface MenuItem {
  key: string;
  label: string;
  icon?: IconName;
  hint?: string;
  onSelect: () => void;
  disabled?: boolean;
}

/** A field that shows the chosen point and opens a short list of ways to set it. */
function PointField(props: {
  id: string;
  badge: ReactNode;
  label: string;
  value: string | null;
  placeholder: string;
  icon?: IconName;
  highlight?: boolean;
  items: MenuItem[];
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [open]);

  return (
    <div ref={ref} className="relative flex items-start gap-2">
      <div className="pt-2.5">{props.badge}</div>
      <div className="min-w-0 flex-1">
        <button
          type="button"
          id={props.id}
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          aria-haspopup="menu"
          className={`flex w-full items-center gap-2 rounded-xl border-2 px-3 py-2 text-left ${
            props.highlight ? 'border-yellow-500 bg-yellow-50' : 'border-slate-300 bg-white'
          }`}
        >
          <span className="min-w-0 flex-1">
            <span className="block text-xs font-bold uppercase tracking-wide text-slate-600">{props.label}</span>
            <span className={`flex items-center gap-1.5 truncate font-bold ${props.value ? 'text-slate-900' : 'text-slate-500'}`}>
              {props.value && props.icon && <Icon name={props.icon} />}
              {props.value ?? props.placeholder}
            </span>
          </span>
          <Icon name="chevron" className={`h-5 w-5 text-slate-600 transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
        {open && (
          <div role="menu" aria-labelledby={props.id} className="mt-1 overflow-hidden rounded-xl border-2 border-slate-200 bg-white shadow-lg">
            {props.items.map((item) => (
              <button
                key={item.key}
                type="button"
                role="menuitem"
                disabled={item.disabled}
                onClick={() => {
                  setOpen(false);
                  item.onSelect();
                }}
                className="flex w-full items-center gap-2.5 border-b border-slate-100 px-3 py-2.5 text-left text-sm font-bold text-slate-900 last:border-b-0 hover:bg-slate-50 disabled:opacity-50"
              >
                {item.icon ? <Icon name={item.icon} className="h-5 w-5" /> : <span className="h-5 w-5" />}
                <span className="flex-1">
                  {item.label}
                  {item.hint && <span className="block text-xs font-semibold text-slate-600">{item.hint}</span>}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export default function Controls(props: Props) {
  const custom = props.custom;
  const distance = parseDistance(props.distanceText);
  const distanceNeeded = !custom || props.useTarget;
  const distanceInvalid = distanceNeeded && props.distanceText.trim() !== '' && distance === null;
  const pickingStart = isPicking(props.picking, { kind: 'start' });
  const pickingFinish = isPicking(props.picking, { kind: 'finish' });
  const pickingHome = props.picking?.kind === 'home';

  let blocker: string | null = null;
  if (!props.start)
    blocker = props.startKind === 'home' && !props.home ? 'Set your home on the map first.' : 'Choose a start point.';
  else if (props.finishKind !== 'none' && !props.finish) blocker = 'Choose the finish, or leave it empty for a loop.';
  else if (distanceNeeded && distance === null) blocker = 'Enter a distance.';

  const pointItems = (choose: (k: PointKind) => void): MenuItem[] => [
    {
      key: 'home',
      label: 'Home',
      icon: 'home',
      hint: props.home ? undefined : 'Not set yet: tap to set it on the map',
      onSelect: () => choose('home'),
    },
    { key: 'location', label: props.locating ? 'Locating…' : 'My location', icon: 'locate', onSelect: () => choose('location'), disabled: props.locating },
    { key: 'map', label: 'Pick on map', icon: 'pin', onSelect: () => choose('map') },
  ];

  const startItems: MenuItem[] = [
    ...pointItems(props.onChooseStart),
    ...(props.startKind !== 'home' && props.start
      ? [{ key: 'save', label: 'Save this start as home', onSelect: props.onSaveStartAsHome }]
      : []),
  ];
  const finishItems: MenuItem[] = [
    { key: 'none', label: 'Back to start', icon: 'turnaround', hint: 'A loop of your distance', onSelect: () => props.onChooseFinish('none') },
    ...pointItems(props.onChooseFinish),
  ];

  const pointValue = (kind: PointKind, point: LatLon | null, picking: boolean) => {
    if (kind === 'home') return props.home ? 'Home' : null;
    if (picking) return null;
    return point ? KIND_LABELS[kind] : null;
  };

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        props.onGenerate();
      }}
    >
      <section className="space-y-2" aria-label="Route points">
        <div className="relative space-y-2">
        {/* Dotted line joining the badges, like the route it describes. */}
        <span className="absolute bottom-7 left-[13px] top-6 border-l-2 border-dotted border-slate-400" aria-hidden="true" />
        <PointField
          id="start-field"
          badge={<Badge label="S" color="bg-green-600" />}
          label="Start"
          value={pointValue(props.startKind, props.start, pickingStart)}
          placeholder={pickingStart || (props.startKind === 'home' && pickingHome) ? 'Tap the map…' : 'Choose a start'}
          icon={KIND_ICONS[props.startKind]}
          highlight={pickingStart}
          items={startItems}
        />

        {props.stops.map((s, i) => {
          const moving = isPicking(props.picking, { kind: 'stop', index: i });
          return (
            <div key={i} className="flex items-center gap-2">
              <Badge label={`P${i + 1}`} color="bg-violet-600" />
              <div
                className={`flex min-w-0 flex-1 items-center gap-1 rounded-xl border-2 py-1 pl-3 pr-1 ${
                  moving ? 'border-yellow-500 bg-yellow-50' : 'border-slate-300'
                }`}
              >
                <span className="min-w-0 flex-1 truncate text-sm font-bold text-slate-900">
                  {moving ? 'Tap the map…' : `Stop ${i + 1}`}
                  <span className="ml-1.5 font-semibold text-slate-600">{fmt(s)}</span>
                </span>
                <button
                  type="button"
                  onClick={() => props.onPick({ kind: 'stop', index: i })}
                  className="rounded-lg px-2 py-1 text-sm font-bold text-slate-700 underline hover:bg-slate-100"
                >
                  Move
                </button>
                <button type="button" onClick={() => props.onRemoveStop(i)} className="rounded-lg p-1.5 text-slate-700 hover:bg-slate-100" aria-label={`Remove stop ${i + 1}`}>
                  <Icon name="x" />
                </button>
              </div>
            </div>
          );
        })}

        {props.stops.length < MAX_STOPS && (
          <div className="flex items-center gap-2">
            <span className="flex w-7 justify-center">
              <span className="z-[1] h-2.5 w-2.5 rounded-full bg-slate-400" />
            </span>
            <button
              type="button"
              onClick={props.onAddStop}
              className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-sm font-bold ${
                isPicking(props.picking, { kind: 'stop', index: props.stops.length }) ? 'bg-yellow-100 text-slate-900' : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              <Icon name="plus" />
              {isPicking(props.picking, { kind: 'stop', index: props.stops.length }) ? 'Tap the map to place the stop' : 'Add a stop on the way'}
            </button>
          </div>
        )}

        <PointField
          id="finish-field"
          badge={<Badge label="F" color={props.finishKind === 'none' ? 'bg-slate-400' : 'bg-red-600'} />}
          label="Finish (optional)"
          value={props.finishKind === 'none' ? 'Back to start' : pointValue(props.finishKind, props.finish, pickingFinish)}
          placeholder={pickingFinish ? 'Tap the map…' : 'Choose a finish'}
          icon={props.finishKind === 'none' ? 'turnaround' : KIND_ICONS[props.finishKind]}
          highlight={pickingFinish}
          items={finishItems}
        />
        </div>
        <p className="pl-9 text-sm text-slate-700">
          {custom
            ? props.stops.length > 0
              ? `Through ${props.stops.length} stop${props.stops.length === 1 ? '' : 's'} in order${props.finishKind === 'none' ? ', back to the start' : ' to the finish'}.`
              : 'Straight from start to finish.'
            : 'A loop from the start: pick a distance and a mode below.'}
        </p>
      </section>

      <section>
        {custom ? (
          <label className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <input
              type="checkbox"
              className="h-5 w-5 accent-slate-900"
              checked={props.useTarget}
              onChange={(e) => props.onUseTargetChange(e.target.checked)}
            />
            Stretch to a target distance (km)
          </label>
        ) : (
          <label htmlFor="distance" className="block text-sm font-bold text-slate-900">
            Target distance (km)
          </label>
        )}
        {distanceNeeded && (
          <>
            <div className="mt-1 flex gap-2">
              <input
                id="distance"
                type="number"
                inputMode="decimal"
                min={MIN_KM}
                max={MAX_KM}
                step="0.1"
                value={props.distanceText}
                onChange={(e) => props.onDistanceChange(e.target.value)}
                className={`w-24 rounded-lg border-2 px-3 py-2 text-lg font-bold ${distanceInvalid ? 'border-red-600' : 'border-slate-400'}`}
                aria-invalid={distanceInvalid}
                aria-label="Target distance (km)"
              />
              <div className="flex flex-1 gap-1">
                {QUICK_DISTANCES.map((km) => (
                  <button
                    key={km}
                    type="button"
                    onClick={() => props.onDistanceChange(String(km))}
                    className={`flex-1 rounded-lg px-2 py-2 text-sm font-bold ${
                      distance === km ? 'bg-slate-900 text-white' : 'bg-slate-200 text-slate-900'
                    }`}
                  >
                    {km} km
                  </button>
                ))}
              </div>
            </div>
            {distanceInvalid && (
              <p className="mt-1 text-sm font-semibold text-red-700">
                Enter a distance between {MIN_KM} and {MAX_KM} km.
              </p>
            )}
            {custom && <p className="mt-1 text-sm text-slate-700">A detour is added if the route through your points is shorter.</p>}
          </>
        )}
      </section>

      {!custom && (
        <section>
          <p className="text-sm font-bold text-slate-900">Mode</p>
          <div className="mt-1">
            <Segmented
              label="Mode"
              value={props.mode}
              onChange={props.onModeChange}
              options={LOOP_MODES.map((m) => ({ value: m, label: MODE_LABELS[m] }))}
            />
          </div>
          <p className="mt-1 text-sm text-slate-700">{MODE_HINTS[props.mode]}</p>
        </section>
      )}

      <section className="flex flex-wrap gap-x-5 gap-y-2">
        <label className="flex items-center gap-2 text-sm font-semibold text-slate-900">
          <input
            type="checkbox"
            className="h-5 w-5 accent-slate-900"
            checked={props.preferences.avoidBusyRoads}
            onChange={(e) => props.onPreferencesChange({ ...props.preferences, avoidBusyRoads: e.target.checked })}
          />
          Avoid busy roads
        </label>
        <label className="flex items-center gap-2 text-sm font-semibold text-slate-900">
          <input
            type="checkbox"
            className="h-5 w-5 accent-slate-900"
            checked={props.preferences.preferFlat}
            onChange={(e) => props.onPreferencesChange({ ...props.preferences, preferFlat: e.target.checked })}
          />
          Prefer flat
        </label>
      </section>

      <section>
        <label htmlFor="pace" className="block text-sm font-bold text-slate-900">
          Pace (mm:ss per km)
        </label>
        <input
          id="pace"
          type="text"
          inputMode="numeric"
          placeholder="7:30"
          value={props.paceText}
          onChange={(e) => props.onPaceChange(e.target.value)}
          className={`mt-1 w-24 rounded-lg border-2 px-3 py-2 text-lg font-bold ${props.paceValid ? 'border-slate-400' : 'border-red-600'}`}
          aria-invalid={!props.paceValid}
        />
        {!props.paceValid && <p className="mt-1 text-sm font-semibold text-red-700">Use mm:ss, for example 7:30.</p>}
      </section>

      {blocker && !props.loading && <p className="text-sm font-semibold text-slate-700">{blocker}</p>}
      <button
        type="submit"
        disabled={props.loading || blocker !== null}
        className="w-full rounded-xl bg-yellow-400 px-4 py-3 text-lg font-extrabold text-slate-900 shadow disabled:opacity-60"
      >
        {props.loading ? 'Finding routes…' : 'Generate Routes'}
      </button>
    </form>
  );
}
