import { useRef, useState } from 'react';
import { MODE_LABELS, type Favorite } from '../types';
import { estimateLabel } from '../lib/pace';
import { AscentDescent } from './Icon';

interface Props {
  favorites: Favorite[];
  paceSec: number;
  exportingId: string | null;
  onOpen: (f: Favorite) => void;
  onRename: (id: string, name: string) => void;
  onDelete: (id: string) => void;
  onDownload: (f: Favorite) => void;
  onExport: () => void;
  onImport: (file: File) => void;
}

const dateFormat = new Intl.DateTimeFormat('en-US', { year: 'numeric', month: 'short', day: 'numeric' });

function FavoriteItem({
  favorite,
  paceSec,
  exporting,
  onOpen,
  onRename,
  onDelete,
  onDownload,
}: {
  favorite: Favorite;
  paceSec: number;
  exporting: boolean;
  onOpen: () => void;
  onRename: (name: string) => void;
  onDelete: () => void;
  onDownload: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(favorite.name);

  const commit = () => {
    const name = draft.trim();
    if (name) onRename(name);
    else setDraft(favorite.name);
    setEditing(false);
  };

  return (
    <li className="rounded-xl border-2 border-slate-200 bg-white p-3">
      {editing ? (
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            commit();
          }}
        >
          <input
            autoFocus
            value={draft}
            maxLength={80}
            onChange={(e) => setDraft(e.target.value)}
            aria-label="Favorite name"
            className="min-w-0 flex-1 rounded-lg border-2 border-slate-400 px-2 py-1 font-bold"
          />
          <button type="submit" className="rounded-lg bg-slate-900 px-3 py-1 text-sm font-bold text-white">
            Save
          </button>
          <button
            type="button"
            onClick={() => {
              setDraft(favorite.name);
              setEditing(false);
            }}
            className="rounded-lg px-2 py-1 text-sm font-bold text-slate-700"
          >
            Cancel
          </button>
        </form>
      ) : (
        <p className="font-bold text-slate-900">{favorite.name}</p>
      )}
      <p className="mt-1 text-sm text-slate-700">
        {MODE_LABELS[favorite.mode]} · {favorite.distanceKm.toFixed(1)} km · <AscentDescent ascent={favorite.ascent} descent={favorite.descent} /> ·{' '}
        {estimateLabel(favorite.distanceKm, paceSec)}
      </p>
      <p className="text-xs text-slate-600">Saved {dateFormat.format(new Date(favorite.date))}</p>
      <div className="mt-2 grid grid-cols-4 gap-1 text-sm font-bold">
        <button type="button" onClick={onOpen} className="rounded-lg bg-slate-900 px-2 py-2 text-white">
          Open
        </button>
        <button
          type="button"
          onClick={() => {
            setDraft(favorite.name);
            setEditing(true);
          }}
          className="rounded-lg bg-slate-200 px-2 py-2 text-slate-900"
        >
          Rename
        </button>
        <button type="button" onClick={onDownload} disabled={exporting} className="rounded-lg bg-slate-200 px-2 py-2 text-slate-900 disabled:opacity-60">
          {exporting ? '…' : 'PNG'}
        </button>
        <button type="button" onClick={onDelete} className="rounded-lg bg-red-100 px-2 py-2 text-red-800">
          Delete
        </button>
      </div>
    </li>
  );
}

export default function FavoritesList(props: Props) {
  const fileRef = useRef<HTMLInputElement>(null);
  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        <button
          type="button"
          onClick={props.onExport}
          disabled={props.favorites.length === 0}
          className="flex-1 rounded-lg border-2 border-slate-900 px-3 py-2 text-sm font-bold text-slate-900 disabled:opacity-50"
        >
          Export JSON
        </button>
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          className="flex-1 rounded-lg border-2 border-slate-900 px-3 py-2 text-sm font-bold text-slate-900"
        >
          Import JSON
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) props.onImport(file);
            e.target.value = '';
          }}
        />
      </div>
      {props.favorites.length === 0 ? (
        <p className="rounded-xl bg-slate-100 p-4 text-sm text-slate-700">
          No favorites yet. Generate routes, select one and tap “Save to favorites”.
        </p>
      ) : (
        <ul className="space-y-2">
          {props.favorites.map((f) => (
            <FavoriteItem
              key={f.id}
              favorite={f}
              paceSec={props.paceSec}
              exporting={props.exportingId === f.id}
              onOpen={() => props.onOpen(f)}
              onRename={(name) => props.onRename(f.id, name)}
              onDelete={() => props.onDelete(f.id)}
              onDownload={() => props.onDownload(f)}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
