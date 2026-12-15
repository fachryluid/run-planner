import { useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react';

/** Bottom-sheet resting positions on phones. */
export type SheetSnap = 'peek' | 'half' | 'full';

export const SNAPS: SheetSnap[] = ['peek', 'half', 'full'];

/** Sheet height per snap: Tailwind class (resting) and pixels (drag math). Keep the two in step. */
export const SHEET_HEIGHT_CLASS: Record<SheetSnap, string> = {
  peek: 'h-[8.5rem]',
  half: 'h-[58dvh]',
  full: 'h-[88dvh]',
};
export const MAP_BOTTOM_CLASS: Record<SheetSnap, string> = {
  peek: 'bottom-[calc(8.5rem_-_1rem)]',
  half: 'bottom-[calc(58dvh_-_1rem)]',
  full: 'bottom-[calc(88dvh_-_1rem)]',
};

export function snapHeightPx(snap: SheetSnap, viewportH: number): number {
  if (snap === 'peek') return 8.5 * 16;
  return (snap === 'half' ? 0.58 : 0.88) * viewportH;
}

/**
 * Where a released drag should settle: the snap nearest to where the sheet would coast to,
 * so a quick flick moves on to the next snap even after a short drag.
 */
export function pickSnap(heightPx: number, velocityPxPerMs: number, viewportH: number): SheetSnap {
  const projected = heightPx + velocityPxPerMs * 200;
  let best: SheetSnap = 'peek';
  for (const s of SNAPS) {
    if (Math.abs(snapHeightPx(s, viewportH) - projected) < Math.abs(snapHeightPx(best, viewportH) - projected)) best = s;
  }
  return best;
}

const DRAG_THRESHOLD_PX = 6;

/**
 * Drag handling for the sheet's grab area. While dragging, `dragHeight` holds the live height in
 * pixels; on release the sheet snaps and `dragHeight` goes back to null. A tap (no real movement)
 * is left alone so buttons inside the grab area keep working.
 */
export function useSheetDrag(snap: SheetSnap, setSnap: (s: SheetSnap) => void) {
  const [dragHeight, setDragHeight] = useState<number | null>(null);
  const drag = useRef<{ id: number; startY: number; startH: number; dragging: boolean; samples: [number, number][] } | null>(null);
  const justDragged = useRef(false);

  const isPhone = () => !window.matchMedia('(min-width: 768px)').matches;

  const onPointerDown = (e: ReactPointerEvent<HTMLElement>) => {
    if (!isPhone() || (e.pointerType === 'mouse' && e.button !== 0)) return;
    drag.current = {
      id: e.pointerId,
      startY: e.clientY,
      startH: snapHeightPx(snap, window.innerHeight),
      dragging: false,
      samples: [[e.timeStamp, e.clientY]],
    };
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const dy = d.startY - e.clientY;
    if (!d.dragging) {
      if (Math.abs(dy) < DRAG_THRESHOLD_PX) return;
      d.dragging = true;
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    const vh = window.innerHeight;
    const h = Math.min(Math.max(d.startH + dy, snapHeightPx('peek', vh) - 24), snapHeightPx('full', vh) + 24);
    d.samples.push([e.timeStamp, e.clientY]);
    if (d.samples.length > 5) d.samples.shift();
    setDragHeight(h);
  };

  const finish = (e: ReactPointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    if (!d.dragging) return;
    justDragged.current = true;
    window.setTimeout(() => (justDragged.current = false), 0);
    const [t0, y0] = d.samples[0];
    const dt = e.timeStamp - t0;
    const velocity = dt > 0 ? (y0 - e.clientY) / dt : 0; // px/ms, positive = upward
    const h = d.startH + (d.startY - e.clientY);
    setSnap(pickSnap(h, velocity, window.innerHeight));
    setDragHeight(null);
  };

  /** Swallow the click a drag ends with, so it does not hit a button under the finger. */
  const onClickCapture = (e: ReactMouseEvent) => {
    if (justDragged.current) {
      e.stopPropagation();
      e.preventDefault();
    }
  };

  return {
    dragHeight,
    handlers: { onPointerDown, onPointerMove, onPointerUp: finish, onPointerCancel: finish, onClickCapture },
  };
}
