import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Map from './components/Map';
import Controls, { MAX_STOPS, parseDistance, type FinishKind, type PointKind } from './components/Controls';
import RouteCard from './components/RouteCard';
import FavoritesList from './components/FavoritesList';
import Onboarding from './components/Onboarding';
import Settings from './components/Settings';
import { fetchHealth, fetchRoutes } from './lib/api';
import { exportRoutePng } from './lib/exportImage';
import { parsePace } from './lib/pace';
import { ROUTE_COLORS, excludeLine, favoriteFromView, renameForIndex, viewFromFavorite, viewFromResult } from './lib/routes';
import {
  clearHome,
  downloadBlob,
  favoritesFromJson,
  favoritesToJson,
  isOnboarded,
  loadFavorites,
  loadHome,
  loadPace,
  mergeFavorites,
  saveFavorites,
  saveHome,
  savePace,
  setOnboarded,
  todayStamp,
} from './lib/storage';
import type { Favorite, Home, LatLon, LoopMode, PickTarget, Preferences, RouteRequest, RouteView } from './types';
import Icon from './components/Icon';
import { MAP_BOTTOM_CLASS, SHEET_HEIGHT_CLASS, useSheetDrag, type SheetSnap } from './lib/sheet';

type Tab = 'plan' | 'favorites';

/** Highest "Generate more" round the server accepts. */
const MAX_ROUND = 20;
/** How many shown routes are sent to the server so "Generate more" skips them. */
const MAX_EXCLUDE = 40;

const PICK_PROMPTS: Record<PickTarget['kind'], string> = {
  home: 'Tap the map to set your home',
  start: 'Tap the map to set the start',
  finish: 'Tap the map to set the finish',
  stop: 'Tap the map to place stop',
};

const toLonLat = (p: LatLon): [number, number] => [p.lon, p.lat];
const samePoint = (a: LatLon, b: LatLon) => Math.abs(a.lat - b.lat) < 1e-6 && Math.abs(a.lon - b.lon) < 1e-6;

export default function App() {
  const [home, setHome] = useState<Home | null>(() => loadHome());
  const [centerKey, setCenterKey] = useState(0);
  const [centerOn, setCenterOn] = useState<LatLon | null>(null);
  const [locating, setLocating] = useState(false);
  const [startKind, setStartKind] = useState<PointKind>(() => (loadHome() ? 'home' : 'map'));
  const [startPoint, setStartPoint] = useState<LatLon | null>(null);
  const [stops, setStops] = useState<LatLon[]>([]);
  const [finishKind, setFinishKind] = useState<FinishKind>('none');
  const [myLocation, setMyLocation] = useState<LatLon | null>(null);
  const [finishPoint, setFinishPoint] = useState<LatLon | null>(null);
  const [useTarget, setUseTarget] = useState(false);
  const [picking, setPicking] = useState<PickTarget | null>(null);
  const [lastRequest, setLastRequest] = useState<RouteRequest | null>(null);
  const [round, setRound] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const [distanceText, setDistanceText] = useState('3');
  const [mode, setMode] = useState<LoopMode>('explore');
  const [preferences, setPreferences] = useState<Preferences>({ avoidBusyRoads: false, preferFlat: false });
  const [paceText, setPaceText] = useState(() => loadPace());
  const [paceSec, setPaceSec] = useState(() => parsePace(loadPace()) ?? 450);
  const [routes, setRoutes] = useState<RouteView[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const [fitKey, setFitKey] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [keyMissing, setKeyMissing] = useState(false);
  const [favorites, setFavorites] = useState<Favorite[]>(() => loadFavorites());
  const [exportingId, setExportingId] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('plan');
  const [sheet, setSheet] = useState<SheetSnap>('half');
  const sheetOpen = sheet !== 'peek';
  // Opening keeps a full sheet full; closing drops to the peek strip.
  const setSheetOpen = (open: boolean) => setSheet((s) => (open ? (s === 'peek' ? 'half' : s) : 'peek'));
  const sheetDrag = useSheetDrag(sheet, setSheet);
  const [showOnboarding, setShowOnboarding] = useState(() => !isOnboarded());
  const [showSettings, setShowSettings] = useState(false);

  useEffect(() => {
    fetchHealth()
      .then((h) => setKeyMissing(!h.orsKeySet))
      .catch(() => setError('Could not reach the server. Please reload the page.'));
  }, []);

  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(null), 3500);
    return () => window.clearTimeout(t);
  }, [notice]);

  const selected = routes.find((r) => r.id === selectedId) ?? null;
  const hoverPoint = useMemo<[number, number] | null>(() => {
    if (!selected || hoverIndex === null) return null;
    const p = selected.profile[hoverIndex];
    return p ? [p[3], p[2]] : null;
  }, [selected, hoverIndex]);

  const resultsRef = useRef<HTMLElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const start = startKind === 'home' ? home : startPoint;
  const finish = finishKind === 'none' ? null : finishKind === 'home' ? home : finishPoint;
  // No finish and no stops: a loop of the chosen distance. A finish equal to the start is a loop too.
  const custom = stops.length > 0 || (finishKind !== 'none' && !(finish && start && samePoint(finish, start)));

  const centerMap = (p: LatLon) => {
    setCenterOn(p);
    setCenterKey((k) => k + 1);
  };

  /** Home only changes through "Home" (when unset), "Move home…" or "Save this start as home", never by a stray tap on the map. */
  const changeHome = useCallback((next: Home) => {
    setHome(next);
    try {
      saveHome(next);
    } catch {
      /* the home still works for this visit */
    }
    setError(null);
  }, []);

  /** Sets whatever the user is picking. Stays in pick mode for the marker so it can be fine-tuned by dragging. */
  const pickPoint = useCallback(
    (p: LatLon) => {
      if (!picking) return;
      switch (picking.kind) {
        case 'home':
          changeHome(p);
          setPicking(null);
          setNotice('Home saved.');
          break;
        case 'start':
          setStartPoint(p);
          setStartKind('map');
          setPicking(null);
          break;
        case 'finish':
          setFinishPoint(p);
          setFinishKind('map');
          setPicking(null);
          break;
        case 'stop': {
          const index = picking.index;
          setStops((list) => {
            const next = [...list];
            next[Math.min(index, next.length)] = p;
            return next.slice(0, MAX_STOPS);
          });
          setPicking(null);
          break;
        }
      }
      setSheetOpen(true);
    },
    [picking, changeHome],
  );

  const startPicking = (target: PickTarget) => {
    setError(null);
    setPicking((cur) => (cur && cur.kind === target.kind && (cur.kind !== 'stop' || (target.kind === 'stop' && cur.index === target.index)) ? null : target));
    // Show the map on phones while picking.
    setSheetOpen(false);
  };

  const locate = (onFound: (p: LatLon) => void) => {
    if (!('geolocation' in navigator)) {
      setError('Location is not available in this browser. Pick a point on the map instead.');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        const p = { lat: pos.coords.latitude, lon: pos.coords.longitude };
        setMyLocation(p);
        onFound(p);
        centerMap(p);
      },
      (err) => {
        setLocating(false);
        setError(
          err.code === err.PERMISSION_DENIED
            ? 'Location permission was denied. Pick a point on the map instead.'
            : 'Could not get your location. Pick a point on the map instead.',
        );
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 },
    );
  };

  /** Start: home (set it first if there is none), the user's location, or a point tapped on the map. */
  const chooseStart = (kind: PointKind) => {
    setPicking(null);
    if (kind === 'location') {
      locate((p) => {
        setStartPoint(p);
        setStartKind('location');
      });
      return;
    }
    setStartKind(kind);
    if (kind === 'map') startPicking({ kind: 'start' });
    else if (home) centerMap(home);
    else startPicking({ kind: 'home' });
  };

  /** Finish: empty (back to the start), home, the user's location, or a point on the map. */
  const chooseFinish = (kind: FinishKind) => {
    setPicking(null);
    if (kind === 'location') {
      locate((p) => {
        setFinishPoint(p);
        setFinishKind('location');
      });
      return;
    }
    setFinishKind(kind);
    if (kind === 'map') startPicking({ kind: 'finish' });
    else if (kind === 'home' && !home) startPicking({ kind: 'home' });
  };

  /** The map's locate button: only centers the map, it does not change the plan. */
  const showMyLocation = () => locate(() => undefined);

  const homeAtMyLocation = () =>
    locate((p) => {
      changeHome(p);
      setPicking(null);
      setNotice('Home saved.');
      setSheetOpen(true);
    });

  const changePace = (text: string) => {
    setPaceText(text);
    const sec = parsePace(text);
    if (sec !== null) {
      setPaceSec(sec);
      try {
        savePace(text.trim());
      } catch {
        /* pace still applies for this visit */
      }
    }
  };

  const buildRequest = (): RouteRequest | null => {
    if (!start) {
      setError('Choose a start point first.');
      return null;
    }
    const targetKm = !custom || useTarget ? parseDistance(distanceText) : null;
    if ((!custom || useTarget) && targetKm === null) return null;
    if (!custom) return { mode, start: toLonLat(start), targetKm, preferences };
    const end = finishKind === 'none' ? start : finish;
    if (!end) {
      setError('Choose the finish, or leave it empty for a loop.');
      return null;
    }
    return {
      mode: 'custom',
      start: toLonLat(start),
      targetKm,
      preferences,
      waypoints: [start, ...stops, end].map(toLonLat),
    };
  };

  const generate = async () => {
    setError(null);
    setPicking(null);
    const request = buildRequest();
    if (!request) return;
    setLoading(true);
    setRoutes([]);
    setSelectedId(null);
    try {
      const results = await fetchRoutes(request);
      setLastRequest(request);
      setRound(0);
      const views = results.map(viewFromResult);
      setRoutes(views);
      setSelectedId(views[0]?.id ?? null);
      setFitKey((k) => k + 1);
      // Scroll only the panel: scrollIntoView would also scroll the clipped page wrapper on mobile.
      window.setTimeout(() => {
        const panel = panelRef.current;
        const results = resultsRef.current;
        if (!panel || !results) return;
        const top = results.getBoundingClientRect().top - panel.getBoundingClientRect().top + panel.scrollTop - 8;
        panel.scrollTo({ top, behavior: 'smooth' });
      }, 50);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  /** Same search with the next round of seeds/bearings/detours; routes already shown are skipped. */
  const generateMore = async () => {
    if (!lastRequest || round >= MAX_ROUND) return;
    setError(null);
    setLoadingMore(true);
    const nextRound = round + 1;
    try {
      const results = await fetchRoutes({
        ...lastRequest,
        round: nextRound,
        exclude: routes.slice(-MAX_EXCLUDE).map((r) => excludeLine(r.coords)),
      });
      const views = results.map(viewFromResult);
      setRoutes((current) => [
        ...current,
        ...views.map((v, i) => ({ ...v, name: renameForIndex(v.name, current.length + i) })),
      ]);
      if (views[0]) setSelectedId(views[0].id);
      setNotice(`Added ${views.length} more route${views.length === 1 ? '' : 's'}.`);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Something went wrong. Please try again.';
      if (message.startsWith('No more different routes')) setNotice(message);
      else setError(message);
    } finally {
      setRound(nextRound);
      setLoadingMore(false);
    }
  };

  const persistFavorites = (next: Favorite[]) => {
    try {
      saveFavorites(next);
      setFavorites(next);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save favorites.');
      return false;
    }
  };

  const saveFavorite = (view: RouteView) => {
    if (persistFavorites([favoriteFromView(view), ...favorites])) setNotice('Saved to favorites.');
  };

  const download = async (view: RouteView, id: string) => {
    setExportingId(id);
    setError(null);
    try {
      await exportRoutePng(view, paceSec);
    } catch (err) {
      console.error(err);
      setError('Could not create the PNG. Check your connection and try again.');
    } finally {
      setExportingId(null);
    }
  };

  const openFavorite = (f: Favorite) => {
    const view = viewFromFavorite(f);
    setRoutes([view]);
    setSelectedId(view.id);
    setError(null);
    setTab('plan');
    setFitKey((k) => k + 1);
  };

  const renameFavorite = (id: string, name: string) => {
    if (persistFavorites(favorites.map((f) => (f.id === id ? { ...f, name } : f)))) {
      setRoutes((rs) => rs.map((r) => (r.favoriteId === id ? { ...r, name } : r)));
    }
  };

  const deleteFavorite = (id: string) => {
    const f = favorites.find((x) => x.id === id);
    if (!f || !window.confirm(`Delete “${f.name}” from favorites?`)) return;
    persistFavorites(favorites.filter((x) => x.id !== id));
  };

  const exportFavorites = () => {
    downloadBlob(
      new Blob([favoritesToJson(favorites)], { type: 'application/json' }),
      `run-planner-favorites-${todayStamp()}.json`,
    );
  };

  const importFavorites = async (file: File) => {
    setError(null);
    try {
      const incoming = favoritesFromJson(await file.text());
      const { merged, added } = mergeFavorites(favorites, incoming);
      if (persistFavorites(merged)) {
        setNotice(added === 0 ? 'These favorites are already saved.' : `Imported ${added} favorite${added === 1 ? '' : 's'}.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not import this file.');
    }
  };

  const savedRouteIds = useMemo(() => new Set(favorites.map((f) => f.routeId)), [favorites]);
  const viewingFavorite = routes.length === 1 && routes[0].favoriteId !== undefined;

  return (
    <div className="relative h-full overflow-clip md:flex">
      <main
        className={`absolute inset-x-0 top-0 transition-[bottom] duration-200 md:relative md:inset-auto md:order-2 md:h-full md:flex-1 ${
          sheetDrag.dragHeight === null ? MAP_BOTTOM_CLASS[sheet] : 'transition-none'
        }`}
        // While the sheet is dragged, the map follows its edge so no gap opens below the map.
        style={sheetDrag.dragHeight === null ? undefined : { bottom: sheetDrag.dragHeight - 16 }}
      >
        {picking && (
          <div className="absolute inset-x-2 top-2 z-[1100] flex flex-wrap items-center gap-2 rounded-xl bg-slate-900/95 p-2 pl-3 text-sm font-bold text-white shadow-lg md:left-14 md:right-auto">
            <span className="flex-1">
              {PICK_PROMPTS[picking.kind]}
              {picking.kind === 'stop' ? ` ${picking.index + 1}` : ''}.
            </span>
            {picking.kind !== 'stop' && (
              <button
                type="button"
                onClick={
                  picking.kind === 'home' ? homeAtMyLocation : picking.kind === 'start' ? () => chooseStart('location') : () => chooseFinish('location')
                }
                disabled={locating}
                className="rounded-lg bg-white px-2.5 py-1 text-slate-900 disabled:opacity-60"
              >
                {locating ? 'Locating…' : 'Use my location'}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setPicking(null);
                setSheetOpen(true);
              }}
              className="rounded-lg bg-yellow-400 px-2.5 py-1 text-slate-900"
            >
              Cancel
            </button>
          </div>
        )}
        <Map
          home={home}
          start={startKind === 'home' ? null : startPoint}
          stops={stops}
          finish={finishKind === 'location' || finishKind === 'map' ? finishPoint : null}
          myLocation={myLocation}
          picking={picking}
          onPick={pickPoint}
          routes={routes}
          selectedId={selectedId}
          onSelect={(id) => {
            setSelectedId(id);
            setSheetOpen(true);
          }}
          hoverPoint={hoverPoint}
          fitKey={fitKey}
          centerKey={centerKey}
          centerOn={centerOn}
        />
        {/* Map buttons, stacked as one group just above the sheet. */}
        <div className="absolute bottom-10 right-3 z-[800] flex flex-col divide-y divide-slate-200 overflow-hidden rounded-2xl bg-white shadow-lg ring-1 ring-slate-300 md:bottom-6">
          <button
            type="button"
            onClick={() => setShowSettings(true)}
            aria-label="Settings"
            title="Settings"
            className="flex h-11 w-11 items-center justify-center text-slate-900 hover:bg-slate-50"
          >
            <Icon name="settings" className="h-6 w-6" />
          </button>
          <button
            type="button"
            onClick={showMyLocation}
            disabled={locating}
            aria-label="Center the map on my location"
            title="My location"
            className="flex h-11 w-11 items-center justify-center text-slate-900 hover:bg-slate-50 disabled:opacity-60"
          >
            <Icon name="locate" className={`h-6 w-6 ${locating ? 'animate-pulse' : ''} ${myLocation ? 'text-blue-600' : ''}`} />
          </button>
        </div>
      </main>

      <aside
        className={`absolute inset-x-0 bottom-0 z-[1000] flex flex-col rounded-t-2xl bg-white shadow-[0_-8px_24px_rgba(0,0,0,0.25)] transition-[height] duration-200 md:static md:order-1 md:h-full md:w-[420px] md:shrink-0 md:rounded-none md:shadow-xl ${
          sheetDrag.dragHeight === null ? SHEET_HEIGHT_CLASS[sheet] : 'transition-none'
        }`}
        style={sheetDrag.dragHeight === null ? undefined : { height: sheetDrag.dragHeight }}
      >
        <div className="touch-none select-none md:touch-auto md:select-auto" {...sheetDrag.handlers}>
          <button
            type="button"
            onClick={() => setSheet((s) => (s === 'peek' ? 'half' : 'peek'))}
            className="flex w-full flex-col items-center pt-2 md:hidden"
            aria-expanded={sheetOpen}
            aria-label={sheetOpen ? 'Show more map' : 'Show panel'}
          >
            <span className="h-1.5 w-12 rounded-full bg-slate-400" />
          </button>

          <header className="flex items-center justify-between gap-2 px-4 pb-2 pt-2 md:pt-4">
            <h1 className="text-xl font-extrabold tracking-tight text-slate-900">
              run<span className="text-yellow-500">-</span>planner
            </h1>
            <nav className="flex rounded-lg bg-slate-200 p-1 text-sm font-bold" aria-label="Panel">
              {(['plan', 'favorites'] as Tab[]).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => {
                    setTab(t);
                    setSheetOpen(true);
                  }}
                  aria-current={tab === t}
                  className={`rounded-md px-3 py-1 ${tab === t ? 'bg-slate-900 text-white' : 'text-slate-900'}`}
                >
                  {t === 'plan' ? 'Plan' : `Favorites (${favorites.length})`}
                </button>
              ))}
            </nav>
          </header>
        </div>

        <div ref={panelRef} className="flex-1 space-y-3 overflow-y-auto overscroll-contain px-4 pb-6">
          {keyMissing && (
            <div className="rounded-xl border-2 border-red-700 bg-red-50 p-3 text-sm font-bold text-red-800" role="alert">
              OpenRouteService API key is not set.
            </div>
          )}
          {error && (
            <div className="flex items-start gap-2 rounded-xl border-2 border-red-700 bg-red-50 p-3 text-sm font-semibold text-red-800" role="alert">
              <span className="flex-1">{error}</span>
              <button type="button" onClick={() => setError(null)} className="rounded p-0.5 hover:bg-red-100" aria-label="Dismiss">
                <Icon name="x" className="h-5 w-5" />
              </button>
            </div>
          )}
          {notice && (
            <div className="rounded-xl border-2 border-green-700 bg-green-50 p-3 text-sm font-semibold text-green-800" role="status">
              {notice}
            </div>
          )}

          {tab === 'plan' ? (
            <>
              <Controls
                home={home}
                startKind={startKind}
                start={start}
                onChooseStart={chooseStart}
                onSaveStartAsHome={() => {
                  if (startPoint && window.confirm('Use this start point as your home?')) {
                    changeHome(startPoint);
                    setStartKind('home');
                    setNotice('Home saved.');
                  }
                }}
                locating={locating}
                stops={stops}
                onAddStop={() => startPicking({ kind: 'stop', index: stops.length })}
                onRemoveStop={(i) => setStops((list) => list.filter((_, j) => j !== i))}
                finishKind={finishKind}
                finish={finish}
                onChooseFinish={chooseFinish}
                custom={custom}
                picking={picking}
                onPick={startPicking}
                useTarget={useTarget}
                onUseTargetChange={setUseTarget}
                distanceText={distanceText}
                onDistanceChange={setDistanceText}
                mode={mode}
                onModeChange={setMode}
                preferences={preferences}
                onPreferencesChange={setPreferences}
                paceText={paceText}
                onPaceChange={changePace}
                paceValid={parsePace(paceText) !== null}
                loading={loading}
                onGenerate={generate}
              />

              {loading && (
                <p className="flex items-center gap-2 rounded-xl bg-slate-100 p-3 text-sm font-bold text-slate-900" role="status">
                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-slate-900 border-t-transparent" />
                  Finding routes…
                </p>
              )}

              {routes.length > 0 && (
                <section ref={resultsRef} className="scroll-mt-2 space-y-2">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-bold uppercase tracking-wide text-slate-700">
                      {viewingFavorite ? 'Saved route' : `${routes.length} route${routes.length === 1 ? '' : 's'}`}
                    </h2>
                    {viewingFavorite && (
                      <button
                        type="button"
                        onClick={() => {
                          setRoutes([]);
                          setSelectedId(null);
                        }}
                        className="text-sm font-bold text-slate-700 underline"
                      >
                        Close
                      </button>
                    )}
                  </div>
                  {routes.map((r, i) => (
                    <RouteCard
                      key={r.id}
                      route={r}
                      color={ROUTE_COLORS[i % ROUTE_COLORS.length]}
                      selected={r.id === selectedId}
                      paceSec={paceSec}
                      saved={r.favoriteId !== undefined || savedRouteIds.has(r.id)}
                      exporting={exportingId === r.id}
                      onSelect={() => {
                        setSelectedId(r.id);
                        setHoverIndex(null);
                      }}
                      onSave={() => saveFavorite(r)}
                      onDownload={() => download(r, r.id)}
                      onHoverProfile={setHoverIndex}
                    />
                  ))}
                  {!viewingFavorite && lastRequest && (
                    <button
                      type="button"
                      onClick={generateMore}
                      disabled={loadingMore || loading || round >= MAX_ROUND}
                      className="flex w-full items-center justify-center gap-2 rounded-xl border-2 border-slate-900 px-4 py-2.5 font-extrabold text-slate-900 disabled:opacity-60"
                    >
                      {loadingMore ? (
                        <span className="h-4 w-4 animate-spin rounded-full border-2 border-slate-900 border-t-transparent" />
                      ) : (
                        round < MAX_ROUND && <Icon name="plus" className="h-5 w-5" strokeWidth={2.75} />
                      )}
                      {loadingMore ? 'Finding more routes…' : round >= MAX_ROUND ? 'No more variations' : 'Generate more routes'}
                    </button>
                  )}
                </section>
              )}
            </>
          ) : (
            <FavoritesList
              favorites={favorites}
              paceSec={paceSec}
              exportingId={exportingId}
              onOpen={openFavorite}
              onRename={renameFavorite}
              onDelete={deleteFavorite}
              onDownload={(f) => download(viewFromFavorite(f), f.id)}
              onExport={exportFavorites}
              onImport={importFavorites}
            />
          )}
        </div>
      </aside>

      {showSettings && (
        <Settings
          home={home}
          locating={locating}
          onMoveHome={() => {
            setShowSettings(false);
            startPicking({ kind: 'home' });
          }}
          onHomeAtMyLocation={() => {
            setShowSettings(false);
            homeAtMyLocation();
          }}
          onRemoveHome={() => {
            if (!window.confirm('Remove your saved home from this browser?')) return;
            setHome(null);
            clearHome();
            if (startKind === 'home') setStartKind('map');
            if (finishKind === 'home') setFinishKind('none');
            setNotice('Home removed.');
          }}
          onShowIntro={() => {
            setShowSettings(false);
            setShowOnboarding(true);
          }}
          onClose={() => setShowSettings(false)}
        />
      )}
      {showOnboarding && (
        <Onboarding
          onDone={() => {
            setOnboarded();
            setShowOnboarding(false);
          }}
        />
      )}
    </div>
  );
}
