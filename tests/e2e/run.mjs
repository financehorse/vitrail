import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { suites } from './suites.mjs';

const args = process.argv.slice(2);
if (args[0] === '--one') {
  const r = await suites[args[1]]();
  const log = r.log().split('\n').filter((l) => l && !/(window close|quit) requested|graphics context lost/.test(l) && !r.expectLog?.test(l));
  await r.close();
  if (r.problems.length || log.length) { console.error('console or log errors:\n', [...r.problems, ...log].join('\n')); process.exit(1); }
  process.exit(0);
}
const names = args.length ? args : Object.keys(suites);
const results = await Promise.all(names.map((n) => new Promise((ok) => {
  const t = Date.now(), p = spawn(process.execPath, [fileURLToPath(import.meta.url), '--one', n]);
  let out = '';
  p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { out += d; });
  const timer = setTimeout(() => { out += '\ntimed out'; p.kill(); }, 45000);
  p.on('close', (code) => { clearTimeout(timer); console.log(`${code === 0 ? 'PASS' : 'FAIL'} ${n} (${((Date.now() - t) / 1000).toFixed(1)}s)${code === 0 ? '' : `\n${out}`}`); ok(code === 0); });
})));
process.exit(results.every(Boolean) ? 0 : 1);
