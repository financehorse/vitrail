import { Rng } from '../core/bag';

/** All sounds are computed once at start-up as plain samples. No audio files. */
export type SoundName =
  | 'move' | 'rotate' | 'wall' | 'land' | 'lock' | 'drop' | 'hold' | 'chime' | 'shatter' | 'crash'
  | 'boom' | 'settle' | 'spin' | 'toll' | 'tick' | 'pad' | 'pluck' | 'sub';

/** Pitch of every tuned buffer, so playback rate alone sets the note. */
export const BASE_HZ = 440;
/** The pad buffer is a seamless loop of whole cycles at this pitch. */
export const PAD_HZ = 220;

const TAU = Math.PI * 2;
type Voice = (t: number, i: number) => number;

function render(rate: number, seconds: number, peak: number, voice: Voice): Float32Array<ArrayBuffer> {
  const n = Math.floor(rate * seconds), out = new Float32Array(n);
  let max = 1e-9;
  for (let i = 0; i < n; i++) { const v = voice(i / rate, i); out[i] = v; max = Math.max(max, Math.abs(v)); }
  // Short fades at both ends guarantee there is never a click.
  const fin = Math.min(n >> 2, Math.floor(rate * 0.0008)), fout = Math.min(n >> 1, Math.floor(rate * 0.012));
  for (let i = 0; i < n; i++) {
    out[i] *= (peak / max) * Math.min(1, i / fin) * Math.min(1, (n - 1 - i) / fout);
  }
  return out;
}

/** Struck glass: inharmonic partials, the high ones dying first. */
function glass(f: number, decay: number, bright: number): Voice {
  const parts = [[1, 1, 1], [2.756, 0.42 * bright, 0.55], [5.404, 0.20 * bright, 0.30], [8.933, 0.09 * bright, 0.16], [1.003, 0.35, 0.9]];
  return (t) => {
    let v = 0;
    for (const [r, a, d] of parts) v += a * Math.sin(TAU * f * r * t) * Math.exp(-t / (decay * d));
    return v;
  };
}

/** White noise through a one-pole band, optionally with a moving cutoff. */
function noise(rng: Rng, rate: number, low: (t: number) => number, high: number): Voice {
  let a = 0, b = 0;
  const kh = 1 - Math.exp((-TAU * high) / rate);
  return (t) => {
    const w = rng.next() * 2 - 1;
    a += (1 - Math.exp((-TAU * low(t)) / rate)) * (w - a);
    b += kh * (a - b);
    return a - b;
  };
}

/** Falling pitch thump with continuous phase. */
function thump(from: number, to: number, slide: number, decay: number, rate: number): Voice {
  let ph = 0;
  return (t) => {
    ph += (TAU * (to + (from - to) * Math.exp(-t / slide))) / rate;
    return Math.sin(ph) * Math.exp(-t / decay);
  };
}

/** A spray of tiny glass pings after a sharp burst: something breaking. */
function shatter(rng: Rng, rate: number, seconds: number, grains: number, spread: number): Float32Array<ArrayBuffer> {
  const n = Math.floor(rate * seconds), mix = new Float32Array(n);
  for (let g = 0; g < grains; g++) {
    const at = Math.floor(Math.pow(rng.next(), 2.2) * spread * rate);
    const f = 1900 + Math.pow(rng.next(), 1.6) * 8200, d = 0.012 + rng.next() * 0.075;
    const amp = (0.25 + rng.next() * 0.75) * Math.exp(-at / rate / (spread * 0.55)), len = Math.min(n - at, Math.floor(d * 6 * rate));
    for (let i = 0; i < len; i++) {
      const t = i / rate;
      mix[at + i] += amp * Math.sin(TAU * f * t) * Math.exp(-t / d) * Math.min(1, i / 12);
    }
  }
  const burst = noise(rng, rate, () => 9000, 2400);
  return render(rate, seconds, 0.8, (t, i) => mix[i] * 0.28 + burst(t, i) * 1.6 * Math.exp(-t / 0.035));
}

export function synthesize(rate: number): Record<SoundName, Float32Array<ArrayBuffer>> {
  const rng = new Rng(20260);
  const add = (...v: [Voice, number][]): Voice => (t, i) => v.reduce((s, [f, g]) => s + f(t, i) * g, 0);
  const env = (v: Voice, decay: number): Voice => (t, i) => v(t, i) * Math.exp(-t / decay);
  const flat = (hz: number) => (): number => hz;
  const swish = noise(rng, rate, (t) => 900 + 14000 * t, 500);

  // Whole cycles in the loop keep it seamless; detuned partials give slow movement.
  const padSeconds = 4;
  const padParts = [[1, 1], [2, 0.5], [3, 0.22], [4, 0.16], [6, 0.05], [8, 0.03]];
  const padN = Math.floor(rate * padSeconds), pad = new Float32Array(padN);
  for (let i = 0; i < padN; i++) {
    const t = i / padN;
    let v = 0;
    for (const [h, a] of padParts) {
      const cycles = PAD_HZ * h * padSeconds;
      v += a * (Math.sin(TAU * cycles * t) + 0.7 * Math.sin(TAU * (cycles + 1 + h) * t + h) + 0.7 * Math.sin(TAU * (cycles - 1 - h) * t + 2 * h));
    }
    pad[i] = v * 0.13;
  }

  return {
    move: render(rate, 0.05, 0.5, add([env(glass(1250, 0.02, 0.8), 0.014), 1], [env(noise(rng, rate, flat(5200), 1500), 0.004), 1.4])),
    rotate: render(rate, 0.09, 0.5, add([env(glass(1660, 0.05, 0.9), 0.026), 1], [env(noise(rng, rate, flat(7000), 2200), 0.005), 1.6])),
    wall: render(rate, 0.08, 0.4, add([thump(210, 130, 0.02, 0.022, rate), 1], [env(noise(rng, rate, flat(1400), 200), 0.008), 0.8])),
    land: render(rate, 0.10, 0.4, add([thump(260, 150, 0.015, 0.024, rate), 1], [env(glass(980, 0.03, 0.5), 0.02), 0.25])),
    lock: render(rate, 0.22, 0.6, add([thump(230, 105, 0.02, 0.045, rate), 1], [env(glass(1480, 0.08, 0.7), 0.05), 0.24], [env(noise(rng, rate, flat(3800), 500), 0.007), 1.2])),
    drop: render(rate, 0.42, 0.9, add([thump(190, 52, 0.028, 0.095, rate), 1.25], [env(noise(rng, rate, (t) => 600 + 5200 * Math.exp(-t / 0.012), 120), 0.020), 1.5], [env(glass(1180, 0.14, 0.9), 0.09), 0.15])),
    hold: render(rate, 0.24, 0.45, add([env(glass(880, 0.12, 0.6), 0.08), 0.6], [(t, i) => swish(t, i) * Math.sin(Math.min(1, t / 0.16) * Math.PI), 1.3])),
    chime: render(rate, 2.4, 0.7, glass(BASE_HZ, 0.75, 1)),
    shatter: shatter(rng, rate, 0.9, 130, 0.34),
    crash: shatter(rng, rate, 1.7, 420, 0.95),
    boom: render(rate, 1.3, 0.95, add([thump(130, 36.7, 0.06, 0.34, rate), 1], [env(noise(rng, rate, (t) => 200 + 2400 * Math.exp(-t / 0.03), 40), 0.09), 0.9])),
    settle: render(rate, 0.26, 0.6, add([thump(140, 62, 0.03, 0.06, rate), 1], [env(noise(rng, rate, flat(900), 90), 0.025), 0.9])),
    spin: render(rate, 0.5, 0.5, (t) => Math.sin(TAU * (520 * t + 620 * t * t)) * Math.sin(TAU * 1100 * t) * Math.exp(-t / 0.12) + 0.5 * Math.sin(TAU * 1760 * t) * Math.exp(-t / 0.10)),
    toll: render(rate, 3.6, 0.8, (t) => {
      let v = 0;
      for (const [r, a, d] of [[0.5, 0.7, 1.5], [1, 1, 1.1], [1.19, 0.55, 0.9], [1.5, 0.4, 0.7], [2, 0.5, 0.5], [2.74, 0.2, 0.3]]) v += a * Math.sin(TAU * 146.8 * r * t) * Math.exp(-t / d);
      return v;
    }),
    tick: render(rate, 0.16, 0.5, glass(BASE_HZ * 2, 0.045, 0.7)),
    pad,
    pluck: render(rate, 2.6, 0.6, (t) => {
      let v = 0;
      for (const [r, a, d] of [[1, 1, 0.9], [2, 0.32, 0.5], [3, 0.10, 0.25], [4.01, 0.12, 0.12]]) v += a * Math.sin(TAU * BASE_HZ * r * t) * Math.exp(-t / d);
      return v * Math.min(1, t / 0.006);
    }),
    sub: render(rate, 4, 0.7, (t) => (Math.sin(TAU * 110 * t) + 0.18 * Math.sin(TAU * 220 * t)) * Math.min(1, t / 0.35) * Math.exp(-t / 2.2)),
  };
}

/** Stereo impulse response of a tall stone room. */
export function reverbImpulse(rate: number, seconds = 3): [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>] {
  const make = (seed: number): Float32Array<ArrayBuffer> => {
    const rng = new Rng(seed), n = Math.floor(rate * seconds), out = new Float32Array(n);
    let lp = 0, sum = 0;
    for (let i = 0; i < n; i++) {
      const t = i / rate;
      // High frequencies die sooner, as they do in a real nave.
      lp += (1 - Math.exp((-TAU * (900 + 6500 * Math.exp(-t / 0.5))) / rate)) * (rng.next() * 2 - 1 - lp);
      out[i] = lp * Math.exp(-t / (seconds * 0.27)) * Math.min(1, t / 0.012) * Math.min(1, (n - 1 - i) / (rate * 0.05));
      sum += out[i] * out[i];
    }
    const g = 1 / Math.sqrt(sum);
    for (let i = 0; i < n; i++) out[i] *= g;
    return out;
  };
  return [make(11), make(23)];
}
