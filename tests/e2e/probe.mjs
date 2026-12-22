import { launch } from './driver.mjs';
const { app, page, close } = await launch();
const stats = (label) => page.evaluate((label) => { const f = window.__app.frames, n = Math.min(f.n, 4096); const s = (a) => [...a.slice(0, n)].sort((x, y) => x - y); const q = (a, p) => +a[Math.min(n - 1, Math.floor(n * p))]?.toFixed(2); const g = s(f.gap), c = s(f.cost); const r = { label, n, gap50: q(g, .5), gap99: q(g, .99), gapMax: q(g, 1), cost50: q(c, .5), cost99: q(c, .99), costMax: q(c, 1) }; f.n = 0; return r; }, label);
console.log(await page.evaluate(() => { const gl = window.__app.renderer.gl, e = gl.getExtension('WEBGL_debug_renderer_info'); return gl.getParameter(e.UNMASKED_RENDERER_WEBGL); }));
await page.waitForTimeout(500); await stats('');
await page.waitForTimeout(3000); console.log(await stats('title idle'));
await page.keyboard.press('Enter');
await page.waitForTimeout(1200); console.log(await stats('slide'));
await page.waitForTimeout(2500); console.log(await stats('after slide'));
// Force the room to redraw every frame and time it on the GPU by syncing.
console.log(await page.evaluate(() => { const a = window.__app, r = a.renderer, gl = r.gl, px = new Uint8Array(4); const t = (redraw) => { const t0 = performance.now(); for (let i = 0; i < 20; i++) { if (redraw) r.roomKey.fill(NaN); r.draw(a.scene.frame); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); } return (performance.now() - t0) / 20; }; return { cached: t(false), redraw: t(true) }; }));
await close();
