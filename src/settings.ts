import { DEFAULT_HANDLING, SOFT_DROP_INSTANT, type Action, type Handling, type Mode } from './core/game';

export type Command = Action | 'pause' | 'restart';
export const COMMANDS: readonly Command[] = [
  'left', 'right', 'softDrop', 'hardDrop', 'cw', 'ccw', 'flip', 'hold', 'pause', 'restart',
];

export interface Settings extends Handling {
  master: number; sfx: number; music: number;
  fullscreen: boolean;
  shake: number;
  reducedMotion: boolean;
  ghost: boolean;
  graphics: 'full' | 'light';
  /** KeyboardEvent.code values, at most two per command. */
  keys: Record<Command, string[]>;
}

export interface Best { score: number; time: number; lines: number; level: number; pieces: number; date: string }
export type Bests = Record<Mode, Best[]>;
export interface SaveData { version: 1; settings: Settings; bests: Bests; startLevel: number }

export const KEEP_BESTS = 5;
export const MAX_START_LEVEL = 15;

export function defaultSettings(): Settings {
  return {
    ...DEFAULT_HANDLING,
    master: 0.8, sfx: 0.8, music: 0.5,
    fullscreen: false, shake: 1, reducedMotion: false, ghost: true, graphics: 'full',
    keys: {
      left: ['ArrowLeft'], right: ['ArrowRight'], softDrop: ['ArrowDown'], hardDrop: ['Space'],
      cw: ['ArrowUp', 'KeyX'], ccw: ['KeyZ'], flip: ['KeyA'], hold: ['KeyC'],
      pause: ['Escape', 'KeyP'], restart: ['KeyR'],
    },
  };
}

export const defaultSave = (): SaveData => ({
  version: 1, settings: defaultSettings(), bests: { marathon: [], sprint: [], zen: [] }, startLevel: 1,
});

type Dict = Record<string, unknown>;
const dict = (v: unknown): Dict => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Dict) : {});
const num = (v: unknown, lo: number, hi: number, d: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d;
const bool = (v: unknown, d: boolean): boolean => (typeof v === 'boolean' ? v : d);

function keys(v: unknown): Settings['keys'] {
  const out = defaultSettings().keys, src = dict(v), used = new Set<string>();
  const wanted = {} as Settings['keys'];
  for (const c of COMMANDS) {
    const raw = src[c];
    const list = Array.isArray(raw) ? raw.filter((k): k is string => typeof k === 'string' && /^\w{1,24}$/.test(k)) : [];
    wanted[c] = list.filter((k) => !used.has(k)).slice(0, 2);
    wanted[c].forEach((k) => used.add(k));
  }
  // A command with no key at all would be unplayable, so fall back to every default.
  return COMMANDS.every((c) => wanted[c].length > 0) ? wanted : out;
}

function bestList(v: unknown, mode: Mode): Best[] {
  if (!Array.isArray(v)) return [];
  const list = v.map(dict).map((b) => ({
    score: num(b.score, 0, 1e12, 0), time: num(b.time, 0, 1e12, 0), lines: num(b.lines, 0, 1e9, 0),
    level: num(b.level, 1, 1e6, 1), pieces: num(b.pieces, 0, 1e9, 0),
    date: typeof b.date === 'string' ? b.date.slice(0, 32) : '',
  }));
  return rank(list.filter((b) => (mode === 'sprint' ? b.time > 0 : b.score > 0)), mode);
}

export function rank(list: Best[], mode: Mode): Best[] {
  return [...list]
    .sort((a, b) => (mode === 'sprint' ? a.time - b.time : b.score - a.score))
    .slice(0, KEEP_BESTS);
}

/** Turn whatever was on disk into a valid save. Never throws. */
export function sanitize(raw: unknown): SaveData {
  const r = dict(raw), s = dict(r.settings), b = dict(r.bests), d = defaultSettings();
  return {
    version: 1,
    startLevel: Math.round(num(r.startLevel, 1, MAX_START_LEVEL, 1)),
    settings: {
      das: Math.round(num(s.das, 50, 300, d.das)),
      arr: Math.round(num(s.arr, 0, 80, d.arr)),
      softDrop: Math.round(num(s.softDrop, 10, SOFT_DROP_INSTANT, d.softDrop)),
      master: num(s.master, 0, 1, d.master), sfx: num(s.sfx, 0, 1, d.sfx), music: num(s.music, 0, 1, d.music),
      fullscreen: bool(s.fullscreen, d.fullscreen), shake: num(s.shake, 0, 1, d.shake),
      reducedMotion: bool(s.reducedMotion, d.reducedMotion), ghost: bool(s.ghost, d.ghost),
      graphics: s.graphics === 'light' ? 'light' : 'full',
      keys: keys(s.keys),
    },
    bests: {
      marathon: bestList(b.marathon, 'marathon'), sprint: bestList(b.sprint, 'sprint'), zen: bestList(b.zen, 'zen'),
    },
  };
}
