import { Bag } from './bag';
import { Board, COLS, HIDDEN, ROWS } from './board';
import { P, SHAPES, SPAWN_X, kicksFor, type Rotation } from './pieces';
import { msPerRow, scoreLock, type Spin } from './scoring';

export type Action = 'left' | 'right' | 'softDrop' | 'hardDrop' | 'cw' | 'ccw' | 'flip' | 'hold';
export type Mode = 'marathon' | 'sprint' | 'zen';
export type Phase = 'active' | 'entry' | 'over';

/** Player-tunable handling, all in milliseconds except softDrop (rows per second). */
export interface Handling { das: number; arr: number; softDrop: number }
export const DEFAULT_HANDLING: Handling = { das: 150, arr: 28, softDrop: 40 };

export const LOCK_DELAY = 500;
export const MAX_RESETS = 15;
export const SPRINT_LINES = 40;
const SPAWN_Y = HIDDEN - 2;
/** A soft drop at this setting is treated as instant. */
export const SOFT_DROP_INSTANT = 200;

export type GameEvent =
  | { type: 'spawn'; piece: number }
  | { type: 'move'; dir: -1 | 1 }
  | { type: 'wall'; dir: -1 | 1 }
  | { type: 'rotate'; spin: Spin }
  | { type: 'hold'; piece: number }
  | { type: 'land' }
  | { type: 'hardDrop'; piece: number; rot: Rotation; x: number; fromY: number; toY: number }
  | { type: 'lock'; piece: number; rot: Rotation; x: number; y: number; hard: boolean }
  | {
      type: 'clear'; rows: number[]; cells: Uint8Array; links: Uint8Array; lines: number; spin: Spin;
      combo: number; backToBack: boolean; perfect: boolean; points: number;
    }
  | { type: 'spin'; spin: Spin; points: number }
  | { type: 'levelUp'; level: number }
  | { type: 'zenReset'; cells: Uint8Array; links: Uint8Array }
  | { type: 'gameOver'; reason: 'topOut' | 'complete' };

export interface Stats {
  pieces: number; quads: number; spins: number; maxCombo: number; perfects: number;
}

/**
 * The whole game, with no clock, drawing or audio. Call `press`/`release` for
 * input and `tick` once per simulated millisecond. The same seed and the same
 * calls always produce the same game.
 */
export class Game {
  readonly board = new Board();
  readonly bag: Bag;
  readonly stats: Stats = { pieces: 0, quads: 0, spins: 0, maxCombo: 0, perfects: 0 };
  /** Drained by the app every frame. */
  events: GameEvent[] = [];

  phase: Phase = 'entry';
  overReason: 'topOut' | 'complete' | null = null;
  /** Simulated milliseconds since the start. */
  time = 0;
  score = 0;
  lines = 0;
  level: number;
  combo = -1;
  backToBack = false;

  piece: number = P.None;
  rot: Rotation = 0;
  x = 0;
  y = 0;
  held: number = P.None;
  holdUsed = false;

  private readonly entryDelay: number;
  private readonly clearDelay: number;
  private entryTimer = 0;
  private bufferedRotation: 0 | 1 | 2 | 3 = 0;
  private bufferedHold = false;

  private gravity = 0;
  private lockTimer = 0;
  private resets = 0;
  private lowestY = 0;
  private lastWasRotation = false;
  private lastKick = 0;

  private leftHeld = false;
  private rightHeld = false;
  private softHeld = false;
  private dir: -1 | 0 | 1 = 0;
  private dasTimer = 0;
  private arrTimer = 0;

  constructor(
    readonly mode: Mode, seed: number, readonly handling: Handling = DEFAULT_HANDLING,
    readonly startLevel = 1,
  ) {
    this.bag = new Bag(seed);
    this.level = mode === 'marathon' ? startLevel : 1;
    // Sprint is a race, so it has no delay between pieces.
    this.entryDelay = mode === 'sprint' ? 0 : 30;
    this.clearDelay = mode === 'sprint' ? 0 : 130;
    this.spawnNext();
  }

  // ---- input -------------------------------------------------------------

  press(a: Action): void {
    if (this.phase === 'over') return;
    const active = this.phase === 'active';
    switch (a) {
      case 'left': this.leftHeld = true; this.startShift(-1); break;
      case 'right': this.rightHeld = true; this.startShift(1); break;
      case 'softDrop': this.softHeld = true; this.gravity = 1; break; // first row falls at once
      case 'hardDrop': if (active) this.hardDrop(); break;
      case 'cw': if (active) this.rotate(1); else this.bufferedRotation = 1; break;
      case 'ccw': if (active) this.rotate(3); else this.bufferedRotation = 3; break;
      case 'flip': if (active) this.rotate(2); else this.bufferedRotation = 2; break;
      case 'hold': if (active) this.hold(); else this.bufferedHold = true; break;
    }
  }

  release(a: Action): void {
    if (a === 'left') { this.leftHeld = false; this.endShift(-1); }
    else if (a === 'right') { this.rightHeld = false; this.endShift(1); }
    else if (a === 'softDrop') this.softHeld = false;
  }

  releaseAll(): void {
    this.leftHeld = this.rightHeld = this.softHeld = false;
    this.dir = 0;
  }

  get softDropping(): boolean { return this.softHeld; }

  private startShift(dir: -1 | 1): void {
    this.dir = dir;
    this.dasTimer = 0;
    this.arrTimer = 0;
    if (this.phase === 'active' && !this.shift(dir)) this.events.push({ type: 'wall', dir });
  }

  /** The most recent direction wins; letting it go hands over to the other if still held. */
  private endShift(dir: -1 | 1): void {
    if (this.dir !== dir) return;
    const other = dir === -1 ? this.rightHeld : this.leftHeld;
    if (other) this.startShift(dir === -1 ? 1 : -1);
    else this.dir = 0;
  }

  // ---- simulation --------------------------------------------------------

  /** Advance one millisecond. */
  tick(): void {
    if (this.phase === 'over') return;
    this.time++;
    if (this.dir !== 0 && this.dasTimer < this.handling.das) this.dasTimer++;
    if (this.phase === 'entry') {
      if (--this.entryTimer <= 0) this.spawnNext();
      return;
    }
    this.autoShift();
    this.fall();
  }

  private autoShift(): void {
    if (this.dir === 0 || this.dasTimer < this.handling.das) return;
    if (this.handling.arr <= 0) {
      while (this.shift(this.dir)) { /* slide to the wall */ }
      return;
    }
    if (this.arrTimer > 0) { this.arrTimer--; return; }
    if (this.shift(this.dir)) this.arrTimer = this.handling.arr - 1;
  }

  private grounded(): boolean {
    return !this.board.fits(this.piece, this.rot, this.x, this.y + 1);
  }

  private fall(): void {
    if (this.grounded()) {
      this.gravity = 0;
      if (++this.lockTimer >= LOCK_DELAY) this.lock(false);
      return;
    }
    let perMs = 1 / msPerRow(this.mode === 'marathon' ? this.level : 1);
    let soft = false;
    if (this.softHeld) {
      const s = this.handling.softDrop >= SOFT_DROP_INSTANT ? ROWS : this.handling.softDrop / 1000;
      if (s > perMs) { perMs = s; soft = true; }
    }
    this.gravity += perMs;
    while (this.gravity >= 1) {
      this.gravity -= 1;
      if (!this.board.fits(this.piece, this.rot, this.x, this.y + 1)) { this.gravity = 0; break; }
      this.stepDown();
      if (soft) this.score += 1;
    }
  }

  private stepDown(): void {
    this.y++;
    this.lastWasRotation = false;
    if (this.y > this.lowestY) {
      this.lowestY = this.y;
      this.resets = 0;
      this.lockTimer = 0;
    }
    if (this.grounded()) this.events.push({ type: 'land' });
  }

  private shift(dir: -1 | 1): boolean {
    if (!this.board.fits(this.piece, this.rot, this.x + dir, this.y)) return false;
    const wasGrounded = this.grounded();
    this.x += dir;
    this.lastWasRotation = false;
    this.resetLock(wasGrounded);
    this.events.push({ type: 'move', dir });
    return true;
  }

  private rotate(by: 1 | 2 | 3): boolean {
    const to = ((this.rot + by) & 3) as Rotation;
    const kicks = kicksFor(this.piece, this.rot, to);
    for (let i = 0; i < kicks.length; i++) {
      const nx = this.x + kicks[i][0], ny = this.y - kicks[i][1];
      if (!this.board.fits(this.piece, to, nx, ny)) continue;
      const wasGrounded = this.grounded();
      this.x = nx; this.y = ny; this.rot = to;
      this.lastWasRotation = true;
      this.lastKick = i;
      this.resetLock(wasGrounded);
      if (this.y > this.lowestY) { this.lowestY = this.y; this.resets = 0; this.lockTimer = 0; }
      this.events.push({ type: 'rotate', spin: this.detectSpin() });
      return true;
    }
    return false;
  }

  /** A successful move restarts the lock delay, up to MAX_RESETS times per row reached. */
  private resetLock(wasGrounded: boolean): void {
    if (!wasGrounded && this.lockTimer === 0) return;
    if (this.resets >= MAX_RESETS) return;
    this.resets++;
    this.lockTimer = 0;
  }

  private hardDrop(): void {
    const fromY = this.y;
    const toY = this.board.dropY(this.piece, this.rot, this.x, this.y);
    if (toY !== fromY) this.lastWasRotation = false;
    this.y = toY;
    this.score += 2 * (toY - fromY);
    this.events.push({ type: 'hardDrop', piece: this.piece, rot: this.rot, x: this.x, fromY, toY });
    this.lock(true);
  }

  private hold(): boolean {
    if (this.holdUsed) return false;
    const incoming = this.held;
    this.held = this.piece;
    this.events.push({ type: 'hold', piece: this.held });
    this.spawn(incoming === P.None ? this.bag.next() : incoming);
    this.holdUsed = true;
    return true;
  }

  /** Three-corner rule. Two filled corners on the pointing side make it a full T-spin. */
  private detectSpin(): Spin {
    if (this.piece !== P.T || !this.lastWasRotation) return 'none';
    const b = this.board, x = this.x, y = this.y;
    const nw = b.solid(x, y), ne = b.solid(x + 2, y), se = b.solid(x + 2, y + 2), sw = b.solid(x, y + 2);
    if (+nw + +ne + +se + +sw < 3) return 'none';
    const front = [nw && ne, ne && se, se && sw, sw && nw][this.rot];
    return front || this.lastKick === 4 ? 'full' : 'mini';
  }

  private lock(hard: boolean): void {
    const { board, piece, rot, x, y } = this;
    const spin = this.detectSpin();
    board.place(piece, rot, x, y);
    this.stats.pieces++;
    this.piece = P.None;
    this.events.push({ type: 'lock', piece, rot, x, y, hard });

    const rows = board.fullRows();
    const lines = rows.length;
    if (lines === 0) {
      this.combo = -1;
      if (spin !== 'none') {
        this.stats.spins++;
        const { points } = scoreLock(0, spin, this.level, 0, false, false);
        this.score += points;
        this.events.push({ type: 'spin', spin, points });
      }
      if (this.whollyHidden(piece, rot, y)) { this.topOut(); return; }
    } else {
      this.clearRows(rows, spin);
      if (this.isOver()) return;
    }
    this.phase = 'entry';
    this.entryTimer = this.entryDelay + (lines > 0 ? this.clearDelay : 0);
    if (this.entryTimer <= 0) this.spawnNext();
  }

  private isOver(): boolean { return this.phase === 'over'; }

  private clearRows(rows: number[], spin: Spin): void {
    const lines = rows.length;
    const cells = new Uint8Array(lines * COLS), links = new Uint8Array(lines * COLS);
    rows.forEach((r, i) => {
      cells.set(this.board.cells.subarray(r * COLS, (r + 1) * COLS), i * COLS);
      links.set(this.board.links.subarray(r * COLS, (r + 1) * COLS), i * COLS);
    });
    this.board.removeRows(rows);
    const perfect = this.board.empty();
    this.combo++;
    const s = scoreLock(lines, spin, this.level, this.combo, this.backToBack, perfect);
    this.backToBack = s.difficult;
    this.score += s.points;
    this.lines += lines;
    if (lines === 4) this.stats.quads++;
    if (spin !== 'none') this.stats.spins++;
    if (perfect) this.stats.perfects++;
    this.stats.maxCombo = Math.max(this.stats.maxCombo, this.combo);
    this.events.push({
      type: 'clear', rows, cells, links, lines, spin, combo: this.combo,
      backToBack: s.backToBack, perfect, points: s.points,
    });

    if (this.mode === 'sprint' && this.lines >= SPRINT_LINES) { this.finish('complete'); return; }
    if (this.mode === 'marathon') {
      const level = Math.max(this.startLevel, Math.floor(this.lines / 10) + 1);
      if (level > this.level) {
        this.level = level;
        this.events.push({ type: 'levelUp', level });
      }
    }
  }

  private whollyHidden(piece: number, rot: Rotation, y: number): boolean {
    const s = SHAPES[piece][rot];
    for (let i = 1; i < 8; i += 2) if (y + s[i] >= HIDDEN) return false;
    return true;
  }

  private spawnNext(): void {
    this.holdUsed = false;
    let piece = this.bag.next();
    if (this.bufferedHold) {
      // An early hold swaps the piece before it ever appears.
      const incoming = this.held;
      this.held = piece;
      piece = incoming === P.None ? this.bag.next() : incoming;
      this.events.push({ type: 'hold', piece: this.held });
      this.spawn(piece);
      this.holdUsed = true;
    } else {
      this.spawn(piece);
    }
    const r = this.bufferedRotation;
    this.bufferedHold = false;
    this.bufferedRotation = 0;
    if (r !== 0 && !this.isOver()) this.rotate(r);
  }

  private spawn(piece: number): void {
    this.piece = piece;
    this.rot = 0;
    this.x = SPAWN_X[piece];
    this.y = SPAWN_Y;
    this.gravity = 0;
    this.lockTimer = 0;
    this.resets = 0;
    this.lastWasRotation = false;
    if (!this.board.fits(piece, 0, this.x, this.y)) {
      if (this.mode !== 'zen') { this.topOut(); return; }
      this.zenReset();
    }
    this.phase = 'active';
    this.lowestY = this.y;
    this.events.push({ type: 'spawn', piece });
    // Enter the visible window at once when there is room.
    if (!this.grounded()) { this.y++; this.lowestY = this.y; }
  }

  private topOut(): void {
    if (this.mode === 'zen') {
      this.zenReset();
      this.phase = 'entry';
      this.entryTimer = this.entryDelay + this.clearDelay;
    } else {
      this.finish('topOut');
    }
  }

  private zenReset(): void {
    this.events.push({ type: 'zenReset', cells: this.board.cells.slice(), links: this.board.links.slice() });
    this.board.clear();
    this.combo = -1;
    this.backToBack = false;
  }

  private finish(reason: 'topOut' | 'complete'): void {
    this.phase = 'over';
    this.overReason = reason;
    this.releaseAll();
    this.events.push({ type: 'gameOver', reason });
  }

  // ---- read-only helpers for drawing --------------------------------------

  ghostY(): number {
    return this.phase === 'active' ? this.board.dropY(this.piece, this.rot, this.x, this.y) : this.y;
  }

  /** 0 when free or freshly landed, rising to 1 at the moment it locks. */
  lockProgress(): number {
    return this.phase === 'active' ? Math.min(1, this.lockTimer / LOCK_DELAY) : 0;
  }
}
