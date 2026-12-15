import type { ReactNode } from 'react';
import { LOOP_MODES, MODE_LABELS, type Home, type LatLon, type LoopMode, type PickTarget, type PlanType, type Preferences } from '../types';
import Icon from './Icon';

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

export type StartSource = 'home' | 'point';
export type FinishMode = 'start' | 'point';

interface Props {
  planType: PlanType;
  onPlanTypeChange: (t: PlanType) => void;

  home: Home | null;
  startSource: StartSource;
  startPoint: LatLon | null;
  onStartHome: () => void;
  onStartMyLocation: () => void;
  onSaveStartAsHome: () => void;
  locating: boolean;

  stops: LatLon[];
  onRemoveStop: (index: number) => void;
  finishMode: FinishMode;
  onFinishModeChange: (m: FinishMode) => void;
  finishPoint: LatLon | null;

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

function SmallButton(props: { onClick: () => void; children: ReactNode; active?: boolean; disabled?: boolean; label?: string }) {
  return (
    <button
      type="button"
      onClick={props.onClick}
      disabled={props.disabled}
      aria-label={props.label}
      aria-pressed={props.active}
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg border-2 px-2.5 py-1.5 text-sm font-bold disabled:opacity-60 ${
        props.active ? 'border-yellow-500 bg-yellow-100 text-slate-900' : 'border-slate-900 text-slate-900'
      }`}
    >
      {props.children}
    </button>
  );
}

const isPicking = (picking: PickTarget | null, t: PickTarget) =>
  picking !== null && picking.kind === t.kind && (t.kind !== 'stop' || (picking.kind === 'stop' && picking.index === t.index));

export default function Controls(props: Props) {
  const custom = props.planType === 'custom';
  const distance = parseDistance(props.distanceText);
  const distanceNeeded = !custom || props.useTarget;
  const distanceInvalid = distanceNeeded && props.distanceText.trim() !== '' && distance === null;
  const start = props.startSource === 'home' ? props.home : props.startPoint;

  let blocker: string | null = null;
  if (!start) blocker = props.startSource === 'home' ? 'Set your home or pick a start point first.' : 'Pick a start point on the map.';
  else if (custom && props.finishMode === 'start' && props.stops.length === 0)
    blocker = 'Add at least one stop, or use “Loop by distance” for a loop from the start.';
  else if (custom && props.finishMode === 'point' && !props.finishPoint) blocker = 'Pick the finish on the map.';
  else if (distanceNeeded && distance === null) blocker = 'Enter a distance.';

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        props.onGenerate();
      }}
    >
      <section>
        <p className="text-sm font-bold text-slate-900">Route type</p>
        <div className="mt-1">
          <Segmented
            label="Route type"
            value={props.planType}
            onChange={props.onPlanTypeChange}
            options={[
              { value: 'loop', label: 'Loop by distance' },
              { value: 'custom', label: 'Through my points' },
            ]}
          />
        </div>
        <p className="mt-1 text-sm text-slate-700">
          {custom
            ? 'Pick a start, stops and a finish (or back to start). A distance is optional.'
            : 'Routes of your distance from the start point, back to it.'}
        </p>
      </section>

      <section className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm font-bold text-slate-900">Start</p>
          <button
            type="button"
            onClick={() => props.onPick({ kind: 'home' })}
            className="text-sm font-bold text-slate-700 underline"
          >
            {props.home ? 'Change home' : 'Set home'}
          </button>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <SmallButton onClick={props.onStartHome} active={props.startSource === 'home'} disabled={!props.home}>
            <Icon name="home" />
            Home
          </SmallButton>
          <SmallButton onClick={props.onStartMyLocation} disabled={props.locating}>
            <Icon name="locate" />
            {props.locating ? 'Locating…' : 'My location'}
          </SmallButton>
          <SmallButton onClick={() => props.onPick({ kind: 'start' })} active={isPicking(props.picking, { kind: 'start' })}>
            <Icon name="pin" />
            Pick on map
          </SmallButton>
        </div>
        <p className="text-sm text-slate-700">
          {props.startSource === 'home'
            ? props.home
              ? 'Starting at home.'
              : 'No home yet: tap “Set home”, or pick a start point.'
            : props.startPoint
              ? `Starting at ${fmt(props.startPoint)} (S on the map).`
              : 'Tap the map to set the start.'}
          {props.startSource === 'point' && props.startPoint && (
            <>
              {' '}
              <button type="button" onClick={props.onSaveStartAsHome} className="font-bold underline">
                Save as home
              </button>
            </>
          )}
        </p>
      </section>

      {custom && (
        <section className="space-y-2">
          <p className="text-sm font-bold text-slate-900">Stops (in order)</p>
          {props.stops.length > 0 && (
            <ol className="space-y-1">
              {props.stops.map((s, i) => (
                <li key={i} className="flex items-center gap-2 rounded-lg bg-slate-100 px-2 py-1.5 text-sm">
                  <span className="flex h-6 w-8 items-center justify-center rounded bg-violet-600 text-xs font-extrabold text-white">P{i + 1}</span>
                  <span className="flex-1 text-slate-800">{fmt(s)}</span>
                  <SmallButton onClick={() => props.onPick({ kind: 'stop', index: i })} active={isPicking(props.picking, { kind: 'stop', index: i })}>
                    Move
                  </SmallButton>
                  <button type="button" onClick={() => props.onRemoveStop(i)} className="rounded p-1 text-slate-700 hover:bg-slate-200" aria-label={`Remove stop ${i + 1}`}>
                    <Icon name="x" />
                  </button>
                </li>
              ))}
            </ol>
          )}
          <SmallButton
            onClick={() => props.onPick({ kind: 'stop', index: props.stops.length })}
            active={isPicking(props.picking, { kind: 'stop', index: props.stops.length })}
            disabled={props.stops.length >= MAX_STOPS}
          >
            <Icon name="plus" />
            Add stop
          </SmallButton>

          <p className="pt-1 text-sm font-bold text-slate-900">Finish</p>
          <Segmented
            label="Finish"
            value={props.finishMode}
            onChange={props.onFinishModeChange}
            options={[
              { value: 'start', label: 'Back to start' },
              { value: 'point', label: 'Somewhere else' },
            ]}
          />
          {props.finishMode === 'point' && (
            <div className="flex items-center gap-2 text-sm text-slate-700">
              <span className="flex-1">{props.finishPoint ? `Finish at ${fmt(props.finishPoint)} (F on the map).` : 'No finish yet.'}</span>
              <SmallButton onClick={() => props.onPick({ kind: 'finish' })} active={isPicking(props.picking, { kind: 'finish' })}>
                {props.finishPoint ? 'Move' : 'Pick on map'}
              </SmallButton>
            </div>
          )}
        </section>
      )}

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
