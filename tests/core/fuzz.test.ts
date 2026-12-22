import { describe, expect, it } from 'vitest';
import { Rng } from '../../src/core/bag';
import { Bot } from '../../src/core/bot';
import { COLS } from '../../src/core/board';
import { Game, type Action, type Mode } from '../../src/core/game';

const ACTIONS: Action[] = ['left', 'right', 'softDrop', 'hardDrop', 'cw', 'ccw', 'flip', 'hold'];
const MODES: Mode[] = ['marathon', 'sprint', 'zen'];
type Entry = [time: number, action: Action, down: boolean];

function check(g: Game, before: number, cells: number): number {
  for (const e of g.events) {
    if (e.type === 'lock') cells += 4;
    else if (e.type === 'clear') cells -= e.lines * COLS;
    else if (e.type === 'zenReset') cells = 0;
  }
  if (g.events.length !== before) g.events = [];
  if (g.phase === 'active' && !g.board.fits(g.piece, g.rot, g.x, g.y)) throw new Error(`overlap at ${g.time}`);
  return cells;
}

/** Mash keys at random. Returns the input log and a fingerprint of the result. */
function mash(seed: number, ms: number): { log: Entry[]; print: string } {
  const mode = MODES[seed % 3];
  const rng = new Rng(seed ^ 0xabcdef);
  const g = new Game(mode, seed, { das: rng.int(200), arr: rng.int(40), softDrop: 10 + rng.int(250) }, 1 + rng.int(20));
  const down = new Set<Action>(), log: Entry[] = [];
  let cells = 0;
  for (let t = 0; t < ms && g.phase !== 'over'; t++) {
    while (rng.next() < 0.03) {
      const a = ACTIONS[rng.int(ACTIONS.length)];
      const isDown = !down.has(a);
      if (isDown) { down.add(a); g.press(a); } else { down.delete(a); g.release(a); }
      log.push([t, a, isDown]);
    }
    g.tick();
    if (g.events.length) {
      cells = check(g, 0, cells);
      if (g.board.count() !== cells) throw new Error(`seed ${seed}: ${g.board.count()} cells, expected ${cells}`);
      if (g.board.fullRows().length) throw new Error(`seed ${seed}: full row left behind`);
    }
  }
  return { log, print: print(g) };
}

const print = (g: Game): string =>
  [g.time, g.score, g.lines, g.level, g.piece, g.x, g.y, g.rot, g.held, g.phase, g.board.cells.join('')].join('|');

function replay(seed: number, ms: number, log: Entry[]): string {
  const rng = new Rng(seed ^ 0xabcdef);
  const g = new Game(MODES[seed % 3], seed, { das: rng.int(200), arr: rng.int(40), softDrop: 10 + rng.int(250) }, 1 + rng.int(20));
  let i = 0;
  for (let t = 0; t < ms && g.phase !== 'over'; t++) {
    while (i < log.length && log[i][0] === t) { const [, a, d] = log[i++]; if (d) g.press(a); else g.release(a); }
    g.tick();
  }
  return print(g);
}

describe('stress', () => {
  it('survives 6000 random games with no overlap, lost cell or stuck row', () => {
    for (let seed = 1; seed <= 6000; seed++) mash(seed, 20_000);
  });

  it('replays 300 games to an identical result', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const { log, print: p } = mash(seed, 20_000);
      expect(replay(seed, 20_000, log)).toBe(p);
    }
  });

  it('plays long competent games in every mode', () => {
    for (const mode of MODES) for (let seed = 1; seed <= 10; seed++) {
      const g = new Game(mode, seed), bot = new Bot(5);
      let cells = 0;
      for (let t = 0; t < 120_000 && g.phase !== 'over'; t++) {
        bot.step(g); g.tick();
        cells = check(g, 0, cells);
      }
      expect(g.board.count()).toBe(cells);
      if (mode === 'sprint') expect(g.overReason).toBe('complete');
      else expect(g.lines).toBeGreaterThan(100);
    }
  });
});
