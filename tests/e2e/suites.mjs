// Full-app tests. `node tests/e2e/run.mjs` runs every suite in parallel; pass names to run some.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { launch, ROOT, size } from './driver.mjs';

const get = (page, fn, arg) => page.evaluate(fn, arg);
const state = (page) => get(page, () => window.__app.state);
const until = (page, want) => page.waitForFunction((w) => window.__app.state === w, want, { timeout: 8000 });
const piece = (page) => get(page, () => { const g = window.__app.game; return { x: g.x, y: g.y, rot: g.rot, p: g.piece, held: g.held, n: g.stats.pieces, phase: g.phase }; });
const label = (page) => get(page, () => { const e = document.activeElement; return (e.querySelector('span') ?? e).textContent; });
const heading = (page) => get(page, () => document.querySelector('#ui h1, #ui h2')?.textContent ?? null);
/** Keys are applied on the next frame, so let two go by before looking at the result. */
const press = async (page, ...keys) => {
  for (const k of keys) {
    await page.keyboard.press(k);
    await get(page, () => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => ok()))));
  }
};
const readSave = (dir) => JSON.parse(fs.readFileSync(path.join(dir, 'save.json'), 'utf8'));

export const suites = {
  /** Real key presses through every mode, pause, restart and back. */
  async play() {
    const r = await launch(), { page } = r;
    assert.equal(await label(page), 'Marathon');
    for (const [i, mode] of ['marathon', 'sprint', 'zen'].entries()) {
      for (let k = 0; k < i; k++) if (i > 0 && k === i - 1) await press(page, 'ArrowDown');
      await press(page, 'Enter');
      assert.equal(await get(page, () => window.__app.game.mode), mode);
      assert.equal(await state(page), 'countdown');
      // The first piece must be on show while the numbers count down.
      await page.waitForTimeout(200);
      const shown = await get(page, () => { const g = window.__app.game, b = window.__app.scene.frame.glass; let n = 0; for (let i = 0; i < b.count; i++) { const o = i * 12; if (b.data[o + 4] === g.piece && b.data[o + 8] === 0 && b.data[o + 7] === 1 && b.data[o + 2] === 1) n++; } return n; });
      assert.equal(await state(page), 'countdown'); assert.equal(shown, 4, 'first piece visible in the countdown');
      await until(page, 'playing');
      // Rotate, hold, shift, drop.
      const a = await piece(page);
      await press(page, 'ArrowLeft'); assert.equal((await piece(page)).x, a.x - 1);
      await press(page, 'KeyX');
      if (a.p !== 2) assert.equal((await piece(page)).rot, 1);
      await press(page, 'KeyZ'); await page.waitForTimeout(30);
      assert.equal((await piece(page)).rot, 0);
      await press(page, 'KeyC'); await page.waitForTimeout(30);
      assert.equal((await piece(page)).held, a.p);
      await page.keyboard.down('ArrowRight'); await page.waitForTimeout(520); await page.keyboard.up('ArrowRight');
      const wall = await get(page, () => { const g = window.__app.game; return !g.board.fits(g.piece, g.rot, g.x + 1, g.y); });
      assert.ok(wall, 'holding a direction reaches the wall');
      const y = (await piece(page)).y;
      await page.keyboard.down('ArrowDown'); await page.waitForTimeout(150); await page.keyboard.up('ArrowDown');
      assert.ok((await piece(page)).y >= y + 3, 'soft drop is fast');
      const before = (await piece(page)).n;
      await press(page, 'Space'); await page.waitForTimeout(80);
      assert.equal((await piece(page)).n, before + 1);
      // Time stands still while paused, and resuming counts down.
      await press(page, 'Escape');
      assert.equal(await state(page), 'paused'); assert.equal(await heading(page), 'Paused');
      const t = await get(page, () => window.__app.game.time); await page.waitForTimeout(250);
      assert.equal(await get(page, () => window.__app.game.time), t);
      await press(page, 'Escape'); assert.equal(await state(page), 'countdown');
      await until(page, 'playing');
      // R restarts a sprint at once, and only offers it elsewhere.
      await press(page, 'KeyR'); await page.waitForTimeout(40);
      if (mode === 'sprint') { assert.equal(await state(page), 'countdown'); await press(page, 'Escape'); }
      else { assert.equal(await state(page), 'paused'); assert.equal(await label(page), 'Restart'); }
      await page.waitForTimeout(40);
      await get(page, () => window.__app.menus.pause());
      await press(page, 'ArrowUp');
      assert.equal(await label(page), 'Quit to title');
      await press(page, 'Enter');
      assert.equal(await state(page), 'title');
      assert.equal((await label(page)).toLowerCase(), mode);
      if (i < 2) await press(page, 'ArrowDown'); // next mode; the loop above adds none for the first
      if (i < 2) await press(page, 'ArrowUp');
    }
    return r;
  },

  /** Lose, win, and see it filed; then relaunch and find it still there. */
  async records() {
    const r = await launch(), { page, dir } = r;
    await press(page, 'ArrowRight', 'ArrowRight'); // start at level 3
    await press(page, 'Enter'); await until(page, 'playing');
    assert.equal(await get(page, () => window.__app.game.level), 3);
    for (let i = 0; i < 40 && (await state(page)) === 'playing'; i++) { await press(page, 'Space'); await page.waitForTimeout(45); }
    await page.waitForFunction(() => document.querySelector('#ui h2')?.textContent === 'Lights out', null, { timeout: 6000 });
    assert.equal(await get(page, () => document.querySelector('.newbest').textContent), 'New best');
    const score = await get(page, () => window.__app.game.score);
    await press(page, 'Escape');
    await press(page, 'ArrowDown', 'Enter'); await until(page, 'playing');
    await get(page, () => { const a = window.__app, b = a.demo; b.delay = 20; while (a.game.phase !== 'over') { b.step(a.game); a.game.tick(); } });
    await page.waitForFunction(() => document.querySelector('#ui h2')?.textContent === 'Finished', null, { timeout: 6000 });
    await press(page, 'Escape'); await page.waitForTimeout(400);
    assert.equal(r.problems.length, 0, r.problems.join());
    await r.close();
    const save = readSave(dir);
    assert.equal(save.bests.marathon[0].score, score); assert.ok(save.bests.sprint[0].lines >= 40); // the last clear may overshoot assert.equal(save.startLevel, 3);
    const again = await launch({ dir });
    const text = await get(again.page, () => document.querySelector('nav').textContent);
    assert.match(text, /Marathon, level 3/); assert.match(text, /Best 0:\d\d\.\d\d/);
    return again;
  },

  /** Every settings control, key remapping and swapping, by keyboard alone. */
  async settings() {
    const r = await launch(), { page, dir } = r;
    await press(page, 'ArrowUp', 'ArrowUp', 'Enter');
    assert.equal(await heading(page), 'Settings');
    const keys = () => get(page, () => window.__app.save.settings.keys);
    await press(page, 'ArrowDown', 'Enter', 'KeyJ'); // Move left: arrow becomes J
    assert.deepEqual((await keys()).left, ['KeyJ']);
    await press(page, 'ArrowDown', 'Enter', 'KeyJ'); // Move right takes J, so Move left gets the right arrow
    assert.deepEqual([(await keys()).left, (await keys()).right], [['ArrowRight'], ['KeyJ']]);
    await press(page, 'Enter', 'Escape'); // cancelling changes nothing and stays put
    assert.equal(await heading(page), 'Settings'); assert.deepEqual((await keys()).right, ['KeyJ']);
    await press(page, 'ArrowRight', 'Enter', 'KeyL'); // second key
    assert.deepEqual((await keys()).right, ['KeyJ', 'KeyL']);
    await press(page, 'Delete'); assert.deepEqual((await keys()).right, ['KeyJ']);
    await press(page, 'ArrowUp', 'ArrowUp', 'ArrowRight'); // to the tabs, then Feel
    const feel = ['ArrowDown', 'ArrowLeft', 'ArrowDown', 'ArrowRight', 'ArrowDown', 'ArrowRight'];
    await press(page, ...feel);
    let s = await get(page, () => ({ ...window.__app.save.settings }));
    assert.deepEqual([s.das, s.arr, s.softDrop], [145, 30, 45]);
    assert.equal(await get(page, () => window.__app.game.handling.das), 150, 'demo keeps its own handling');
    await press(page, 'ArrowUp', 'ArrowUp', 'ArrowUp', 'ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowDown', 'ArrowDown', 'ArrowRight');
    s = await get(page, () => ({ ...window.__app.save.settings }));
    assert.deepEqual([+s.master.toFixed(2), +s.sfx.toFixed(2), +s.music.toFixed(2)], [0.75, 0.8, 0.55]);
    await press(page, 'ArrowUp', 'ArrowUp', 'ArrowUp', 'ArrowRight', 'ArrowDown', 'ArrowDown', 'Enter', 'ArrowDown', 'ArrowLeft', 'ArrowDown', 'Enter', 'ArrowDown', 'Enter');
    s = await get(page, () => ({ ...window.__app.save.settings }));
    assert.deepEqual([s.ghost, +s.shake.toFixed(2), s.reducedMotion, s.graphics], [false, 0.95, true, 'light']);
    await page.waitForTimeout(400);
    assert.deepEqual(readSave(dir).settings.keys.left, ['ArrowRight']);
    await press(page, 'Escape'); assert.equal(await heading(page), 'Vitrail');
    // The new keys work in play.
    await press(page, 'ArrowUp', 'ArrowUp', 'ArrowUp', 'Enter'); await until(page, 'playing');
    const x = (await piece(page)).x; await press(page, 'KeyJ'); assert.equal((await piece(page)).x, x + 1);
    // F11 and the Settings switch must agree, whichever was used last. The real window call is
    // stubbed so the test does not take over the screen.
    await r.app.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows()[0]; globalThis.calls = []; w.setFullScreen = (v) => { globalThis.calls.push(v); w.emit(v ? 'enter-full-screen' : 'leave-full-screen'); }; });
    const calls = () => r.app.evaluate(() => globalThis.calls.join());
    const flip = () => get(page, () => { const a = window.__app; a.save.settings.fullscreen = !a.save.settings.fullscreen; a.changed(); });
    await press(page, 'F11'); await page.waitForTimeout(100); await flip(); await page.waitForTimeout(100);
    await flip(); await page.waitForTimeout(100); await press(page, 'F11'); await page.waitForTimeout(100);
    assert.equal(await calls(), 'true,false,true,false');
    assert.equal(await get(page, () => window.__app.save.settings.fullscreen), false);
    // Mouse works too.
    await press(page, 'Escape'); await page.getByRole('button', { name: 'Resume' }).click();
    assert.equal(await state(page), 'countdown');
    return r;
  },

  /** Graphics device reset, window abuse, focus loss. */
  async abuse() {
    const r = await launch(), { page, app } = r;
    await press(page, 'Enter'); await until(page, 'playing');
    await page.keyboard.down('ArrowLeft'); await page.waitForTimeout(60);
    await get(page, () => window.dispatchEvent(new Event('blur')));
    assert.equal(await state(page), 'paused');
    await press(page, 'Enter'); await until(page, 'playing');
    const x = await get(page, () => { const g = window.__app.game; g.x = 4; return g.x; });
    await page.waitForTimeout(400);
    assert.equal((await piece(page)).x, x, 'a key held through focus loss must not stick');
    await page.keyboard.up('ArrowLeft');
    for (let i = 0; i < 2; i++) {
      await get(page, () => window.__app.renderer.loseContext(250));
      await page.waitForTimeout(120);
      assert.equal(await state(page), 'paused'); assert.ok(await get(page, () => window.__app.renderer.lost));
      await page.waitForFunction(() => !window.__app.renderer.lost, null, { timeout: 5000 });
      await page.waitForTimeout(150);
      const lit = await get(page, () => { const a = window.__app, gl = a.renderer.gl; a.scene.frame.dim = 1; a.renderer.draw(a.scene.frame); const p = new Uint8Array(4 * 400); const { w, h } = a.renderer.size; gl.readPixels((w >> 1) - 200, Math.floor(h * 0.9), 400, 1, gl.RGBA, gl.UNSIGNED_BYTE, p); return p.reduce((s, v, i) => s + (i % 4 < 3 ? v : 0), 0) / 1200; });
      assert.ok(lit > 20, `window draws again after a reset (${lit})`);
      await press(page, 'Enter'); await until(page, 'playing');
    }
    for (let i = 0; i < 24; i++) { await size(app, 760 + ((i * 397) % 1100), 600 + ((i * 211) % 500)); await page.waitForTimeout(12); }
    await size(app, 1000, 700); await page.waitForTimeout(400);
    const fit = await get(page, () => { const a = window.__app, f = a.scene.frame, { w, h } = a.renderer.size; return { err: a.renderer.gl.getError(), ok: f.originX > 0 && f.originX + 10 * f.cell < w && f.originY + 20 * f.cell < h, w, iw: Math.round(innerWidth * devicePixelRatio) }; });
    assert.equal(fit.err, 0); assert.ok(fit.ok); assert.ok(Math.abs(fit.w - fit.iw) <= 1);
    // A long stall must not drop the piece to the floor.
    await get(page, () => { const g = window.__app.game; g.y = 20; const end = performance.now() + 1500; while (performance.now() < end); });
    await page.waitForTimeout(60);
    assert.ok((await piece(page)).y <= 21);
    return r;
  },

  /** Damaged saves, a second copy, and a crashed renderer. */
  async recovery() {
    const first = await launch(), { dir } = first;
    fs.writeFileSync(path.join(dir, 'save.json'), '{"version":1,"settings":{"das":');
    fs.writeFileSync(path.join(dir, 'save.backup.json'), 'not json at all');
    // Second copy: must exit by itself and leave the first alone.
    const exe = process.env.VITRAIL_EXE ?? path.join(ROOT, 'node_modules/electron/dist/electron.exe');
    const env = { ...process.env, VITRAIL_USER_DATA: dir }; delete env.ELECTRON_RUN_AS_NODE;
    const t0 = Date.now();
    await new Promise((ok) => execFile(exe, process.env.VITRAIL_EXE ? [] : [ROOT], { env, timeout: 15000 }, ok));
    assert.ok(Date.now() - t0 < 14000, 'second copy exits on its own');
    assert.equal(await state(first.page), 'title');
    first.closing = true;
    process.kill(await first.app.evaluate(() => process.pid)); // app.process() is only a launcher shell
    await new Promise((ok) => setTimeout(ok, 800));
    const r = await launch({ dir });
    assert.equal(await get(r.page, () => window.__app.save.settings.das), 150);
    assert.match(r.log(), /unreadable save\.json/);
    // Kill the renderer; the window should reload itself to a working title screen.
    await r.app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0].webContents.forcefullyCrashRenderer(); });
    await new Promise((ok) => setTimeout(ok, 2500));
    const text = await r.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.executeJavaScript('document.querySelector("h1")?.textContent + window.__app.state'));
    assert.equal(text, 'Vitrailtitle');
    r.problems.length = 0; // the crash itself was deliberate
    r.expectLog = /renderer gone|unreadable/;
    return r;
  },
};
