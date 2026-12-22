import { COLS, ROWS } from '../../src/core/board';
import { Game, type GameEvent, type Mode } from '../../src/core/game';
import type { Rotation } from '../../src/core/pieces';

/** Paint the bottom rows from text; '.' is empty, anything else is filled. */
export function paint(g: Game, rows: string[]): void {
  g.board.clear();
  rows.forEach((row, i) => {
    const y = ROWS - rows.length + i;
    for (let x = 0; x < COLS; x++) if (row[x] !== '.') g.board.cells[y * COLS + x] = 7;
  });
}

export function put(g: Game, piece: number, rot: Rotation, x: number, y: number): void {
  Object.assign(g, { phase: 'active', piece, rot, x, y, lowestY: y, lockTimer: 0, resets: 0, gravity: 0, lastWasRotation: false });
}

export function make(mode: Mode = 'marathon', seed = 1): Game {
  const g = new Game(mode, seed);
  g.events = [];
  return g;
}

export function run(g: Game, ms: number): void {
  for (let i = 0; i < ms; i++) g.tick();
}

export function find<T extends GameEvent['type']>(g: Game, type: T): Extract<GameEvent, { type: T }> | undefined {
  return g.events.find((e) => e.type === type) as Extract<GameEvent, { type: T }> | undefined;
}
