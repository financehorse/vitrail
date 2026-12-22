// Visual review: node tests/e2e/look.mjs <scenario> captures one set of screenshots.
import { launch, shot, size } from './driver.mjs';
const which = process.argv[2];
const extra = which === 'hidpi' ? { args: ['--force-device-scale-factor=1.5'], width: 1100, height: 720 } : {};
const run = await launch(extra);
const { app, page } = run;
const wait = (ms) => page.waitForTimeout(ms);
/** Start a mode and let the bot play `ms` of game time instantly. */
const begin = async (mode, ms = 0, level = 1) => {
  await page.evaluate(([mode, level]) => { const a = window.__app; a.save.startLevel = level; a.start(mode); a.countLeft = 0; }, [mode, level]);
  await wait(60);
  await page.evaluate((ms) => { const a = window.__app, b = a.demo; b.delay = 12; for (let i = 0; i < ms && a.game.phase !== 'over'; i++) { b.step(a.game); a.game.tick(); a.game.events.length = 0; } a.scene.attach(a.game); a.scene.setDay(a.day(), true); }, ms);
  await wait(900);
};
/** Paint rows, place a piece and drop it, then capture at several moments. */
const stage = async (name, rows, piece, rot, x, y, action, times) => {
  await page.evaluate(([rows, piece, rot, x, y, action]) => {
    const g = window.__app.game; g.board.clear();
    rows.forEach((r, i) => { const yy = 40 - rows.length + i; for (let c = 0; c < 10; c++) if (r[c] !== '.') { g.board.cells[yy * 10 + c] = 1 + ((c * 3 + i * 5) % 7); } });
    Object.assign(g, { phase: 'active', piece, rot, x, y, lowestY: y, lockTimer: 0, resets: 0, gravity: 0 });
    if (action) g.press(action);
    g.press('hardDrop');
  }, [rows, piece, rot, x, y, action]);
  let at = 0;
  for (const t of times) { await wait(Math.max(0, t - at)); at = t; await shot(app, `${name}-${t}`); }
};
const S = {
  async skies() { for (const [i, l] of [1, 3, 5, 7, 9].entries()) { await begin('marathon', 2600 + i * 500, l); await shot(app, `sky-${i}`); } },
  async clears() {
    await begin('marathon');
    const w = '#########.';
    await stage('quad', ['##..####..', w, w, w, w], 1, 1, 7, 26, null, [40, 130, 260, 420]);
    await wait(800);
    await stage('tspin', ['##........', '#...######', '##.#######'], 3, 3, 1, 37, 'ccw', [40, 160]);
  },
  async ends() {
    await begin('marathon', 3000); await page.evaluate(() => { const g = window.__app.game; for (let i = 0; i < 40 && g.phase !== 'over'; i++) { g.press('hardDrop'); for (let k = 0; k < 170; k++) g.tick(); } });
    await wait(900); await shot(app, 'topout'); await wait(1500); await shot(app, 'results-marathon');
    await begin('sprint', 0); await page.evaluate(() => { const a = window.__app, b = a.demo; b.delay = 20; while (a.game.phase !== 'over') { b.step(a.game); a.game.tick(); if (a.game.phase !== 'over') a.game.events.length = 0; } });
    await wait(200); await shot(app, 'sprint-finish'); await wait(2000); await shot(app, 'results-sprint');
    await page.keyboard.press('Escape'); await wait(900); await shot(app, 'title-bests');
  },
  async settings() {
    await wait(1500); await shot(app, 'title');
    for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowDown'); await page.keyboard.press('Enter'); await wait(400); await shot(app, 'set-controls');
    for (const t of ['feel', 'sound', 'display']) { await page.keyboard.press('ArrowRight'); await wait(200); await shot(app, `set-${t}`); }
  },
  async sizes() {
    await begin('sprint', 2500);
    for (const [w, h] of [[760, 600], [1920, 1080], [900, 1200], [2000, 620]]) { await size(app, w, h); await wait(500); await shot(app, `size-${w}x${h}`); }
    await size(app, 760, 600); await page.keyboard.press('Escape'); await wait(500); await shot(app, 'small-pause');
    await page.evaluate(() => window.__app.toTitle()); await wait(1000); await shot(app, 'small-title');
  },
  async hidpi() { await begin('marathon', 3000); await shot(app, 'hidpi'); },
};
await S[which]();
console.log(which, 'problems:', run.problems, run.log().replace(/.*(window close|quit) requested\n/g, ''));
await run.close();
