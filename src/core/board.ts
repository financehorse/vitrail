import { LINKS, LINK_N, LINK_S, SHAPES, type Rotation } from './pieces';

export const COLS = 10;
/** Total rows; the top HIDDEN rows sit above the visible window. */
export const ROWS = 40;
export const VISIBLE = 20;
export const HIDDEN = ROWS - VISIBLE;

export class Board {
  readonly cells = new Uint8Array(COLS * ROWS);
  readonly links = new Uint8Array(COLS * ROWS);

  at(x: number, y: number): number {
    return this.cells[y * COLS + x];
  }

  /** Walls and floor count as solid. Space above the array is open. */
  solid(x: number, y: number): boolean {
    if (x < 0 || x >= COLS || y >= ROWS) return true;
    return y >= 0 && this.cells[y * COLS + x] !== 0;
  }

  fits(piece: number, rot: Rotation, px: number, py: number): boolean {
    const s = SHAPES[piece][rot];
    for (let i = 0; i < 8; i += 2) if (this.solid(px + s[i], py + s[i + 1])) return false;
    return true;
  }

  /** Lowest y the piece can fall to from (px, py). */
  dropY(piece: number, rot: Rotation, px: number, py: number): number {
    while (this.fits(piece, rot, px, py + 1)) py++;
    return py;
  }

  place(piece: number, rot: Rotation, px: number, py: number): void {
    const s = SHAPES[piece][rot], l = LINKS[piece][rot];
    for (let i = 0; i < 8; i += 2) {
      const y = py + s[i + 1];
      if (y < 0) continue;
      const at = y * COLS + px + s[i];
      this.cells[at] = piece;
      this.links[at] = l[i >> 1];
    }
  }

  rowFull(y: number): boolean {
    for (let x = 0, at = y * COLS; x < COLS; x++) if (this.cells[at + x] === 0) return false;
    return true;
  }

  fullRows(): number[] {
    const out: number[] = [];
    for (let y = 0; y < ROWS; y++) if (this.rowFull(y)) out.push(y);
    return out;
  }

  /** Remove the given rows (ascending) and let everything above fall. */
  removeRows(rows: readonly number[]): void {
    if (rows.length === 0) return;
    // A piece cut by a cleared row stops being joined across that cut.
    for (const r of rows) {
      for (let x = 0; x < COLS; x++) {
        if (r > 0) this.links[(r - 1) * COLS + x] &= ~LINK_S;
        if (r < ROWS - 1) this.links[(r + 1) * COLS + x] &= ~LINK_N;
      }
    }
    let write = ROWS - 1;
    for (let read = ROWS - 1; read >= 0; read--) {
      if (rows.includes(read)) continue;
      if (write !== read) {
        this.cells.copyWithin(write * COLS, read * COLS, (read + 1) * COLS);
        this.links.copyWithin(write * COLS, read * COLS, (read + 1) * COLS);
      }
      write--;
    }
    this.cells.fill(0, 0, (write + 1) * COLS);
    this.links.fill(0, 0, (write + 1) * COLS);
  }

  empty(): boolean {
    for (let i = 0; i < this.cells.length; i++) if (this.cells[i] !== 0) return false;
    return true;
  }

  count(): number {
    let n = 0;
    for (let i = 0; i < this.cells.length; i++) if (this.cells[i] !== 0) n++;
    return n;
  }

  /** Row index of the highest occupied cell, or ROWS when empty. */
  top(): number {
    for (let i = 0; i < this.cells.length; i++) if (this.cells[i] !== 0) return Math.floor(i / COLS);
    return ROWS;
  }

  clear(): void {
    this.cells.fill(0);
    this.links.fill(0);
  }
}
