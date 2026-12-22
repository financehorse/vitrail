import { describe, expect, it } from 'vitest';
import { reverbImpulse, synthesize } from '../../src/audio/synth';

describe('synthesised sound', () => {
  for (const rate of [44100, 48000]) {
    it(`has no clipping, bad samples, clicks or offset at ${rate} Hz`, () => {
      for (const [name, data] of Object.entries(synthesize(rate))) {
        let peak = 0, sum = 0;
        for (const v of data) { if (!Number.isFinite(v)) throw new Error(`${name}: bad sample`); peak = Math.max(peak, Math.abs(v)); sum += v; }
        expect(peak, name).toBeLessThanOrEqual(1);
        expect(peak, name).toBeGreaterThan(0.3);
        expect(Math.abs(sum / data.length), name).toBeLessThan(0.05);
        if (name === 'pad') {
          // Loop point: the step across the seam is no bigger than any ordinary step.
          let step = 0;
          for (let i = 1; i < data.length; i++) step = Math.max(step, Math.abs(data[i] - data[i - 1]));
          expect(Math.abs(data[0] - data[data.length - 1])).toBeLessThanOrEqual(step * 1.01);
        } else {
          expect(Math.abs(data[0]), name).toBeLessThan(1e-6);
          expect(Math.abs(data[data.length - 1]), name).toBeLessThan(1e-6);
        }
      }
      for (const ch of reverbImpulse(rate)) expect(ch.every(Number.isFinite)).toBe(true);
    });
  }
});
