import type { Game, GameEvent } from '../core/game';
import { clearWeight } from '../render/palette';
import { BASE_HZ, PAD_HZ, reverbImpulse, synthesize, type SoundName } from './synth';

const semis = (n: number): number => Math.pow(2, n / 12);
/** D major pentatonic. Every clear and every music note comes from it, so nothing ever clashes. */
const PENTA = [0, 2, 4, 7, 9];
const D4 = 293.66;
export const scaleHz = (step: number): number =>
  D4 * semis(PENTA[((step % 5) + 5) % 5] + 12 * Math.floor(step / 5));

/** Slow four-chord round: Dadd9, Bm7, Gmaj9, Asus. Semitones from D3. */
const CHORDS = [[0, 7, 14, 16], [-3, 4, 12, 14], [-7, 0, 9, 16], [-5, 2, 9, 14]];
const BASS = [-12, -15, -19, -17];
const BEAT = 60 / 66;
const BAR = BEAT * 8;

interface PlayOpts { gain?: number; hz?: number; rate?: number; pan?: number; at?: number; wet?: number; bus?: 'sfx' | 'music' }

export interface Volumes { master: number; sfx: number; music: number }

export class Audio {
  private readonly ctx: AudioContext;
  private readonly buffers = {} as Record<SoundName, AudioBuffer>;
  private readonly master: GainNode;
  private readonly sfx: GainNode;
  private readonly music: GainNode;
  private readonly musicTone: BiquadFilterNode;
  private readonly room: ConvolverNode;
  private readonly last: Partial<Record<SoundName, number>> = {};
  private nextBar = 0;
  private bar = 0;
  /** 0..1: how busy the music is. */
  intensity = 0.2;
  readonly limiter: DynamicsCompressorNode;

  constructor() {
    const ctx = this.ctx = new AudioContext({ latencyHint: 'interactive' });
    const samples = synthesize(ctx.sampleRate);
    for (const [name, data] of Object.entries(samples) as [SoundName, Float32Array<ArrayBuffer>][]) {
      const b = ctx.createBuffer(1, data.length, ctx.sampleRate);
      b.copyToChannel(data, 0);
      this.buffers[name] = b;
    }
    this.limiter = new DynamicsCompressorNode(ctx, { threshold: -9, knee: 6, ratio: 14, attack: 0.002, release: 0.16 });
    this.master = new GainNode(ctx, { gain: 0 });
    this.sfx = new GainNode(ctx);
    this.music = new GainNode(ctx);
    this.musicTone = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 5200, Q: 0.3 });
    const [l, r] = reverbImpulse(ctx.sampleRate);
    const ir = ctx.createBuffer(2, l.length, ctx.sampleRate);
    ir.copyToChannel(l, 0); ir.copyToChannel(r, 1);
    this.room = new ConvolverNode(ctx, { buffer: ir, disableNormalization: true });
    this.music.connect(this.musicTone).connect(this.master);
    this.sfx.connect(this.master);
    this.room.connect(this.master);
    this.master.connect(this.limiter).connect(ctx.destination);
  }

  setVolumes(v: Volumes): void {
    const t = this.ctx.currentTime;
    // Squared, so the slider matches how loud it sounds.
    this.master.gain.setTargetAtTime(v.master * v.master * 0.8, t, 0.03);
    this.sfx.gain.setTargetAtTime(v.sfx * v.sfx, t, 0.03);
    this.music.gain.setTargetAtTime(v.music * v.music * 0.75, t, 0.05);
  }

  /** Windows can suspend audio when devices change; ask for it back. */
  wake(): void {
    if (this.ctx.state !== 'running') void this.ctx.resume().catch(() => {});
  }

  /** Silence everything while the window is minimised. */
  sleep(): void { void this.ctx.suspend().catch(() => {}); }

  /** Close the lid on the music behind menus. */
  setMuffled(on: boolean): void {
    this.musicTone.frequency.setTargetAtTime(on ? 480 : 5200, this.ctx.currentTime, 0.18);
  }

  play(name: SoundName, o: PlayOpts = {}): void {
    if (this.ctx.state !== 'running') return;
    const ctx = this.ctx, at = o.at ?? ctx.currentTime;
    // The same sound twice within a few ms only adds harshness.
    if (o.at === undefined) {
      if (at - (this.last[name] ?? -1) < 0.018) return;
      this.last[name] = at;
    }
    const src = new AudioBufferSourceNode(ctx, { buffer: this.buffers[name], playbackRate: o.rate ?? (o.hz ? o.hz / BASE_HZ : 1) });
    const g = new GainNode(ctx, { gain: o.gain ?? 1 }), pan = new StereoPannerNode(ctx, { pan: Math.max(-1, Math.min(1, o.pan ?? 0)) });
    const bus = o.bus === 'music' ? this.music : this.sfx;
    src.connect(g).connect(pan).connect(bus);
    if (o.wet) this.send(pan, o.wet, bus);
    src.start(at);
  }

  private send(from: AudioNode, wet: number, bus: GainNode): void {
    // Scaled by the bus level so the reverb follows its volume slider.
    const w = new GainNode(this.ctx, { gain: wet * bus.gain.value });
    from.connect(w).connect(this.room);
  }

  // ---- game sounds ----------------------------------------------------------

  handle(e: GameEvent, game: Game): void {
    const pan = ((game.x + 1) / 9 - 0.5) * 0.5, vary = 0.97 + Math.random() * 0.06;
    switch (e.type) {
      case 'move': this.play('move', { gain: 0.26, pan, rate: vary }); break;
      case 'rotate':
        if (e.spin === 'none') this.play('rotate', { gain: 0.34, pan, rate: vary });
        else this.play('spin', { gain: 0.6, pan, wet: 0.25 });
        break;
      case 'wall': this.play('wall', { gain: 0.35, pan: e.dir * 0.4 }); break;
      case 'land': this.play('land', { gain: 0.32, pan, rate: vary }); break;
      case 'hold': this.play('hold', { gain: 0.5, pan: -0.3 }); break;
      case 'hardDrop': this.play('drop', { gain: 0.62 + Math.min(18, e.toY - e.fromY) * 0.016, pan: ((e.x + 1) / 9 - 0.5) * 0.4, rate: vary }); break;
      case 'lock': if (!e.hard) this.play('lock', { gain: 0.6, pan: ((e.x + 1) / 9 - 0.5) * 0.4, rate: vary }); break;
      case 'spin': this.chord(3, 2, 0.4); break;
      case 'clear': this.clear(e); break;
      case 'levelUp': {
        const t = this.ctx.currentTime + 0.32;
        [0, 2, 3, 5, 7].forEach((s, i) => this.play('chime', { hz: scaleHz(s + 5), gain: 0.26, at: t + i * 0.085, wet: 0.35, pan: i * 0.16 - 0.32 }));
        break;
      }
      case 'zenReset': this.play('crash', { gain: 0.7, wet: 0.3 }); this.chord(0, 3, 0.4); break;
      case 'gameOver':
        if (e.reason === 'topOut') {
          this.play('toll', { gain: 0.75, wet: 0.35 });
          this.play('toll', { gain: 0.45, rate: 0.749, at: this.ctx.currentTime + 1.1, wet: 0.4 });
        } else {
          this.play('crash', { gain: 0.75, wet: 0.3 });
          const t = this.ctx.currentTime + 0.1;
          [0, 2, 3, 5, 7, 8, 10].forEach((s, i) => this.play('chime', { hz: scaleHz(s + 3), gain: 0.32, at: t + i * 0.09, wet: 0.4, pan: i * 0.12 - 0.36 }));
        }
        break;
      default: break;
    }
  }

  private clear(e: Extract<GameEvent, { type: 'clear' }>): void {
    const w = clearWeight(e), t = this.ctx.currentTime;
    // The burst lands as the row cracks open, not when the piece locks.
    this.play(e.lines >= 3 ? 'crash' : 'shatter', { gain: 0.30 + w * 0.38, at: t + 0.085, wet: 0.12, rate: 0.95 + Math.random() * 0.1 });
    this.chord(e.combo, e.lines + (e.spin !== 'none' ? 1 : 0), 0.38 + w * 0.12);
    if (e.lines === 4 || e.spin === 'full') this.play('boom', { gain: 0.8, at: t + 0.085 });
    if (e.backToBack) this.play('chime', { hz: scaleHz(e.combo + 12), gain: 0.2, at: t + 0.34, wet: 0.5 });
    if (e.perfect) [5, 7, 8, 10, 12, 13].forEach((s, i) => this.play('chime', { hz: scaleHz(s), gain: 0.26, at: t + 0.42 + i * 0.075, wet: 0.5, pan: i * 0.14 - 0.35 }));
  }

  /** A quick upward strum. Each combo step starts one scale note higher. */
  private chord(step: number, notes: number, gain: number): void {
    const t = this.ctx.currentTime, base = Math.min(step, 14) + 3;
    for (let i = 0; i < notes; i++) {
      this.play('chime', { hz: scaleHz(base + i * 2), gain: gain * (1 - i * 0.1), at: t + i * 0.052, wet: 0.28, pan: (i - (notes - 1) / 2) * 0.22 });
    }
  }

  settle(rows: number): void { this.play('settle', { gain: 0.3 + rows * 0.09 }); }
  menuMove(): void { this.play('move', { gain: 0.4, rate: 0.9 }); }
  menuSelect(): void { this.play('chime', { hz: scaleHz(5), gain: 0.24, wet: 0.2 }); }
  menuBack(): void { this.play('chime', { hz: scaleHz(2), gain: 0.2, wet: 0.2 }); }
  countdown(n: number): void {
    if (n > 0) this.play('tick', { gain: 0.5, hz: scaleHz(5), wet: 0.15 });
    else this.play('tick', { gain: 0.6, hz: scaleHz(10), wet: 0.3 });
  }

  // ---- music ----------------------------------------------------------------

  /** Call regularly. Schedules the next bar shortly before it is due. */
  update(): void {
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    if (this.nextBar < now - 0.5) this.nextBar = now + 0.15; // first run, or back from sleep
    if (this.nextBar - now > 0.6) return;
    this.scheduleBar(this.nextBar);
    this.nextBar += BAR;
    this.bar++;
  }

  private scheduleBar(t: number): void {
    const c = this.bar % 4, D3 = D4 / 2;
    CHORDS[c].forEach((n, i) => this.pad(D3 * semis(n), t, 0.15 - i * 0.018, (i - 1.5) * 0.4));
    this.play('sub', { rate: (D3 * semis(BASS[c])) / 110, gain: 0.34, at: t, bus: 'music' });
    // Bells wander the scale; the busier the game, the more of them ring.
    const chance = 0.20 + this.intensity * 0.45;
    let step = 2 + Math.floor(Math.random() * 5);
    for (let i = 0; i < 16; i++) {
      const strong = i % 4 === 0;
      if (Math.random() > (strong ? chance + 0.2 : i % 2 === 0 ? chance : chance * 0.4)) continue;
      step = Math.max(0, Math.min(11, step + Math.floor(Math.random() * 5) - 2));
      this.play('pluck', {
        hz: scaleHz(step), gain: (strong ? 0.17 : 0.11) * (0.8 + Math.random() * 0.4),
        at: t + (i * BEAT) / 2 + Math.random() * 0.012, wet: 0.5, pan: Math.random() * 1.2 - 0.6, bus: 'music',
      });
    }
  }

  private pad(hz: number, t: number, gain: number, pan: number): void {
    const ctx = this.ctx, end = t + BAR + 2.6;
    const src = new AudioBufferSourceNode(ctx, { buffer: this.buffers.pad, loop: true, playbackRate: hz / PAD_HZ });
    const g = new GainNode(ctx, { gain: 0 }), p = new StereoPannerNode(ctx, { pan });
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + 2.4);
    g.gain.setValueAtTime(gain, t + BAR);
    g.gain.linearRampToValueAtTime(0, end);
    src.connect(g).connect(p).connect(this.music);
    this.send(p, 0.35, this.music);
    src.start(t, Math.random() * 3);
    src.stop(end + 0.05);
  }
}
