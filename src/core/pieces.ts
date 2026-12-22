/** Piece ids double as board cell values; 0 is an empty cell. */
export const enum P { None = 0, I = 1, O = 2, T = 3, S = 4, Z = 5, J = 6, L = 7 }
export const PIECE_COUNT = 7;

/** 0 = spawn, 1 = clockwise, 2 = half turn, 3 = counter-clockwise. */
export type Rotation = 0 | 1 | 2 | 3;

/** Which neighbours belong to the same piece. Used only for drawing joined glass. */
export const LINK_N = 1, LINK_E = 2, LINK_S = 4, LINK_W = 8;

const SPAWN_SHAPES: Record<number, { size: number; cells: [number, number][] }> = {
  [P.I]: { size: 4, cells: [[0, 1], [1, 1], [2, 1], [3, 1]] },
  [P.O]: { size: 2, cells: [[0, 0], [1, 0], [0, 1], [1, 1]] },
  [P.T]: { size: 3, cells: [[1, 0], [0, 1], [1, 1], [2, 1]] },
  [P.S]: { size: 3, cells: [[1, 0], [2, 0], [0, 1], [1, 1]] },
  [P.Z]: { size: 3, cells: [[0, 0], [1, 0], [1, 1], [2, 1]] },
  [P.J]: { size: 3, cells: [[0, 0], [0, 1], [1, 1], [2, 1]] },
  [P.L]: { size: 3, cells: [[2, 0], [0, 1], [1, 1], [2, 1]] },
};

/** SHAPES[piece][rotation] = flat [x0, y0, x1, y1, ...]; y points down. */
export const SHAPES: readonly (readonly (readonly number[])[])[] = buildShapes();
/** LINKS[piece][rotation][cellIndex] = LINK_* mask, same cell order as SHAPES. */
export const LINKS: readonly (readonly (readonly number[])[])[] = SHAPES.map((rots) => rots.map(linksOf));
export const BOX_SIZE: readonly number[] = [0, 4, 2, 3, 3, 3, 3, 3];
export const SPAWN_X: readonly number[] = [0, 3, 4, 3, 3, 3, 3, 3];

function buildShapes(): number[][][] {
  const out: number[][][] = [[[], [], [], []]];
  for (let p = 1; p <= PIECE_COUNT; p++) {
    const { size, cells } = SPAWN_SHAPES[p];
    let cur = cells;
    const rots: number[][] = [];
    for (let r = 0; r < 4; r++) {
      rots.push(cur.flat());
      cur = cur.map(([x, y]) => [size - 1 - y, x] as [number, number]);
    }
    out.push(rots);
  }
  return out;
}

function linksOf(shape: readonly number[]): number[] {
  const has = (x: number, y: number): boolean => {
    for (let i = 0; i < shape.length; i += 2) if (shape[i] === x && shape[i + 1] === y) return true;
    return false;
  };
  const out: number[] = [];
  for (let i = 0; i < shape.length; i += 2) {
    const x = shape[i], y = shape[i + 1];
    out.push(
      (has(x, y - 1) ? LINK_N : 0) | (has(x + 1, y) ? LINK_E : 0) |
      (has(x, y + 1) ? LINK_S : 0) | (has(x - 1, y) ? LINK_W : 0),
    );
  }
  return out;
}

// SRS wall kicks, as published: [dx, dy] pairs with y pointing UP. Keyed by from * 4 + to.
type Kicks = readonly (readonly [number, number])[];
const JLSTZ: Record<number, Kicks> = {
  [0 * 4 + 1]: [[0, 0], [-1, 0], [-1, 1], [0, -2], [-1, -2]],
  [1 * 4 + 0]: [[0, 0], [1, 0], [1, -1], [0, 2], [1, 2]],
  [1 * 4 + 2]: [[0, 0], [1, 0], [1, -1], [0, 2], [1, 2]],
  [2 * 4 + 1]: [[0, 0], [-1, 0], [-1, 1], [0, -2], [-1, -2]],
  [2 * 4 + 3]: [[0, 0], [1, 0], [1, 1], [0, -2], [1, -2]],
  [3 * 4 + 2]: [[0, 0], [-1, 0], [-1, -1], [0, 2], [-1, 2]],
  [3 * 4 + 0]: [[0, 0], [-1, 0], [-1, -1], [0, 2], [-1, 2]],
  [0 * 4 + 3]: [[0, 0], [1, 0], [1, 1], [0, -2], [1, -2]],
};
const I_KICKS: Record<number, Kicks> = {
  [0 * 4 + 1]: [[0, 0], [-2, 0], [1, 0], [-2, -1], [1, 2]],
  [1 * 4 + 0]: [[0, 0], [2, 0], [-1, 0], [2, 1], [-1, -2]],
  [1 * 4 + 2]: [[0, 0], [-1, 0], [2, 0], [-1, 2], [2, -1]],
  [2 * 4 + 1]: [[0, 0], [1, 0], [-2, 0], [1, -2], [-2, 1]],
  [2 * 4 + 3]: [[0, 0], [2, 0], [-1, 0], [2, 1], [-1, -2]],
  [3 * 4 + 2]: [[0, 0], [-2, 0], [1, 0], [-2, -1], [1, 2]],
  [3 * 4 + 0]: [[0, 0], [1, 0], [-2, 0], [1, -2], [-2, 1]],
  [0 * 4 + 3]: [[0, 0], [-1, 0], [2, 0], [-1, 2], [2, -1]],
};
const HALF: Record<number, Kicks> = {
  [0 * 4 + 2]: [[0, 0], [0, 1], [1, 1], [-1, 1], [1, 0], [-1, 0]],
  [2 * 4 + 0]: [[0, 0], [0, -1], [-1, -1], [1, -1], [-1, 0], [1, 0]],
  [1 * 4 + 3]: [[0, 0], [1, 0], [1, 2], [1, 1], [0, 2], [0, 1]],
  [3 * 4 + 1]: [[0, 0], [-1, 0], [-1, 2], [-1, 1], [0, 2], [0, 1]],
};
const NO_KICK: Kicks = [[0, 0]];

export function kicksFor(piece: number, from: Rotation, to: Rotation): Kicks {
  if (piece === P.O) return NO_KICK;
  if (((from + 2) & 3) === to) return HALF[from * 4 + to];
  return (piece === P.I ? I_KICKS : JLSTZ)[from * 4 + to];
}
