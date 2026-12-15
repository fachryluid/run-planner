import type { ReactNode } from 'react';
import type { Home } from '../types';
import Icon from './Icon';

interface Props {
  home: Home | null;
  locating: boolean;
  onMoveHome: () => void;
  onHomeAtMyLocation: () => void;
  onRemoveHome: () => void;
  onShowIntro: () => void;
  onClose: () => void;
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h3 className="text-xs font-bold uppercase tracking-wide text-slate-600">{title}</h3>
      {children}
    </section>
  );
}

const rowButton = 'flex w-full items-center gap-2.5 rounded-xl border-2 border-slate-200 px-3 py-2.5 text-left text-sm font-bold text-slate-900 hover:bg-slate-50 disabled:opacity-60';

/** Settings opened from the map: things set once (home), help and about. */
export default function Settings(props: Props) {
  return (
    <div
      className="fixed inset-0 z-[2000] flex items-end justify-center bg-slate-900/60 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) props.onClose();
      }}
    >
      <div className="max-h-[90dvh] w-full max-w-sm overflow-y-auto rounded-t-2xl bg-white p-5 shadow-2xl sm:rounded-2xl">
        <div className="flex items-center justify-between">
          <h2 id="settings-title" className="text-xl font-extrabold text-slate-900">
            Settings
          </h2>
          <button type="button" onClick={props.onClose} className="rounded-lg p-1.5 text-slate-700 hover:bg-slate-100" aria-label="Close settings">
            <Icon name="x" className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 space-y-5">
          <Section title="Home">
            <p className="text-sm text-slate-700">
              {props.home
                ? `Saved in this browser at ${props.home.lat.toFixed(4)}, ${props.home.lon.toFixed(4)}.`
                : 'No home yet. Set it once to start and finish there with one tap.'}
            </p>
            <button type="button" onClick={props.onMoveHome} className={rowButton}>
              <Icon name="pin" className="h-5 w-5" />
              {props.home ? 'Move home on the map' : 'Set home on the map'}
            </button>
            <button type="button" onClick={props.onHomeAtMyLocation} disabled={props.locating} className={rowButton}>
              <Icon name="locate" className="h-5 w-5" />
              {props.locating ? 'Locating…' : 'Use my location as home'}
            </button>
            {props.home && (
              <button type="button" onClick={props.onRemoveHome} className={`${rowButton} text-red-700`}>
                <Icon name="x" className="h-5 w-5" />
                Remove home
              </button>
            )}
          </Section>

          <Section title="Help">
            <button type="button" onClick={props.onShowIntro} className={rowButton}>
              <Icon name="turnaround" className="h-5 w-5" />
              Show the intro again
            </button>
          </Section>

          <Section title="About">
            <p className="text-sm text-slate-800">
              <span className="font-extrabold">run-planner</span> suggests running routes for your distance, from home or any point
              you pick. Free, no login: your home, pace and favorites stay in this browser.
            </p>
            <p className="text-sm text-slate-700">
              Map data ©{' '}
              <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer" className="font-bold underline">
                OpenStreetMap
              </a>{' '}
              contributors. Routes by{' '}
              <a href="https://openrouteservice.org" target="_blank" rel="noreferrer" className="font-bold underline">
                openrouteservice
              </a>
              .
            </p>
            <a
              href="https://github.com/fachryluid/run-planner"
              target="_blank"
              rel="noreferrer"
              className={rowButton}
            >
              <Icon name="github" className="h-5 w-5" />
              <span className="flex-1">
                Contribute on GitHub
                <span className="block text-xs font-semibold text-slate-600">Report a bug, suggest an idea or send a pull request</span>
              </span>
            </a>
          </Section>
        </div>
      </div>
    </div>
  );
}
