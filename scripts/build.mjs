// Builds the renderer (Vite) and the Electron main + preload scripts (esbuild).
import { build as vite } from 'vite';
import { build as esbuild } from 'esbuild';

await vite({ logLevel: 'warn' });
await esbuild({
  entryPoints: { main: 'electron/main.ts', preload: 'electron/preload.ts' },
  outdir: 'dist-electron',
  outExtension: { '.js': '.cjs' },
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node24',
  external: ['electron'],
});
console.log('build ok');
