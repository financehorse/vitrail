import type { Command, Settings } from '../settings';

export interface KeyInput { time: number; command: Command; down: boolean }

/**
 * Turns key events into timestamped commands. A command bound to two keys stays
 * down until both are up, and operating-system key repeat is ignored.
 */
export class Keyboard {
  readonly queue: KeyInput[] = [];
  /** Off while a menu is open. */
  enabled = false;
  private map = new Map<string, Command>();
  private readonly down = new Map<string, Command>();

  constructor(target: Window) {
    target.addEventListener('keydown', (e) => {
      if (!this.enabled || e.ctrlKey || e.altKey || e.metaKey) return;
      const c = this.map.get(e.code);
      if (!c) return;
      e.preventDefault();
      if (e.repeat || this.down.has(e.code)) return;
      const already = this.isDown(c);
      this.down.set(e.code, c);
      // A second key for the same command still counts as a fresh press.
      if (already) this.queue.push({ time: e.timeStamp, command: c, down: false });
      this.queue.push({ time: e.timeStamp, command: c, down: true });
    });
    target.addEventListener('keyup', (e) => {
      const c = this.down.get(e.code);
      if (!c) return;
      this.down.delete(e.code);
      if (!this.isDown(c)) this.queue.push({ time: e.timeStamp, command: c, down: false });
    });
  }

  bind(keys: Settings['keys']): void {
    this.map = new Map();
    for (const [c, codes] of Object.entries(keys)) for (const k of codes) this.map.set(k, c as Command);
    this.reset();
  }

  /** Forget everything held, for example when the window loses focus. */
  reset(): void {
    this.down.clear();
    this.queue.length = 0;
  }

  private isDown(c: Command): boolean {
    for (const v of this.down.values()) if (v === c) return true;
    return false;
  }
}

const NAMES: Record<string, string> = {
  ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', Space: 'Space', Escape: 'Esc',
  ShiftLeft: 'L Shift', ShiftRight: 'R Shift', ControlLeft: 'L Ctrl', ControlRight: 'R Ctrl',
  AltLeft: 'L Alt', AltRight: 'R Alt', Backquote: '`', Minus: '-', Equal: '=', BracketLeft: '[',
  BracketRight: ']', Backslash: '\\', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/',
};
export const keyName = (code: string): string =>
  NAMES[code] ?? code.replace(/^Key|^Digit/, '').replace(/^Numpad/, 'Num ');
