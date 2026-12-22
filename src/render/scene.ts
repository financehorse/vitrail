import { COLS, HIDDEN, ROWS } from '../core/board';
import type { Game, GameEvent } from '../core/game';
import { BOX_SIZE, LINKS, P, SHAPES, type Rotation } from '../core/pieces';
import { clearWeight, GLASS, skyAt } from './palette';
import { Batch, MAX_FX, MAX_GLASS, type Frame } from './renderer';
import { BEAM, RING, Shards, SPARK, SHARD, TRAIL } from './shards';

/** Time a completed row spends flaring and cracking before it bursts, in ms. */
const CRACK_MS = 85;
/** Extra delay per column away from the piece that completed the row. */
const RIPPLE_MS = 9;
const COLLAPSE_AT = CRACK_MS + 35;
const MAX_LINES = 24;
/** Board cells from the top of the arch to the bottom of the sill, with a little air. */
const TALL = 26.4, WIDE = 24.4, ABOVE = 4.95;

export type View = 'title' | 'game';
export interface Layout { cell: number; x: number; y: number }

interface Dying { y: number; age: number; from: number; weight: number; cells: Uint8Array; links: Uint8Array; burst: number }
interface Streak { x: number; y: number; w: number; h: number; r: number; g: number; b: number; a: number; life: number; max: number; kind: number; grow: number; p: number }

export interface SceneOptions { shake: number; reducedMotion: boolean; ghost: boolean; light: boolean }

/** Turns game state and events into animated instances. Never changes the game. */
export class Scene {
  readonly frame: Frame = {
    under: new Batch(256), glass: new Batch(MAX_GLASS), over: new Batch(MAX_FX),
    sky: skyAt(0), time: 0, cell: 30, originX: 0, originY: 0, niches: 0,
    shiftX: 0, shiftY: 0, dim: 1, danger: 0, flash: 0,
  };
  options: SceneOptions = { shake: 1, reducedMotion: false, ghost: true, light: false };
  /** Called when rows finish falling after a clear. */
  onSettle: (rows: number) => void = () => {};
  /** Previews and HUD niches are hidden on the title screen. */
  view: View = 'title';
  dimTarget = 1;

  private readonly shards = new Shards(2600);
  private readonly dying: Dying[] = [];
  private readonly streaks: Streak[] = [];
  private readonly flash = new Float32Array(COLS * ROWS);
  private rowOffset = new Float32Array(ROWS);
  private spareOffset = new Float32Array(ROWS);
  private collapseWait = 0;
  private collapseSpeed = 0;
  private falling = 0;

  private day = 0;
  private dayTarget = 0;
  private vx = 0;
  private vy = 0;
  private angle = 0;
  private lastRot: Rotation = 0;
  private appear = 1;
  private queueSlide = 0;
  private holdPop = 0;
  private trauma = 0;
  private dip = 0;
  private dipV = 0;
  private nudge = 0;
  private nudgeV = 0;
  /** After the end, rows dim (or glow) from the bottom up. */
  private endTime = -1;
  private readonly motes = Float32Array.from({ length: 44 * 4 }, () => Math.random());

  private width = 1;
  private height = 1;
  private from: Layout = { cell: 30, x: 0, y: 0 };
  private slide = 1;

  // ---- layout -------------------------------------------------------------

  target(view: View = this.view): Layout {
    const { width: w, height: h } = this;
    const cell = Math.max(8, Math.floor(Math.min(h / TALL, w / WIDE)));
    const y = Math.round((h - TALL * cell) / 2 + ABOVE * cell);
    const centre = view === 'game' ? w / 2 : Math.max(w * 0.68, w - 9.5 * cell - w * 0.06);
    return { cell, x: Math.round(Math.min(centre, w - 6.6 * cell) - 5 * cell), y };
  }

  resize(w: number, h: number): void {
    this.width = w; this.height = h;
    this.slide = 1;
    this.applyLayout();
  }

  setView(view: View): void {
    if (view === this.view) return;
    this.from = { cell: this.frame.cell, x: this.frame.originX, y: this.frame.originY };
    this.view = view;
    this.slide = this.options.reducedMotion ? 1 : 0;
  }

  private applyLayout(): void {
    const t = this.target(), f = this.frame;
    const k = this.slide >= 1 ? 1 : 1 - Math.pow(1 - this.slide, 3);
    f.cell = t.cell;
    f.originX = this.from.x + (t.x - this.from.x) * k;
    f.originY = t.y;
    f.niches = this.view === 'game' ? k : 1 - k;
    if (k === 1) { f.originX = t.x; f.niches = this.view === 'game' ? 1 : 0; }
  }

  // ---- game hookup ----------------------------------------------------------

  /** Start showing a new game. */
  attach(game: Game): void {
    this.dying.length = 0; this.streaks.length = 0;
    this.shards.clear();
    this.flash.fill(0); this.rowOffset.fill(0);
    this.collapseWait = this.collapseSpeed = this.falling = 0;
    this.endTime = -1;
    this.queueSlide = this.holdPop = 0;
    this.trauma = this.dip = this.dipV = this.nudge = this.nudgeV = 0;
    this.frame.danger = this.frame.flash = 0;
    this.snapPiece(game);
  }

  private snapPiece(game: Game): void {
    this.vx = game.x; this.vy = game.y;
    this.angle = 0; this.lastRot = game.rot; this.appear = 0;
  }

  setDay(day: number, snap = false): void {
    // Take the short way round, so a new game does not rewind through the night.
    const n = 5, d = ((((day - this.day) % n) + n * 1.5) % n) - n / 2;
    this.dayTarget = this.day + d;
    if (snap) { this.day = this.dayTarget; this.frame.sky = skyAt(this.day); }
  }

  handle(e: GameEvent, game: Game): void {
    const calm = this.options.reducedMotion;
    switch (e.type) {
      case 'spawn':
        this.snapPiece(game);
        this.queueSlide = 1;
        break;
      case 'hold': this.holdPop = 1; break;
      case 'wall': if (!calm) this.nudgeV += e.dir * 1.6; break;
      case 'rotate':
        if (e.spin !== 'none') this.ring(game.x + 1.5, game.y + 1.5 - HIDDEN, GLASS[P.T], 3.4, 0.32, 0.9);
        break;
      case 'hardDrop': this.hardDrop(e); break;
      case 'lock': this.lock(e); break;
      case 'clear': this.clear(e); break;
      case 'levelUp':
        if (!calm) this.frame.flash = Math.max(this.frame.flash, 0.55);
        for (let i = 0; i < 46; i++) this.spark(Math.random() * COLS, 20, (Math.random() - 0.5) * 3, -6 - Math.random() * 20, this.frame.sky.sun, 1.3);
        break;
      case 'zenReset': this.shatterAll(e.cells, 3); if (!calm) this.trauma = 0.5; break;
      case 'gameOver':
        this.endTime = 0;
        if (e.reason === 'complete') {
          this.finishCollapse();
          this.shatterAll(game.board.cells, 4);
          if (!calm) this.frame.flash = 1;
        }
        break;
      default: break;
    }
  }

  private hardDrop(e: Extract<GameEvent, { type: 'hardDrop' }>): void {
    const s = SHAPES[e.piece][e.rot], c = GLASS[e.piece], dist = e.toY - e.fromY;
    if (dist > 0) {
      for (let col = 0; col < 4; col++) {
        let top = 99;
        for (let i = 0; i < 8; i += 2) if (s[i] === col) top = Math.min(top, s[i + 1]);
        if (top === 99) continue;
        const y0 = e.fromY + top - HIDDEN, y1 = e.toY + top - HIDDEN;
        this.streak(TRAIL, e.x + col + 0.5, (y0 + y1) / 2, 0.96, y1 - y0, c, 0.42, 0.20);
      }
    }
    for (let i = 0; i < 8; i += 2) {
      let bottom = true;
      for (let j = 0; j < 8; j += 2) if (s[j] === s[i] && s[j + 1] > s[i + 1]) bottom = false;
      if (!bottom) continue;
      const n = this.options.light ? 2 : 4;
      for (let k = 0; k < n; k++) {
        this.spark(e.x + s[i] + Math.random(), e.toY + s[i + 1] + 1 - HIDDEN, (Math.random() - 0.5) * 9, -1 - Math.random() * 5, c, 0.55);
      }
    }
    if (!this.options.reducedMotion) this.dipV += 2.4 + Math.min(20, dist) * 0.16;
  }

  private lock(e: Extract<GameEvent, { type: 'lock' }>): void {
    this.finishCollapse();
    const s = SHAPES[e.piece][e.rot];
    for (let i = 0; i < 8; i += 2) {
      const y = e.y + s[i + 1];
      if (y >= 0) this.flash[y * COLS + e.x + s[i]] = e.hard ? 0.55 : 0.34;
    }
    this.lastLock = e.x + 1.5;
  }
  private lastLock = 5;

  private clear(e: Extract<GameEvent, { type: 'clear' }>): void {
    const weight = clearWeight(e);
    e.rows.forEach((y, i) => {
      if (this.dying.length >= MAX_LINES) this.dying.shift();
      this.dying.push({
        y, age: 0, from: this.lastLock, weight, burst: 0,
        cells: e.cells.subarray(i * COLS, (i + 1) * COLS), links: e.links.subarray(i * COLS, (i + 1) * COLS),
      });
      this.streak(BEAM, 5, y + 0.5 - HIDDEN, 15, 1.1 + weight * 1.4, this.frame.sky.sun, 0.35 + weight * 0.5, 0.26 + weight * 0.14);
    });

    // Follow the board: rows above the cut start where they were and fall into place.
    const old = this.rowOffset, next = this.spareOffset;
    next.fill(0);
    let write = ROWS - 1;
    for (let read = ROWS - 1; read >= 0; read--) {
      if (e.rows.includes(read)) continue;
      next[write] = old[read] + (write - read);
      if (write !== read) this.flash.copyWithin(write * COLS, read * COLS, (read + 1) * COLS);
      write--;
    }
    this.flash.fill(0, 0, (write + 1) * COLS);
    this.rowOffset = next; this.spareOffset = old;
    this.collapseWait = COLLAPSE_AT;
    this.collapseSpeed = 0;
    this.falling = e.lines;

    if (this.options.reducedMotion) return;
    this.trauma = Math.min(1, this.trauma + weight * 0.55);
    if (weight >= 0.85) this.frame.flash = Math.max(this.frame.flash, weight * 0.8);
    if (e.spin !== 'none' || e.lines === 4) {
      this.ring(5, e.rows[0] + e.lines / 2 - HIDDEN, e.spin !== 'none' ? GLASS[P.T] : this.frame.sky.sun, 15, 0.55, 0.8);
    }
  }

  /** Finish any row animation now, so a newly placed piece never moves with it. */
  private finishCollapse(): void {
    for (const d of this.dying) this.burstRow(d, Infinity);
    this.dying.length = 0;
    if (this.falling > 0) { this.rowOffset.fill(0); this.falling = 0; }
  }

  private burstRow(d: Dying, age: number): void {
    for (let x = 0; x < COLS; x++) {
      if (d.burst & (1 << x) || age < CRACK_MS + Math.abs(x + 0.5 - d.from) * RIPPLE_MS) continue;
      d.burst |= 1 << x;
      const n = this.options.light || this.options.reducedMotion ? 3 : 5 + Math.round(d.weight * 4);
      this.shatter(d.cells[x], x, d.y - HIDDEN, n, d.weight, Math.sign(x + 0.5 - d.from));
    }
  }

  private shatter(piece: number, x: number, y: number, n: number, power: number, side: number): void {
    const c = GLASS[piece];
    for (let i = 0; i < n; i++) {
      const px = x + Math.random(), py = y + Math.random();
      this.shards.add(
        SHARD, px, py,
        side * (1 + Math.random() * 5) + (Math.random() - 0.5) * (7 + power * 9),
        -2 - Math.random() * (7 + power * 11),
        0.26 + Math.random() * 0.42, c[0] * 1.15 + 0.03, c[1] * 1.15 + 0.03, c[2] * 1.15 + 0.03,
        0.55 + Math.random() * 0.55,
      );
      if (i % 2 === 0) this.spark(px, py, (Math.random() - 0.5) * 18, -Math.random() * 12, c, 0.7);
    }
  }

  private shatterAll(cells: Uint8Array, n: number): void {
    for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
      const p = cells[y * COLS + x];
      if (p) this.shatter(p, x, y - HIDDEN, n, 0.8, Math.sign(x - 4.5));
    }
  }

  private spark(x: number, y: number, vx: number, vy: number, c: readonly number[], life: number): void {
    this.shards.add(SPARK, x, y, vx, vy, 0.16 + Math.random() * 0.22, c[0] + 0.12, c[1] + 0.12, c[2] + 0.12, life * (0.5 + Math.random() * 0.5));
  }

  private streak(kind: number, x: number, y: number, w: number, h: number, c: readonly number[], a: number, life: number, grow = 0, p = 0): void {
    if (this.streaks.length < 64) this.streaks.push({ kind, x, y, w, h, r: c[0], g: c[1], b: c[2], a, life, max: life, grow, p });
  }

  private ring(x: number, y: number, c: readonly number[], size: number, life: number, a: number): void {
    this.streak(RING, x, y, 0.5, 0.5, c, a, life, size, 0.16);
  }

  // ---- per frame ------------------------------------------------------------

  /** `dt` in milliseconds. While `frozen`, the board holds still but the room stays alive. */
  update(dt: number, game: Game, frozen: boolean): void {
    dt = Math.min(dt, 50);
    const f = this.frame, s = dt / 1000;
    f.time += s;
    if (this.slide < 1) this.slide = Math.min(1, this.slide + s / 0.7);
    this.applyLayout();
    f.dim += (this.dimTarget - f.dim) * (1 - Math.exp(-s * 12));

    const gap = this.dayTarget - this.day;
    if (gap !== 0) {
      this.day = Math.abs(gap) < 0.0008 ? this.dayTarget : this.day + gap * (1 - Math.exp(-s * 1.1));
      f.sky = skyAt(this.day);
    }
    // Not part of the freeze: the first piece has to be visible during the countdown.
    this.appear = Math.min(1, this.appear + dt / 70);
    if (!frozen) this.animate(dt, s, game);
    this.build(game);
  }

  private animate(dt: number, s: number, game: Game): void {
    const f = this.frame;
    this.shards.update(s);
    for (let i = this.streaks.length - 1; i >= 0; i--) if ((this.streaks[i].life -= s) <= 0) this.streaks.splice(i, 1);
    for (let i = 0; i < this.flash.length; i++) if (this.flash[i] > 0) this.flash[i] = Math.max(0, this.flash[i] - s * 3.6);

    for (let i = this.dying.length - 1; i >= 0; i--) {
      const d = this.dying[i];
      d.age += dt;
      this.burstRow(d, d.age);
      if (d.burst === (1 << COLS) - 1) this.dying.splice(i, 1);
    }
    if (this.falling > 0) {
      if (this.collapseWait > 0) this.collapseWait -= dt;
      else {
        this.collapseSpeed += 260 * s;
        let moving = false;
        for (let y = 0; y < ROWS; y++) {
          const o = this.rowOffset[y];
          if (o > 0) { this.rowOffset[y] = Math.max(0, o - this.collapseSpeed * s); if (this.rowOffset[y] > 0) moving = true; }
        }
        if (!moving) {
          if (!this.options.reducedMotion) this.dipV += 0.9 + this.falling * 0.5;
          this.onSettle(this.falling);
          this.falling = 0;
        }
      }
    }

    // Active piece: glide between cells, never more than about one behind.
    if (game.phase === 'active') {
      if (game.rot !== this.lastRot) {
        const by = (game.rot - this.lastRot) & 3;
        this.angle = this.options.reducedMotion ? 0 : [0, -Math.PI / 2, Math.PI, Math.PI / 2][by];
        this.lastRot = game.rot;
      }
      const lag = (v: number, to: number, tau: number): number => {
        const n = to + (v - to) * Math.exp(-dt / tau);
        return Math.abs(n - to) < 0.002 ? to : Math.max(to - 1.1, Math.min(to + 1.1, n));
      };
      this.vx = lag(this.vx, game.x, 13);
      this.vy = lag(this.vy, game.y, 20);
      this.angle = Math.abs(this.angle) < 0.004 ? 0 : this.angle * Math.exp(-dt / 17);
    }
    this.queueSlide = this.queueSlide < 0.003 ? 0 : this.queueSlide * Math.exp(-dt / 55);
    this.holdPop = this.holdPop < 0.003 ? 0 : this.holdPop * Math.exp(-dt / 80);

    // Stiff, well-damped springs for the board's give. Substeps keep them stable at low frame rates.
    for (let n = Math.ceil(dt / 4), h = s / n, i = 0; i < n; i++) {
      this.dipV += (-900 * this.dip - 38 * this.dipV) * h; this.dip += this.dipV * h;
      this.nudgeV += (-900 * this.nudge - 40 * this.nudgeV) * h; this.nudge += this.nudgeV * h;
    }
    this.trauma = Math.max(0, this.trauma - s * 2.4);
    const amp = this.options.reducedMotion ? 0 : this.options.shake, t2 = this.trauma * this.trauma * 0.34, t = f.time;
    f.shiftX = f.cell * amp * (this.nudge + t2 * (Math.sin(t * 71) + Math.sin(t * 113 + 2)) * 0.5);
    f.shiftY = f.cell * amp * (this.dip * 2.2 + t2 * (Math.sin(t * 83 + 1) + Math.sin(t * 127)) * 0.5);

    f.flash = Math.max(0, f.flash - s * 2.8);
    const top = game.board.top() - HIDDEN;
    const danger = game.mode === 'zen' || game.phase === 'over' ? 0 : Math.max(0, Math.min(1, (6 - top) / 4));
    f.danger += (danger - f.danger) * (1 - Math.exp(-s * 5));
    if (this.endTime >= 0) this.endTime += s;
  }

  private build(game: Game): void {
    const { under, glass, over } = this.frame;
    under.clear(); glass.clear(); over.clear();

    // Dust in the light.
    const m = this.motes, t = this.frame.time, sun = this.frame.sky.light, lit = this.frame.sky.strength;
    for (let i = 0; i < m.length; i += 4) {
      const sp = 0.15 + m[i + 2] * 0.35;
      const x = -7 + ((m[i] * 24 + t * sp * 0.6) % 24), y = -4 + ((m[i + 1] * 26 + t * sp) % 26);
      const a = (0.5 + 0.5 * Math.sin(t * (0.5 + m[i + 3]) + m[i + 3] * 40)) * 0.055 * lit;
      const size = 0.10 + m[i + 3] * 0.14;
      over.push(x, y, size, size, sun[0], sun[1], sun[2], a, 0, SPARK, 0, 0);
    }

    this.drawStack(game);
    for (const d of this.dying) {
      const k = Math.min(1, d.age / CRACK_MS);
      for (let x = 0; x < COLS; x++) {
        if (d.burst & (1 << x)) continue;
        glass.push(x + 0.5, d.y + 0.5 - HIDDEN, 1, 0, d.cells[x], d.links[x], 0.95 + k * 0.5, 1, 0, k * k * 0.75, k, (x * 0.37) % 1);
      }
    }
    if (game.phase === 'active') this.drawActive(game);
    if (this.frame.niches > 0.01) this.drawPreviews(game);

    for (const q of this.streaks) {
      const k = q.life / q.max, w = q.w + q.grow * (1 - k * k), h = q.h + q.grow * (1 - k * k);
      const out = q.kind === TRAIL ? under : over;
      out.push(q.x, q.y, w, h, q.r, q.g, q.b, q.a * k * k, 0, q.kind, q.p, 0);
    }
    this.shards.draw(over);
  }

  private drawStack(game: Game): void {
    const { cells, links } = game.board, glass = this.frame.glass;
    const complete = game.overReason === 'complete';
    if (complete) return; // it has just been shattered
    for (let y = 0; y < ROWS; y++) {
      const off = this.rowOffset[y];
      // After a top-out the light leaves the window from the bottom up.
      const out = this.endTime < 0 ? 1 : 1 - 0.80 * Math.max(0, Math.min(1, (this.endTime - (ROWS - y) * 0.035) / 0.25));
      for (let x = 0; x < COLS; x++) {
        const at = y * COLS + x, p = cells[at];
        if (p === 0) continue;
        glass.push(x + 0.5, y + 0.5 - HIDDEN - off, 1, 0, p, links[at], 0.80 * out, 1, 0, this.flash[at], 0, ((x * 7 + y * 3) % 11) / 11);
      }
    }
  }

  private drawActive(game: Game): void {
    const { piece, rot } = game, s = SHAPES[piece][rot], l = LINKS[piece][rot], glass = this.frame.glass;
    const ghost = game.ghostY();
    if (this.options.ghost && ghost !== game.y) {
      for (let i = 0; i < 8; i += 2) {
        glass.push(game.x + s[i] + 0.5, ghost + s[i + 1] + 0.5 - HIDDEN, 1, 0, piece, l[i >> 1], 1, 1, 1, 0, 0, 0);
      }
    }
    const half = BOX_SIZE[piece] / 2, cx = this.vx + half, cy = this.vy + half - HIDDEN;
    const cos = Math.cos(this.angle), sin = Math.sin(this.angle);
    const bright = 1.18 - 0.34 * game.lockProgress(), a = this.appear;
    for (let i = 0; i < 8; i += 2) {
      const dx = s[i] + 0.5 - half, dy = s[i + 1] + 0.5 - half;
      glass.push(
        cx + dx * cos - dy * sin, cy + dx * sin + dy * cos, 1, this.angle,
        piece, l[i >> 1], bright, a, 0, 0.12 * (1 - a), 0, i * 0.11,
      );
    }
  }

  private drawPreviews(game: Game): void {
    const a = this.frame.niches * this.frame.niches;
    if (game.held !== P.None) {
      const used = game.holdUsed;
      this.drawPreview(game.held, -4.35, 2.15, 0.86 * (1 + 0.14 * this.holdPop), used ? 0.30 : 1, a, this.holdPop * 0.4);
    }
    const q = this.queueSlide;
    for (let i = 0; i < game.bag.preview; i++) {
      // The first is a little larger; every piece slides up as one leaves.
      const pos = i + q, scale = 0.86 - 0.12 * Math.min(1, pos);
      const y = 2.15 + (pos <= 1 ? pos * 2.85 : 2.85 + (pos - 1) * 2.55);
      const fade = i === game.bag.preview - 1 ? 1 - q : 1;
      this.drawPreview(game.bag.peek(i), 14.35, y, scale, 1 - 0.07 * i, a * fade, 0);
    }
  }

  private drawPreview(piece: number, cx: number, cy: number, scale: number, bright: number, a: number, flash: number): void {
    const s = SHAPES[piece][0], l = LINKS[piece][0], w = BOX_SIZE[piece] / 2;
    const midY = piece === P.I ? 1.5 : 1;
    for (let i = 0; i < 8; i += 2) {
      this.frame.glass.push(
        cx + (s[i] + 0.5 - w) * scale, cy + (s[i + 1] + 0.5 - midY) * scale, scale, 0,
        piece, l[i >> 1], bright, a, 0, flash, 0, i * 0.11,
      );
    }
  }
}
