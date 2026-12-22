// Builds release/Vitrail-win32-x64: a folder that runs anywhere, with nothing to install.
import { packager } from '@electron/packager';
import fs from 'node:fs';
import path from 'node:path';

const KEEP = [/^\/package\.json$/, /^\/dist(\/|$)/, /^\/dist-electron(\/|$)/, /^\/build$/, /^\/build\/icon\.ico$/];
const [out] = await packager({
  dir: '.', out: 'release', name: 'Vitrail', platform: 'win32', arch: 'x64', overwrite: true, asar: true,
  icon: 'build/icon.ico', appCopyright: 'Vitrail', prune: false,
  // Everything is bundled, so only the built files ship.
  ignore: (p) => p !== '' && !KEEP.some((k) => k.test(p)),
  win32metadata: { CompanyName: 'Vitrail', FileDescription: 'Vitrail', ProductName: 'Vitrail' },
});
// The game is in English; the other browser-interface languages are dead weight.
const locales = path.join(out, 'locales');
for (const f of fs.readdirSync(locales)) if (f !== 'en-US.pak') fs.rmSync(path.join(locales, f));
console.log(`packaged ${out}`);
