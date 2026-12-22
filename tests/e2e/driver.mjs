// Launches the real app (development build, or a packaged exe via VITRAIL_EXE) with a throwaway save folder.
import { _electron } from 'playwright-core';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const SHOTS = path.join(ROOT, 'test-results');
fs.mkdirSync(SHOTS, { recursive: true });

export async function launch({ dir, args = [], width = 1280, height = 860 } = {}) {
  dir ??= fs.mkdtempSync(path.join(os.tmpdir(), 'vitrail-e2e-'));
  const exe = process.env.VITRAIL_EXE;
  const env = { ...process.env, VITRAIL_USER_DATA: dir, VITRAIL_TEST: '1' };
  delete env.ELECTRON_RUN_AS_NODE;
  const app = await _electron.launch({
    executablePath: exe ?? path.join(ROOT, 'node_modules/electron/dist/electron.exe'),
    args: [...(exe ? [] : [ROOT]), '--disable-features=CalculateNativeWinOcclusion', '--mute-audio', ...args], env,
  });
  const page = await app.firstWindow();
  const problems = [];
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) problems.push(`${m.type()}: ${m.text()}`); });
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.stack}`));
  page.on('crash', () => problems.push('page crashed'));
  await page.waitForFunction(() => window.__app !== undefined, null, { timeout: 20000 });
  // Behave as focused without actually taking focus, so several can run side by side.
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true });
  await size(app, width, height);
  await page.waitForTimeout(300);
  const log = () => { try { return fs.readFileSync(path.join(dir, 'vitrail.log'), 'utf8'); } catch { return ''; } };
  // Say how it ended whenever it was not the test that ended it.
  const run = { app, page, dir, problems, log, closing: false, async close() { run.closing = true; await app.close(); } };
  app.process().on('exit', (code) => { if (!run.closing) console.error(`UNEXPECTED EXIT code=${code}\n${log() || '(empty log)'}`); });
  return run;
}

export const size = (app, w, h) => app.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setContentSize(w, h), [w, h]);

/** Playwright's own screenshot can miss the GPU canvas, so capture through Electron. */
export async function shot(app, name) {
  const b64 = await app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0].webContents.capturePage()).toPNG().toString('base64'));
  const file = path.join(SHOTS, `${name}.png`);
  fs.writeFileSync(file, Buffer.from(b64, 'base64'));
  return file;
}
