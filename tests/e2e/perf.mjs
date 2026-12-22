// Worst case on purpose: a four-line clear every 350 ms at full window size. Run it alone.
import { launch } from './driver.mjs';
const r = await launch({ width: 2560, height: 1440 }), { page } = r;
await page.evaluate(() => {
  const a = window.__app; a.start('zen'); a.countLeft = 0;
  const ctx = a.audio.ctx, an = ctx.createAnalyser(); an.fftSize = 32768; a.audio.limiter.connect(an);
  a.save.settings.master = a.save.settings.sfx = a.save.settings.music = 1; a.audio.setVolumes(a.save.settings);
  const buf = new Float32Array(an.fftSize); window.peak = 0;
  window.meter = setInterval(() => { an.getFloatTimeDomainData(buf); for (const v of buf) if (Math.abs(v) > window.peak) window.peak = Math.abs(v); }, 400);
  window.most = 0; window.quads = 0;
  window.storm = setInterval(() => {
    const g = a.game; if (g.phase !== 'active') return;
    g.board.clear(); for (let y = 34; y < 40; y++) for (let x = 0; x < 9; x++) g.board.cells[y * 10 + x] = 1 + ((x + y) % 7);
    Object.assign(g, { piece: 1, rot: 1, x: 7, y: 20 }); g.press('hardDrop'); window.quads++;
  }, 350);
  window.watch = setInterval(() => { window.most = Math.max(window.most, a.scene.shards.count); }, 50);
});
await page.waitForTimeout(1500);
await page.evaluate(() => { window.__app.frames.n = 0; });
await page.waitForTimeout(20000);
console.log(await page.evaluate(() => {
  const a = window.__app, f = a.frames, n = Math.min(f.n, 4096), s = (x) => [...x.slice(0, n)].sort((p, q) => p - q), q = (x, p) => +x[Math.min(n - 1, Math.floor(n * p))].toFixed(2);
  const g = s(f.gap), c = s(f.cost), gl = a.renderer.gl, px = new Uint8Array(4), t = performance.now();
  for (let i = 0; i < 30; i++) { a.renderer.draw(a.scene.frame); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); }
  return { size: a.renderer.size, frames: f.n, quads: window.quads, mostShards: window.most, gap: { p50: q(g, .5), p99: q(g, .99), p999: q(g, .999), max: q(g, 1) }, over1_5: g.filter((v) => v > 9.2).length, script: { p50: q(c, .5), p99: q(c, .99), max: q(c, 1) }, gpuPlusCpuPerFrame: +((performance.now() - t) / 30).toFixed(2), audioPeak: +window.peak.toFixed(3) };
}));
console.log('problems', r.problems);
await r.close();
