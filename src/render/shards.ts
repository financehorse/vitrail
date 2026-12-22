import type { Batch } from './renderer';

const enum F { X, Y, VX, VY, ROT, VR, SIZE, R, G, B, LIFE, MAX, SHAPE, FLIP, VFLIP, KIND, N }
export const SHARD = 0, SPARK = 1, TRAIL = 2, RING = 3, BEAM = 4;

/** Fixed pool of glass shards and sparks. Dead entries are swapped out; nothing is allocated in play. */
export class Shards {
  private readonly d: Float32Array;
  count = 0;
  constructor(private readonly max: number) { this.d = new Float32Array(max * F.N); }

  clear(): void { this.count = 0; }

  add(
    kind: number, x: number, y: number, vx: number, vy: number, size: number,
    r: number, g: number, b: number, life: number,
  ): void {
    if (this.count >= this.max) return;
    const o = this.count++ * F.N, d = this.d;
    d[o + F.X] = x; d[o + F.Y] = y; d[o + F.VX] = vx; d[o + F.VY] = vy;
    d[o + F.ROT] = Math.random() * 6.283; d[o + F.VR] = (Math.random() - 0.5) * 16;
    d[o + F.SIZE] = size; d[o + F.R] = r; d[o + F.G] = g; d[o + F.B] = b;
    d[o + F.LIFE] = life; d[o + F.MAX] = life; d[o + F.SHAPE] = Math.random();
    d[o + F.FLIP] = Math.random() * 6.283; d[o + F.VFLIP] = (Math.random() - 0.5) * 22;
    d[o + F.KIND] = kind;
  }

  /** `dt` in seconds. */
  update(dt: number): void {
    const d = this.d;
    const drag = Math.exp(-dt * 0.9), sparkDrag = Math.exp(-dt * 3.2);
    for (let i = 0; i < this.count; i++) {
      const o = i * F.N;
      d[o + F.LIFE] -= dt;
      if (d[o + F.LIFE] <= 0) {
        this.count--;
        if (i < this.count) d.copyWithin(o, this.count * F.N, (this.count + 1) * F.N);
        i--;
        continue;
      }
      const spark = d[o + F.KIND] === SPARK, k = spark ? sparkDrag : drag;
      d[o + F.VX] *= k;
      d[o + F.VY] = d[o + F.VY] * k + (spark ? 9 : 40) * dt;
      d[o + F.X] += d[o + F.VX] * dt; d[o + F.Y] += d[o + F.VY] * dt;
      d[o + F.ROT] += d[o + F.VR] * dt; d[o + F.FLIP] += d[o + F.VFLIP] * dt;
    }
  }

  draw(out: Batch): void {
    const d = this.d;
    for (let i = 0; i < this.count; i++) {
      const o = i * F.N, t = d[o + F.LIFE] / d[o + F.MAX], s = d[o + F.SIZE];
      if (d[o + F.KIND] === SPARK) {
        out.push(d[o + F.X], d[o + F.Y], s, s, d[o + F.R], d[o + F.G], d[o + F.B], t, 0, SPARK, 0, 0);
        continue;
      }
      // Tumbling is faked by squashing one axis; near face-on the shard glints.
      const c = Math.cos(d[o + F.FLIP]), a = Math.abs(c);
      const glint = a > 0.965 ? (a - 0.965) * 28 : 0;
      out.push(
        d[o + F.X], d[o + F.Y], s, s * (0.22 + 0.78 * a),
        d[o + F.R], d[o + F.G], d[o + F.B], Math.min(1, t * 2.2), d[o + F.ROT], SHARD, d[o + F.SHAPE], glint,
      );
    }
  }
}
