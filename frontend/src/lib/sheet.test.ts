import { describe, expect, it } from 'vitest';
import { pickSnap, snapHeightPx } from './sheet';

const VH = 800;

describe('pickSnap', () => {
  it('settles on the nearest snap when released slowly', () => {
    expect(pickSnap(snapHeightPx('half', VH) + 40, 0, VH)).toBe('half');
    expect(pickSnap(snapHeightPx('peek', VH) + 60, 0, VH)).toBe('peek');
    expect(pickSnap(snapHeightPx('full', VH) - 50, 0, VH)).toBe('full');
  });

  it('moves on to the next snap after a quick flick', () => {
    const half = snapHeightPx('half', VH);
    expect(pickSnap(half + 20, 1.5, VH)).toBe('full');
    expect(pickSnap(half - 20, -1.5, VH)).toBe('peek');
  });
});
