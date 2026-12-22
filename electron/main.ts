import { app, BrowserWindow, ipcMain, Menu, net, powerMonitor, protocol, session } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { SaveFile } from './save';

const ORIGIN = 'app://vitrail';
const DIST = path.join(__dirname, '..', 'dist');
const MAX_LOG = 512 * 1024;
const TEST = process.env.VITRAIL_TEST === '1';

// Tests point this at a throwaway folder so they never touch real scores.
if (process.env.VITRAIL_USER_DATA) app.setPath('userData', process.env.VITRAIL_USER_DATA);

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);

let win: BrowserWindow | null = null;
let reloads: number[] = [];

function log(msg: string): void {
  try {
    const file = path.join(app.getPath('userData'), 'vitrail.log');
    if (fs.existsSync(file) && fs.statSync(file).size > MAX_LOG) fs.renameSync(file, `${file}.old`);
    fs.appendFileSync(file, `${new Date().toISOString()} ${msg.slice(0, 4000)}\n`);
  } catch { /* logging must never take the game down */ }
}
process.on('uncaughtException', (e) => log(`main: ${e.stack ?? e}`));
process.on('unhandledRejection', (e) => log(`main rejection: ${String(e)}`));

function serve(request: Request): Response | Promise<Response> {
  const url = new URL(request.url);
  const rel = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname).slice(1);
  const file = path.normalize(path.join(DIST, rel));
  if (url.host !== 'vitrail' || !file.startsWith(DIST + path.sep)) return new Response('not found', { status: 404 });
  return net.fetch(pathToFileURL(file).toString());
}

function createWindow(): void {
  win = new BrowserWindow({
    width: 1280, height: 860, minWidth: 760, minHeight: 600,
    useContentSize: true, show: false, backgroundColor: '#0b0a0d', title: 'Vitrail',
    icon: path.join(__dirname, '..', 'build', 'icon.ico'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true, sandbox: true, nodeIntegration: false,
      autoplayPolicy: 'no-user-gesture-required', spellcheck: false,
      devTools: !app.isPackaged,
      additionalArguments: TEST ? ['--vitrail-test'] : [],
    },
  });
  const w = win;
  // Test windows stay in the background so they do not take over the desktop.
  w.once('ready-to-show', () => { if (TEST) w.showInactive(); else w.show(); });
  if (TEST) {
    w.on('close', () => log('window close requested'));
    app.on('before-quit', () => log('quit requested'));
  }
  w.on('closed', () => { if (win === w) win = null; });
  w.on('enter-full-screen', () => w.webContents.send('fullscreen', true));
  w.on('leave-full-screen', () => w.webContents.send('fullscreen', false));
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  w.webContents.on('will-navigate', (e) => e.preventDefault());
  w.webContents.on('render-process-gone', (_e, d) => {
    log(`renderer gone: ${d.reason} (${d.exitCode})`);
    if (d.reason === 'clean-exit') return;
    const now = Date.now();
    reloads = reloads.filter((t) => now - t < 60_000);
    // Recover from a one-off crash, but do not loop if it keeps happening.
    if (reloads.length >= 3) { app.quit(); return; }
    reloads.push(now);
    if (!w.isDestroyed()) w.webContents.reload();
  });
  w.webContents.on('unresponsive', () => log('renderer unresponsive'));
  void w.loadURL(`${ORIGIN}/`);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
  });
  app.on('child-process-gone', (_e, d) => log(`child gone: ${d.type} ${d.reason} (${d.exitCode})`));
  app.on('window-all-closed', () => app.quit());

  void app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    protocol.handle('app', serve);
    // The game is entirely local: refuse anything that is not its own files.
    session.defaultSession.webRequest.onBeforeRequest((d, cb) => {
      cb({ cancel: !/^(app|file|devtools|blob|data):/.test(d.url) });
    });
    session.defaultSession.setPermissionRequestHandler((_w, _p, cb) => cb(false));

    const save = new SaveFile(app.getPath('userData'), log);
    ipcMain.handle('save:read', () => save.read());
    ipcMain.handle('save:write', (_e, data: unknown) => save.write(data));
    ipcMain.on('log', (_e, msg: unknown) => log(`renderer: ${String(msg)}`));
    ipcMain.on('fullscreen', (_e, on: unknown) => win?.setFullScreen(on === true));
    ipcMain.on('quit', () => app.quit());
    powerMonitor.on('suspend', () => win?.webContents.send('suspend'));
    powerMonitor.on('lock-screen', () => win?.webContents.send('suspend'));
    createWindow();
  });
}
