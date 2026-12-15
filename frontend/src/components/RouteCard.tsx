import { MODE_LABELS, type RouteView } from '../types';
import { estimateLabel } from '../lib/pace';
import ElevationChart from './ElevationChart';
import Icon, { AscentDescent } from './Icon';

interface Props {
  route: RouteView;
  color: string;
  selected: boolean;
  paceSec: number;
  saved: boolean;
  exporting: boolean;
  onSelect: () => void;
  onSave: () => void;
  onDownload: () => void;
  onHoverProfile: (index: number | null) => void;
}

export default function RouteCard({
  route,
  color,
  selected,
  paceSec,
  saved,
  exporting,
  onSelect,
  onSave,
  onDownload,
  onHoverProfile,
}: Props) {
  return (
    <article
      className={`rounded-xl border-2 bg-white transition ${
        selected ? 'border-slate-900 shadow-lg' : 'border-slate-200 hover:border-slate-400'
      }`}
    >
      <button
        type="button"
        onClick={onSelect}
        aria-pressed={selected}
        className="flex w-full items-start gap-3 p-3 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-yellow-400"
      >
        <span className="mt-1 h-4 w-4 shrink-0 rounded-full border-2 border-white shadow" style={{ background: color }} />
        <span className="min-w-0 flex-1">
          <span className="block text-base font-bold text-slate-900">{route.name}</span>
          <span className="mt-1 grid grid-cols-3 gap-2 text-sm">
            <span>
              <span className="block text-xs font-semibold text-slate-600">Distance</span>
              <span className="text-lg font-extrabold text-slate-900">{route.distanceKm.toFixed(1)} km</span>
            </span>
            <span>
              <span className="block text-xs font-semibold text-slate-600">Up / Down</span>
              <span className="font-bold text-slate-900">
                <AscentDescent ascent={route.ascent} descent={route.descent} />
              </span>
            </span>
            <span>
              <span className="block text-xs font-semibold text-slate-600">Est. time</span>
              <span className="text-lg font-extrabold text-slate-900">{estimateLabel(route.distanceKm, paceSec)}</span>
            </span>
          </span>
          <span className="mt-1 block text-sm text-slate-700">
            <span className="font-semibold">{MODE_LABELS[route.mode]}</span> · {route.modeInfo}
          </span>
        </span>
      </button>
      {selected && (
        <div className="border-t border-slate-200 px-3 pb-3 pt-2">
          <ElevationChart
            profile={route.profile}
            onHover={onHoverProfile}
            title={route.mode === 'shortLoops' && route.laps && route.laps > 1 ? 'Elevation (one loop)' : 'Elevation'}
          />
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              onClick={onSave}
              disabled={saved}
              className="flex-1 rounded-lg border-2 border-slate-900 px-3 py-2 text-sm font-bold text-slate-900 disabled:border-green-700 disabled:text-green-800"
            >
              {saved ? (
                <span className="inline-flex items-center justify-center gap-1">
                  <Icon name="check" strokeWidth={3} />
                  Saved
                </span>
              ) : (
                'Save to favorites'
              )}
            </button>
            <button
              type="button"
              onClick={onDownload}
              disabled={exporting}
              className="flex-1 rounded-lg bg-slate-900 px-3 py-2 text-sm font-bold text-white disabled:opacity-60"
            >
              {exporting ? 'Preparing PNG…' : 'Download PNG'}
            </button>
          </div>
        </div>
      )}
    </article>
  );
}
