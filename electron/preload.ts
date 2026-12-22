import { contextBridge, ipcRenderer } from 'electron';

const bridge = {
  /** Set only by the automated tests; exposes the running app to them. */
  test: process.argv.includes('--vitrail-test'),
  readSave: (): Promise<unknown> => ipcRenderer.invoke('save:read'),
  writeSave: (data: unknown): Promise<boolean> => ipcRenderer.invoke('save:write', data),
  log: (msg: string): void => ipcRenderer.send('log', msg),
  setFullscreen: (on: boolean): void => ipcRenderer.send('fullscreen', on),
  quit: (): void => ipcRenderer.send('quit'),
  onFullscreen: (fn: (on: boolean) => void): void => { ipcRenderer.on('fullscreen', (_e, on: boolean) => fn(on)); },
  onSuspend: (fn: () => void): void => { ipcRenderer.on('suspend', () => fn()); },
};
export type Bridge = typeof bridge;
contextBridge.exposeInMainWorld('vitrail', bridge);
