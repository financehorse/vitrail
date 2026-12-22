// Long unattended run: node tests/e2e/soak.mjs <minutes>. Plays every mode in turn and samples memory.
import fs from 'node:fs';
import path from 'node:path';
import { launch, SHOTS } from './driver.mjs';
const minutes = Number(process.argv[2] ?? 30), out = path.join(SHOTS, 'soak.txt');
const r = await launch(), { page, app } = r;
fs.writeFileSync(out, '');
// Keep full speed even if someone minimises the window; otherwise the run proves nothing.
await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.setBackgroundThrottling(false));
await page.evaluate(() => {
  const a = window.__app, modes = ['marathon', 'sprint', 'zen']; window.games = 0; window.slow = 0; window.total = 0;
  const next = () => { a.start(modes[window.games++ % 3]); a.countLeft = 0; window.t0 = performance.now(); };
  next(); let last = performance.now();
  const loop = () => {
    requestAnimationFrame(loop); const now = performance.now(); window.total++; if (now - last > 20) window.slow++; last = now;
    a.demo.delay = 25; if (a.state === 'playing') for (let i = 0; i < 6; i++) a.demo.step(a.game);
    // Also stack badly now and then, so top-outs and results screens are exercised.
    if (a.state === 'playing' && window.games % 4 === 0 && a.game.phase === 'active' && Math.random() < 0.05) a.game.press('hardDrop');
    if (a.menus.open || now - window.t0 > 45000) { a.menus.close(); next(); }
  };
  loop();
});
const cdp = await page.context().newCDPSession(page);
for (let m = 0; m <= minutes; m++) {
  await cdp.send('HeapProfiler.collectGarbage');
  const s = await page.evaluate(() => ({ heapMB: +(performance.memory.usedJSHeapSize / 1048576).toFixed(1), nodes: document.querySelectorAll('*').length, games: window.games, frames: window.total, slow: window.slow }));
  const mb = await app.evaluate(({ app }) => app.getAppMetrics().map((p) => `${p.type}=${Math.round(p.memory.workingSetSize / 1024)}`).join(' '));
  fs.appendFileSync(out, `${m} min ${JSON.stringify(s)} ${mb} problems=${r.problems.length}\n`);
  if (m < minutes) await page.waitForTimeout(60000);
}
fs.appendFileSync(out, `done problems=${JSON.stringify(r.problems)} log=${JSON.stringify(r.log())}\n`);
await r.close();
