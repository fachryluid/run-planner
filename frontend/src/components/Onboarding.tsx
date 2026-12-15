import { useState } from 'react';

const STEPS = [
  { title: 'Choose a start', text: 'Tap “Start” and pick Home, My location or a point on the map. Set your home once and it is ready next time.' },
  { title: 'Finish is optional', text: 'Leave it empty for a loop of your distance. Set a finish or add stops on the way to run through your own points.' },
  { title: 'Generate routes', text: 'Tap “Generate Routes”, then tap a card to see it on the map with its elevation.' },
];

export default function Onboarding({ onDone }: { onDone: () => void }) {
  const [step, setStep] = useState(0);
  const last = step === STEPS.length - 1;
  return (
    <div className="fixed inset-0 z-[2000] flex items-end justify-center bg-slate-900/70 p-4 sm:items-center" role="dialog" aria-modal="true" aria-labelledby="onboarding-title">
      <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-2xl">
        <p className="text-xs font-bold uppercase tracking-wide text-slate-600">
          Step {step + 1} of {STEPS.length}
        </p>
        <h2 id="onboarding-title" className="mt-1 text-2xl font-extrabold text-slate-900">
          {STEPS[step].title}
        </h2>
        <p className="mt-2 text-base text-slate-800">{STEPS[step].text}</p>
        <div className="mt-4 flex gap-1" aria-hidden="true">
          {STEPS.map((_, i) => (
            <span key={i} className={`h-1.5 flex-1 rounded-full ${i <= step ? 'bg-yellow-400' : 'bg-slate-200'}`} />
          ))}
        </div>
        <div className="mt-5 flex justify-between gap-2">
          <button type="button" onClick={onDone} className="rounded-lg px-3 py-2 font-bold text-slate-700">
            Skip
          </button>
          <button
            type="button"
            onClick={() => (last ? onDone() : setStep(step + 1))}
            className="rounded-lg bg-slate-900 px-5 py-2 font-bold text-white"
          >
            {last ? 'Get started' : 'Next'}
          </button>
        </div>
      </div>
    </div>
  );
}
