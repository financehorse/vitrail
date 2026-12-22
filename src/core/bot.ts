import { COLS, ROWS, type Board } from './board';
import { P, SHAPES, type Rotation } from './pieces';
import type { Action, Game } from './game';

/**
 * A simple one-piece-lookahead player. It drives the title-screen demo and the
 * automated tests through the same press/release calls a person uses.
 */
export class Bot {
  private target: { rot: Rotation; x: number } | null = null;
  private wait = 0;
  private forPiece = -1;
  private readonly heights = new Int32Array(COLS);
  private readonly scratch = new Uint8Array(COLS * ROWS);

  /** `delay` is the simulated time between its key presses, in ms. */
  constructor(private readonly delay = 90) {}

  /** Call once per tick, before `game.tick()`. Returns the key it pressed, if any. */
  step(game: Game): Action | null {
    if (game.phase !== 'active') return null;
    if (game.stats.pieces !== this.forPiece) {
      this.forPiece = game.stats.pieces;
      this.target = this.choose(game);
      this.wait = this.delay;
    }
    if (this.wait-- > 0 || !this.target) return null;
    this.wait = this.delay;
    const t = this.target;
    let a: Action;
    if (game.rot !== t.rot) a = ((t.rot - game.rot) & 3) === 3 ? 'ccw' : 'cw';
    else if (game.x !== t.x) a = game.x < t.x ? 'right' : 'left';
    else a = 'hardDrop';
    const { x, rot } = game;
    game.press(a);
    game.release(a);
    // Blocked on the way there: drop where it is rather than press forever.
    if (a !== 'hardDrop' && game.x === x && game.rot === rot) game.press('hardDrop');
    return a;
  }

  private choose(game: Game): { rot: Rotation; x: number } {
    let best = { rot: game.rot, x: game.x }, bestScore = -Infinity;
    const rots = game.piece === P.O ? 1 : 4;
    for (let r = 0; r < rots; r++) {
      const rot = r as Rotation;
      for (let x = -2; x < COLS; x++) {
        if (!game.board.fits(game.piece, rot, x, game.y)) continue;
        const y = game.board.dropY(game.piece, rot, x, game.y);
        const s = this.evaluate(game.board, game.piece, rot, x, y);
        if (s > bestScore) { bestScore = s; best = { rot, x }; }
      }
    }
    return best;
  }

  private evaluate(board: Board, piece: number, rot: Rotation, px: number, py: number): number {
    const c = this.scratch;
    c.set(board.cells);
    const s = SHAPES[piece][rot];
    for (let i = 0; i < 8; i += 2) c[(py + s[i + 1]) * COLS + px + s[i]] = piece;
    let lines = 0;
    const h = this.heights.fill(0);
    let holes = 0;
    for (let y = 0; y < ROWS; y++) {
      let n = 0;
      for (let x = 0; x < COLS; x++) if (c[y * COLS + x]) n++;
      if (n === COLS) { lines++; continue; }
      for (let x = 0; x < COLS; x++) {
        if (c[y * COLS + x]) { if (h[x] === 0) h[x] = ROWS - y; }
        else if (h[x] > 0) holes++;
      }
    }
    let total = 0, bump = 0;
    for (let x = 0; x < COLS; x++) {
      total += h[x];
      if (x > 0) bump += Math.abs(h[x] - h[x - 1]);
    }
    return -0.51 * total + 0.76 * lines - 0.9 * holes - 0.18 * bump;
  }
}
