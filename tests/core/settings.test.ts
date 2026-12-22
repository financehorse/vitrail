import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SaveFile } from '../../electron/save';
import { defaultSave, sanitize } from '../../src/settings';

describe('save data', () => {
  it('turns any junk into a valid save', () => {
    for (const junk of [null, 5, 'x', [], {}, { settings: 3, bests: [] }, { settings: { keys: { left: [1] } } }]) {
      expect(sanitize(junk)).toEqual(defaultSave());
    }
  });
  it('clamps numbers and keeps good values', () => {
    const s = sanitize({ settings: { das: 1e9, arr: NaN, master: -4, shake: 0.5, ghost: false }, startLevel: 99 });
    expect([s.settings.das, s.settings.arr, s.settings.master, s.settings.shake, s.settings.ghost, s.startLevel])
      .toEqual([300, 28, 0, 0.5, false, 15]);
  });
  it('survives a round trip', () => {
    const d = defaultSave();
    d.settings.keys.hold = ['KeyV']; d.bests.sprint = [{ score: 1, time: 5, lines: 40, level: 1, pieces: 100, date: 'x' }];
    expect(sanitize(JSON.parse(JSON.stringify(d)))).toEqual(d);
  });
  it('falls back to the backup when the main file is damaged', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vitrail-'));
    const f = new SaveFile(dir, () => {});
    expect(f.read()).toBeNull();
    f.write({ n: 1 }); f.write({ n: 2 });
    expect(f.read()).toEqual({ n: 2 });
    fs.writeFileSync(path.join(dir, 'save.json'), '{"n": 2, "tr');
    expect(f.read()).toEqual({ n: 1 });
    f.write({ n: 3 }); // must not copy the damaged file over the good backup
    fs.writeFileSync(path.join(dir, 'save.json'), '');
    expect(f.read()).toEqual({ n: 1 });
    fs.rmSync(dir, { recursive: true });
  });
});
