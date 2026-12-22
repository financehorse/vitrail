export type Spin = 'none' | 'mini' | 'full';

const LINE = [0, 100, 300, 500, 800];
const SPIN_FULL = [400, 800, 1200, 1600];
const SPIN_MINI = [100, 200, 400];
const PERFECT = [0, 800, 1200, 1800, 2000];
const PERFECT_B2B_QUAD = 3200;

export interface ClearScore { points: number; difficult: boolean; backToBack: boolean }

/**
 * Points for one locked piece. `combo` is 0 for the first clear of a chain;
 * `b2bActive` says whether the previous clear was a quad or a T-spin.
 */
export function scoreLock(
  lines: number, spin: Spin, level: number, combo: number, b2bActive: boolean, perfect: boolean,
): ClearScore {
  let base = LINE[lines];
  if (spin === 'full') base = SPIN_FULL[lines];
  else if (spin === 'mini') base = SPIN_MINI[lines];
  const difficult = lines > 0 && (lines === 4 || spin !== 'none');
  const backToBack = difficult && b2bActive;
  let points = (backToBack ? base * 1.5 : base) * level;
  if (lines > 0 && combo > 0) points += 50 * combo * level;
  if (perfect) points += (backToBack && lines === 4 ? PERFECT_B2B_QUAD : PERFECT[lines]) * level;
  return { points, difficult, backToBack };
}

/** Milliseconds for the piece to fall one row at a level. */
export function msPerRow(level: number): number {
  const l = Math.min(level, 20) - 1;
  return 1000 * Math.pow(0.8 - l * 0.007, l);
}
