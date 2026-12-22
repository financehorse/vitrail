import type { GameEvent } from '../core/game';

export type RGB = [number, number, number];

/** Linear-light glass colours, indexed by piece id. */
export const GLASS: readonly RGB[] = [
  [0, 0, 0],
  [0.16, 0.74, 0.88], // I  aqua
  [1.0, 0.60, 0.06],  // O  amber
  [0.46, 0.13, 0.86], // T  violet
  [0.05, 0.60, 0.20], // S  emerald
  [0.90, 0.045, 0.09],// Z  ruby
  [0.05, 0.19, 0.95], // J  cobalt
  [1.0, 0.25, 0.03],  // L  orange
];

export interface Sky {
  name: string;
  top: RGB; low: RGB; sun: RGB;
  /** Tint of light entering the room. */
  light: RGB;
  /** 0..1 height of the sun or moon in the arch. */
  sunY: number;
  strength: number;
}

export const SKIES: readonly Sky[] = [
  { name: 'Dawn', top: [0.16, 0.20, 0.42], low: [0.85, 0.36, 0.30], sun: [1.0, 0.62, 0.42], light: [1.0, 0.74, 0.66], sunY: 0.25, strength: 0.85 },
  { name: 'Noon', top: [0.12, 0.36, 0.78], low: [0.52, 0.74, 0.92], sun: [1.0, 0.97, 0.86], light: [0.96, 0.98, 1.0], sunY: 0.85, strength: 1.05 },
  { name: 'Golden hour', top: [0.50, 0.28, 0.16], low: [1.0, 0.52, 0.12], sun: [1.0, 0.76, 0.30], light: [1.0, 0.80, 0.52], sunY: 0.45, strength: 1.0 },
  { name: 'Dusk', top: [0.09, 0.06, 0.26], low: [0.62, 0.16, 0.34], sun: [1.0, 0.36, 0.30], light: [0.92, 0.70, 0.92], sunY: 0.12, strength: 0.85 },
  { name: 'Moonlight', top: [0.015, 0.03, 0.10], low: [0.07, 0.14, 0.30], sun: [0.72, 0.84, 1.0], light: [0.70, 0.82, 1.0], sunY: 0.7, strength: 0.75 },
];

const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const mix3 = (a: RGB, b: RGB, t: number): RGB => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];

/** Sky at a continuous time of day; 5 wraps round to 0. */
export function skyAt(day: number): Sky {
  const n = SKIES.length, d = ((day % n) + n) % n;
  const i = Math.floor(d), t = d - i, a = SKIES[i], b = SKIES[(i + 1) % n];
  return {
    name: SKIES[Math.round(d) % n].name,
    top: mix3(a.top, b.top, t), low: mix3(a.low, b.low, t), sun: mix3(a.sun, b.sun, t),
    light: mix3(a.light, b.light, t), sunY: mix(a.sunY, b.sunY, t), strength: mix(a.strength, b.strength, t),
  };
}

/** How big a moment a clear is, 0..1. Sound, shards and shake all scale from it. */
export function clearWeight(e: Extract<GameEvent, { type: 'clear' }>): number {
  let w = [0, 0.2, 0.35, 0.55, 0.9][e.lines];
  if (e.spin === 'full') w += 0.3;
  if (e.backToBack) w += 0.1;
  if (e.perfect) w = 1;
  return Math.min(1, w + Math.min(0.2, e.combo * 0.03));
}
