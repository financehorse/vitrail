import fs from 'node:fs';
import path from 'node:path';

/** One JSON file, swapped in whole, with the previous good copy kept beside it. */
export class SaveFile {
  private readonly file: string;
  private readonly backup: string;
  private readonly temp: string;

  constructor(dir: string, private readonly log: (msg: string) => void) {
    this.file = path.join(dir, 'save.json');
    this.backup = path.join(dir, 'save.backup.json');
    this.temp = path.join(dir, 'save.tmp.json');
  }

  read(): unknown {
    for (const f of [this.file, this.backup]) {
      const data = this.parse(f);
      if (data !== null) return data;
    }
    return null;
  }

  write(data: unknown): boolean {
    try {
      const text = JSON.stringify(data, null, 2);
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const fd = fs.openSync(this.temp, 'w');
      try { fs.writeFileSync(fd, text); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
      // Only a readable save may replace the backup.
      if (this.parse(this.file) !== null) fs.copyFileSync(this.file, this.backup);
      fs.renameSync(this.temp, this.file);
      return true;
    } catch (e) {
      this.log(`save failed: ${String(e)}`);
      return false;
    }
  }

  private parse(f: string): object | null {
    try {
      const data: unknown = JSON.parse(fs.readFileSync(f, 'utf8'));
      return typeof data === 'object' && data !== null && !Array.isArray(data) ? data : null;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') this.log(`unreadable ${path.basename(f)}: ${String(e)}`);
      return null;
    }
  }
}
