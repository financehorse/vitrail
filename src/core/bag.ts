import { PIECE_COUNT } from './pieces';

/** Small deterministic PRNG (mulberry32). */
export class Rng {
  private s: number;
  constructor(seed: number) { this.s = seed >>> 0; }
  next(): number {
    this.s = (this.s + 0x6d2b79f5) >>> 0;
    let t = this.s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  int(n: number): number { return Math.floor(this.next() * n); }
}

/** 7-bag randomiser: every run of seven pieces holds each piece exactly once. */
export class Bag {
  private readonly queue: number[] = [];
  private readonly rng: Rng;
  constructor(seed: number, readonly preview = 5) {
    this.rng = new Rng(seed);
    this.refill();
  }

  private refill(): void {
    while (this.queue.length < this.preview + 1) {
      const bag: number[] = [];
      for (let p = 1; p <= PIECE_COUNT; p++) bag.push(p);
      for (let i = bag.length - 1; i > 0; i--) {
        const j = this.rng.int(i + 1);
        [bag[i], bag[j]] = [bag[j], bag[i]];
      }
      this.queue.push(...bag);
    }
  }

  next(): number {
    const p = this.queue.shift()!;
    this.refill();
    return p;
  }

  peek(i: number): number { return this.queue[i]; }
}
