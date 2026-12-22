import { describe, expect, it } from 'vitest';
import { Bag } from '../../src/core/bag';
import { Board, COLS, HIDDEN, ROWS } from '../../src/core/board';
import { Game, LOCK_DELAY, MAX_RESETS } from '../../src/core/game';
import { LINK_N, LINK_S, P, SHAPES, kicksFor, type Rotation } from '../../src/core/pieces';
import { msPerRow, scoreLock } from '../../src/core/scoring';
import { find, make, paint, put, run } from './helpers';

const cellsOf = (p: number, r: number): string => {
  const s = SHAPES[p][r], out: string[] = [];
  for (let i = 0; i < 8; i += 2) out.push(`${s[i]},${s[i + 1]}`);
  return out.sort().join(' ');
};

describe('pieces', () => {
  it('matches the published SRS orientations', () => {
    expect(cellsOf(P.T, 1)).toBe('1,0 1,1 1,2 2,1');
    expect(cellsOf(P.T, 2)).toBe('0,1 1,1 1,2 2,1');
    expect(cellsOf(P.T, 3)).toBe('0,1 1,0 1,1 1,2');
    expect(cellsOf(P.I, 1)).toBe('2,0 2,1 2,2 2,3');
    expect(cellsOf(P.I, 2)).toBe('0,2 1,2 2,2 3,2');
    expect(cellsOf(P.I, 3)).toBe('1,0 1,1 1,2 1,3');
    expect(cellsOf(P.S, 1)).toBe('1,0 1,1 2,1 2,2');
    expect(cellsOf(P.Z, 1)).toBe('1,1 1,2 2,0 2,1');
    expect(cellsOf(P.J, 1)).toBe('1,0 1,1 1,2 2,0');
    expect(cellsOf(P.L, 1)).toBe('1,0 1,1 1,2 2,2');
    for (let r = 0; r < 4; r++) expect(cellsOf(P.O, r)).toBe('0,0 0,1 1,0 1,1');
  });

  it('has a kick list for every quarter and half turn, and quarter kicks reverse exactly', () => {
    for (let p = 1; p <= 7; p++) for (let from = 0; from < 4; from++) for (const by of [1, 2, 3]) {
      const to = ((from + by) & 3) as Rotation;
      const k = kicksFor(p, from as Rotation, to);
      expect(k[0]).toEqual([0, 0]);
      if (by !== 2 && p !== P.O) {
        const back = kicksFor(p, to, from as Rotation);
        expect(k).toHaveLength(5);
        k.forEach(([x, y], i) => { expect(back[i][0] + x).toBe(0); expect(back[i][1] + y).toBe(0); });
      }
    }
  });
});

describe('every kick is reachable', () => {
  // For each transition and kick index, block exactly what the earlier kicks need.
  it('uses the first kick that fits, for all quarter turns', () => {
    let reached = 0;
    for (let p = 1; p <= 7; p++) {
      if (p === P.O) continue;
      for (let from = 0; from < 4; from++) for (const act of ['cw', 'ccw'] as const) {
        const to = ((from + (act === 'cw' ? 1 : 3)) & 3) as Rotation;
        const kicks = kicksFor(p, from as Rotation, to);
        for (let want = 0; want < 5; want++) {
          const g = make();
          g.board.clear();
          const X = 3, Y = 28;
          const cells = (r: number, x: number, y: number): number[] => {
            const s = SHAPES[p][r], o: number[] = [];
            for (let i = 0; i < 8; i += 2) o.push((y + s[i + 1]) * COLS + x + s[i]);
            return o;
          };
          const keep = new Set([...cells(from, X, Y), ...cells(to, X + kicks[want][0], Y - kicks[want][1])]);
          for (let i = 0; i < want; i++) {
            const c = cells(to, X + kicks[i][0], Y - kicks[i][1]).find((q) => !keep.has(q));
            if (c !== undefined) g.board.cells[c] = 1;
          }
          const first = kicks.findIndex(([dx, dy]) => g.board.fits(p, to, X + dx, Y - dy));
          put(g, p, from as Rotation, X, Y);
          g.press(act);
          expect([g.rot, g.x, g.y]).toEqual([to, X + kicks[first][0], Y - kicks[first][1]]);
          if (first === want) reached++;
        }
      }
    }
    // Four T kicks (0>1 #4, 0>3 #4, 2>3 #3, 2>1 #3) can never be reached in SRS: the
    // cells they need free, plus the piece itself, always leave room for kick #1.
    expect(reached).toBe(6 * 8 * 5 - 4);
  });

  it('refuses a rotation with no room and leaves the piece alone', () => {
    const g = make();
    g.board.cells.fill(1);
    const s = SHAPES[P.T][0];
    for (let i = 0; i < 8; i += 2) g.board.cells[(30 + s[i + 1]) * COLS + 3 + s[i]] = 0;
    put(g, P.T, 0, 3, 30);
    g.press('cw'); g.press('ccw');
    expect([g.rot, g.x, g.y]).toEqual([0, 3, 30]);
  });
});

describe('bag', () => {
  it('deals each piece once per seven and is repeatable', () => {
    for (let seed = 0; seed < 200; seed++) {
      const a = new Bag(seed), b = new Bag(seed);
      for (let k = 0; k < 10; k++) {
        const seven = Array.from({ length: 7 }, () => a.next());
        expect([...seven].sort()).toEqual([1, 2, 3, 4, 5, 6, 7]);
        expect(Array.from({ length: 7 }, () => b.next())).toEqual(seven);
      }
      for (let i = 0; i < 5; i++) expect(a.peek(i)).toBeGreaterThan(0);
    }
  });
});

describe('movement and auto-repeat', () => {
  it('moves once on press, then repeats after the delay at the set rate', () => {
    const g = make();
    put(g, P.O, 0, 8, 22);
    g.press('left');
    expect(g.x).toBe(7);
    run(g, 149); expect(g.x).toBe(7);
    run(g, 1); expect(g.x).toBe(6);
    run(g, 27); expect(g.x).toBe(6);
    run(g, 1); expect(g.x).toBe(5);
    g.release('left');
    run(g, 200); expect(g.x).toBe(5);
  });

  it('lets the latest direction win and hands back when it is released', () => {
    const g = make();
    put(g, P.O, 0, 4, 22);
    g.press('left'); g.press('right');
    expect(g.x).toBe(4);
    g.release('right');
    expect(g.x).toBe(3);
    g.releaseAll();
    run(g, 400);
    expect(g.x).toBe(3);
  });

  it('slides to the wall at once when the repeat rate is zero', () => {
    const g = new Game('marathon', 1, { das: 50, arr: 0, softDrop: 40 });
    put(g, P.O, 0, 4, 22);
    g.press('right'); run(g, 50);
    expect(g.x).toBe(8);
  });

  it('hard drop lands on the stack and pays two points a row', () => {
    const g = make();
    put(g, P.O, 0, 4, 20);
    g.press('hardDrop');
    expect(g.board.at(4, ROWS - 1)).toBe(P.O);
    expect(g.score).toBe(2 * 18);
  });

  it('soft drop pays one point a row and does not lock on contact', () => {
    const g = make();
    put(g, P.O, 0, 4, 30);
    g.press('softDrop'); run(g, 300);
    expect(g.y).toBe(38);
    expect(g.score).toBe(8);
    expect(g.phase).toBe('active');
  });
});

describe('lock delay', () => {
  it('locks after exactly the delay on the ground', () => {
    const g = make();
    put(g, P.O, 0, 4, 38);
    run(g, LOCK_DELAY - 1); expect(find(g, 'lock')).toBeUndefined();
    run(g, 1); expect(find(g, 'lock')).toBeDefined();
  });

  it('extends on movement but only a limited number of times', () => {
    const g = make();
    put(g, P.O, 0, 4, 38);
    let moves = 0;
    while (!find(g, 'lock') && moves < 100) {
      run(g, 400);
      if (find(g, 'lock')) break;
      const a = moves % 2 ? 'left' : 'right';
      g.press(a); g.release(a);
      moves++;
    }
    expect(moves).toBe(MAX_RESETS + 1);
  });
});

describe('hold and early input', () => {
  it('swaps once per piece', () => {
    const g = make();
    const first = g.piece, next = g.bag.peek(0);
    g.press('hold');
    expect([g.held, g.piece]).toEqual([first, next]);
    g.press('hold');
    expect([g.held, g.piece]).toEqual([first, next]);
    g.press('hardDrop'); run(g, 60);
    const p = g.piece;
    g.press('hold');
    expect([g.held, g.piece]).toEqual([p, first]);
  });

  it('applies a rotation and a hold pressed between pieces', () => {
    const g = make();
    g.press('hardDrop');
    expect(g.phase).toBe('entry');
    const next = g.bag.peek(0);
    g.press('hold'); g.press('cw'); g.release('cw');
    run(g, 60);
    expect(g.held).toBe(next);
    expect(g.rot).toBe(1);
    expect(g.holdUsed).toBe(true);
  });
});

describe('clearing', () => {
  it('removes separated rows, keeps the rest in order and cuts the joins', () => {
    const b = new Board();
    for (let x = 0; x < COLS; x++) for (const y of [36, 38]) b.cells[y * COLS + x] = 1;
    b.cells[35 * COLS + 2] = 2; b.cells[37 * COLS + 3] = 3; b.cells[39 * COLS + 4] = 4;
    for (const [x, y] of [[2, 35], [3, 37], [4, 39]]) b.links[y * COLS + x] = LINK_N | LINK_S;
    b.removeRows(b.fullRows());
    expect([b.at(2, 37), b.at(3, 38), b.at(4, 39)]).toEqual([2, 3, 4]);
    expect(b.count()).toBe(3);
    expect(b.links[37 * COLS + 2]).toBe(LINK_N);
    expect(b.links[38 * COLS + 3]).toBe(0);
    expect(b.links[39 * COLS + 4]).toBe(LINK_S);
  });

  it('scores a quad, then a back-to-back quad with combo', () => {
    const g = make();
    const well = '#########.';
    paint(g, ['#.........', ...Array(8).fill(well)]);
    put(g, P.I, 1, 7, 28);
    g.press('hardDrop');
    let c = find(g, 'clear')!;
    expect([c.lines, c.points, c.backToBack, c.combo]).toEqual([4, 800, false, 0]);
    g.events = [];
    put(g, P.I, 1, 7, 28);
    g.press('hardDrop');
    c = find(g, 'clear')!;
    expect([c.lines, c.points, c.backToBack, c.combo]).toEqual([4, 1250, true, 1]);
  });

  it('awards a perfect clear', () => {
    const g = make();
    paint(g, ['####..####', '####..####']);
    put(g, P.O, 0, 4, 30);
    g.press('hardDrop');
    const c = find(g, 'clear')!;
    expect([c.perfect, c.points]).toEqual([true, 300 + 1200]);
  });

  it('levels up every ten lines', () => {
    const g = make();
    for (let i = 0; i < 5; i++) {
      paint(g, ['#.........', '####..####', '####..####']);
      put(g, P.O, 0, 4, 30);
      g.press('hardDrop');
    }
    expect([g.lines, g.level]).toEqual([10, 2]);
    expect(find(g, 'levelUp')).toEqual({ type: 'levelUp', level: 2 });
  });
});

describe('T-spins', () => {
  it('detects a T-spin double', () => {
    const g = make();
    paint(g, ['##........', '#...######', '##.#######']);
    put(g, P.T, 3, 1, 37);
    expect(g.board.fits(P.T, 3, 1, 37)).toBe(true);
    g.press('ccw');
    expect([g.rot, g.x, g.y]).toEqual([2, 1, 37]);
    g.press('hardDrop');
    const c = find(g, 'clear')!;
    // Overhang on one side only plus both lower corners: three corners, both front ones.
    expect([c.lines, c.spin, c.points]).toEqual([2, 'full', 1200]);
  });

  it('calls it mini when only one front corner is filled', () => {
    const g = make();
    paint(g, ['#.........', '..........', '#.#.......'].map((r) => r));
    // Nose up, resting between corners: three corners with only one in front.
    put(g, P.T, 1, 0, 37);
    g.press('ccw');
    expect(g.rot).toBe(0);
    const r = g.events.find((e) => e.type === 'rotate');
    expect(r).toEqual({ type: 'rotate', spin: 'mini' });
  });

  it('does not count a T that was only moved into place', () => {
    const g = make();
    paint(g, ['##........', '#...######', '##.#######']);
    put(g, P.T, 2, 1, 37);
    g.press('hardDrop');
    expect(find(g, 'clear')!.spin).toBe('none');
  });
});

describe('scoring table', () => {
  it('matches the published values', () => {
    expect([1, 2, 3, 4].map((n) => scoreLock(n, 'none', 1, 0, false, false).points)).toEqual([100, 300, 500, 800]);
    expect([0, 1, 2, 3].map((n) => scoreLock(n, 'full', 2, 0, false, false).points)).toEqual([800, 1600, 2400, 3200]);
    expect([0, 1, 2].map((n) => scoreLock(n, 'mini', 1, 0, false, false).points)).toEqual([100, 200, 400]);
    expect(scoreLock(2, 'full', 1, 0, true, false).points).toBe(1800);
    expect(scoreLock(4, 'none', 1, 0, true, true).points).toBe(1200 + 3200);
    expect(scoreLock(1, 'none', 3, 4, true, false)).toEqual({ points: 300 + 600, difficult: false, backToBack: false });
  });
  it('gets faster every level', () => {
    expect(msPerRow(1)).toBe(1000);
    for (let l = 2; l <= 20; l++) expect(msPerRow(l)).toBeLessThan(msPerRow(l - 1));
  });
});

describe('endings', () => {
  it('ends when a new piece has no room', () => {
    const g = make();
    for (let i = 0; i < 60 && g.phase !== 'over'; i++) { g.press('hardDrop'); run(g, 200); }
    expect([g.phase, g.overReason]).toEqual(['over', 'topOut']);
    const { time, score } = g;
    g.press('hardDrop'); g.press('left'); run(g, 100);
    expect([g.time, g.score]).toEqual([time, score]);
  });

  it('never ends in zen: the window clears and play goes on', () => {
    const g = make('zen');
    let resets = 0;
    for (let i = 0; i < 300; i++) {
      g.press('hardDrop'); run(g, 200);
      resets += g.events.filter((e) => e.type === 'zenReset').length;
      g.events = [];
    }
    expect(resets).toBeGreaterThan(5);
    expect(g.phase).not.toBe('over');
  });

  it('finishes a sprint at forty lines with no delay between pieces', () => {
    const g = make('sprint');
    for (let i = 0; i < 10; i++) {
      paint(g, ['#.........', ...Array(4).fill('#########.')]);
      put(g, P.I, 1, 7, 28);
      g.press('hardDrop');
      if (i < 9) expect(g.phase).toBe('active');
    }
    expect([g.lines, g.overReason]).toEqual([40, 'complete']);
  });

  it('spawns in the two rows above the window, then steps in', () => {
    const g = make();
    expect(g.y).toBe(HIDDEN - 1);
  });
});
