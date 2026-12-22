import type { Bridge } from '../electron/preload';
import { Audio } from './audio/audio';
import { Bot } from './core/bot';
import { Game, SPRINT_LINES, type Action, type Handling, type Mode } from './core/game';
import { Keyboard } from './input/keyboard';
import { Renderer } from './render/renderer';
import { Scene } from './render/scene';
import { rank, sanitize, type Best, type SaveData } from './settings';
import { h } from './ui/dom';
import { Hud } from './ui/hud';
import { Menus, type MenuHost } from './ui/menus';

declare global { interface Window { vitrail: Bridge; __app?: App } }

type State = 'title' | 'countdown' | 'playing' | 'paused' | 'over';

/** Longest stretch of time one frame may simulate. Anything beyond it is dropped. */
const MAX_CATCH_UP = 100;
const COUNT_MS = 520;
/** Scene brightness (linear light) behind a menu that covers the board. */
const OVERLAY_DIM = 0.09;
const HOLDABLE: readonly Action[] = ['left', 'right', 'softDrop'];

class App implements MenuHost {
  state: State = 'title';
  game: Game;
  readonly keyboard = new Keyboard(window);
  readonly scene = new Scene();
  readonly menus: Menus;
  readonly hud: Hud;
  audio: Audio | null = null;
  /** Recent frame intervals and script costs, for the performance tests. */
  readonly frames = { gap: new Float32Array(4096), cost: new Float32Array(4096), n: 0 };

  private demo = new Bot(110);
  private clock = 0;
  private lastFrame = 0;
  private countLeft = 0;
  private countShown = -1;
  private resultsAt = 0;
  private sizeDirty = true;
  private deviceW = 1;
  private deviceH = 1;
  private saveTimer = 0;
  private sun = '';
  private errors = 0;

  constructor(readonly save: SaveData, readonly renderer: Renderer) {
    this.menus = new Menus(document.getElementById('ui')!, this);
    this.hud = new Hud(document.getElementById('hud')!);
    try { this.audio = new Audio(); } catch (e) { window.vitrail.log(`audio unavailable: ${String(e)}`); }
    this.scene.onSettle = (rows) => { if (this.state !== 'title') this.audio?.settle(rows); };
    this.game = this.newDemo();
    this.applySettings();

    new ResizeObserver((entries) => {
      const box = entries[0].devicePixelContentBoxSize?.[0];
      this.deviceW = box ? box.inlineSize : Math.round(innerWidth * devicePixelRatio);
      this.deviceH = box ? box.blockSize : Math.round(innerHeight * devicePixelRatio);
      this.sizeDirty = true;
    }).observe(renderer.canvas, { box: 'device-pixel-content-box' });

    const away = (): void => { this.keyboard.reset(); this.pause(); };
    window.addEventListener('blur', away);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) { away(); this.audio?.sleep(); } else this.audio?.wake();
    });
    window.vitrail.onSuspend(away);
    window.addEventListener('focus', () => { this.audio?.wake(); this.menus.refocus(); });
    window.addEventListener('pointerup', () => setTimeout(() => this.menus.refocus()));
    window.addEventListener('pagehide', () => this.flush());
    window.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('keydown', (e) => {
      if (e.code === 'F11' || (e.code === 'Enter' && e.altKey)) {
        e.preventDefault();
        if (!e.repeat) window.vitrail.setFullscreen(!this.save.settings.fullscreen);
      }
    });
    window.vitrail.onFullscreen((on) => {
      this.fullscreenSent = on;
      if (this.save.settings.fullscreen === on) return;
      this.save.settings.fullscreen = on;
      this.menus.refreshDisplay();
      this.persist();
    });
    renderer.onLost = () => { window.vitrail.log('graphics context lost'); this.pause(); };
    renderer.onRestored = () => { this.sizeDirty = true; };

    this.menus.title();
    this.lastFrame = performance.now();
    requestAnimationFrame(this.frame);
  }

  // ---- starting and stopping --------------------------------------------------

  private newDemo(): Game {
    const g = new Game('zen', (Math.random() * 2 ** 32) >>> 0);
    this.scene.attach(g);
    this.scene.setDay(0);
    this.clock = performance.now();
    return g;
  }

  /** A live view of the settings, so changes in the pause menu apply at once. */
  private handling(): Handling { return this.save.settings; }

  start(mode: Mode): void {
    this.game = new Game(mode, (Math.random() * 2 ** 32) >>> 0, this.handling(), this.save.startLevel);
    this.game.events = [];
    this.scene.attach(this.game);
    this.scene.setView('game');
    this.scene.setDay(this.day());
    this.hud.clear();
    this.hud.update(this.game);
    this.hud.show(true);
    this.beginCountdown();
  }

  private beginCountdown(): void {
    this.menus.close();
    this.state = 'countdown';
    this.countLeft = COUNT_MS * 3;
    this.countShown = -1;
    this.scene.dimTarget = 1;
    this.keyboard.reset();
    this.keyboard.enabled = true;
    this.audio?.setMuffled(false);
    document.body.classList.add('playing');
  }

  private countdown(dt: number): void {
    this.countLeft -= dt;
    // Keys pressed early are remembered, so a held direction works from the first moment.
    for (const k of this.keyboard.queue.splice(0)) {
      if (k.command === 'pause' && k.down) { this.pause(); return; }
      if ((HOLDABLE as string[]).includes(k.command)) { if (k.down) this.early.add(k.command as Action); else this.early.delete(k.command as Action); }
    }
    const n = Math.ceil(this.countLeft / COUNT_MS);
    if (this.countLeft <= 0) {
      this.state = 'playing';
      this.clock = performance.now();
      this.audio?.countdown(0);
      for (const a of this.early) this.game.press(a);
      this.early.clear();
    } else if (n !== this.countShown) {
      this.countShown = n;
      this.hud.countdown(String(n), COUNT_MS);
      this.audio?.countdown(n);
    }
  }
  private readonly early = new Set<Action>();

  pause(focusRestart = false): void {
    if (this.state !== 'playing' && this.state !== 'countdown') return;
    this.state = 'paused';
    this.game.releaseAll();
    this.early.clear();
    this.leaveBoard();
    this.menus.pause(focusRestart);
  }

  private leaveBoard(): void {
    this.keyboard.enabled = false;
    this.keyboard.reset();
    this.hud.clear();
    this.hud.show(false);
    this.scene.dimTarget = OVERLAY_DIM;
    this.audio?.setMuffled(true);
    document.body.classList.remove('playing');
  }

  resume(): void {
    if (this.state !== 'paused') return;
    this.hud.show(true);
    this.beginCountdown();
  }

  restart(): void {
    if (this.game.mode === 'zen' && this.state === 'paused') this.record();
    this.start(this.game.mode);
  }

  toTitle(): void {
    const mode = this.game.mode;
    // Zen has no ending, so leaving it is what files the score.
    if (mode === 'zen' && this.state === 'paused') this.record();
    this.state = 'title';
    this.leaveBoard();
    this.scene.dimTarget = 1;
    this.audio?.setMuffled(false);
    this.game = this.newDemo();
    this.scene.setView('title');
    this.menus.title(mode);
  }

  quit(): void { this.flush(); window.vitrail.quit(); }

  private finish(): void {
    this.state = 'over';
    this.keyboard.enabled = false;
    this.keyboard.reset();
    this.resultsAt = performance.now() + (this.game.overReason === 'complete' ? 1700 : 1900);
  }

  private showResults(): void {
    this.resultsAt = 0;
    const previous = this.save.bests[this.game.mode][0];
    const isBest = this.record();
    this.leaveBoard();
    this.menus.results(this.game, isBest, previous);
  }

  /** File the finished game. True when it is the new number one. */
  private record(): boolean {
    const g = this.game;
    if (g.mode === 'sprint' ? g.lines < SPRINT_LINES : g.score === 0) return false;
    const entry: Best = { score: g.score, time: g.time, lines: g.lines, level: g.level, pieces: g.stats.pieces, date: new Date().toISOString() };
    const list = rank([...this.save.bests[g.mode], entry], g.mode);
    this.save.bests[g.mode] = list;
    this.persist();
    return list[0] === entry;
  }

  // ---- settings and saving ------------------------------------------------------

  changed(): void { this.applySettings(); this.persist(); }

  private applySettings(): void {
    const s = this.save.settings;
    this.keyboard.bind({ ...s.keys, pause: [...new Set([...s.keys.pause, ...(Object.values(s.keys).flat().includes('Escape') ? [] : ['Escape'])])] });
    this.audio?.setVolumes(s);
    const light = s.graphics === 'light';
    if (light !== this.scene.options.light) this.sizeDirty = true;
    this.scene.options = { shake: s.shake, reducedMotion: s.reducedMotion, ghost: s.ghost, light };
    if (s.fullscreen !== this.fullscreenSent) { this.fullscreenSent = s.fullscreen; window.vitrail.setFullscreen(s.fullscreen); }
  }
  private fullscreenSent = false;

  private persist(): void {
    clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => this.flush(), 250);
  }

  private flush(): void {
    clearTimeout(this.saveTimer);
    void window.vitrail.writeSave(this.save);
  }

  /** The title keeps its window lit; everything opened from it does not. */
  backdrop(dim: boolean): void { this.scene.dimTarget = dim ? OVERLAY_DIM : 1; }

  sound(kind: 'move' | 'select' | 'back'): void {
    this.audio?.wake();
    if (kind === 'move') this.audio?.menuMove(); else if (kind === 'select') this.audio?.menuSelect(); else this.audio?.menuBack();
  }

  // ---- the loop -----------------------------------------------------------------

  private readonly frame = (): void => {
    requestAnimationFrame(this.frame); // first, so one bad frame can never stop the game
    try {
      this.step();
      this.errors = 0;
    } catch (e) {
      if (this.errors++ < 3) window.vitrail.log(`frame: ${(e as Error).stack ?? String(e)}`);
      if (window.__app) console.error(e);
    }
  };

  private step(): void {
    const now = performance.now(), dt = now - this.lastFrame;
    this.lastFrame = now;

    if (this.sizeDirty) this.layout();
    if (this.state === 'countdown') this.countdown(dt);
    else if (this.state === 'playing') this.play(now);
    else if (this.state === 'title') this.playDemo(now);
    else if (this.state === 'over' && this.resultsAt > 0 && now >= this.resultsAt) this.showResults();

    this.dispatch();
    if (this.state === 'playing' && this.game.phase === 'over') this.finish();

    this.scene.setDay(this.day());
    this.scene.update(dt, this.game, this.state === 'paused' || this.state === 'countdown');
    this.renderer.draw(this.scene.frame);
    this.placeHud();
    this.audio?.update();

    const f = this.frames, i = f.n++ % f.gap.length;
    f.gap[i] = dt; f.cost[i] = performance.now() - now;
  }

  /** Apply each key press at the millisecond it happened, simulating up to it first. */
  private play(now: number): void {
    const g = this.game;
    if (now - this.clock > MAX_CATCH_UP) this.clock = now - MAX_CATCH_UP;
    const q = this.keyboard.queue;
    for (let i = 0; i < q.length; i++) {
      const k = q[i];
      this.advance(Math.min(k.time, now));
      if (k.command === 'pause') { if (k.down) { q.length = 0; this.pause(); return; } }
      else if (k.command === 'restart') {
        if (!k.down) continue;
        q.length = 0;
        if (g.mode === 'sprint') this.restart(); else this.pause(true);
        return;
      } else if (k.down) g.press(k.command); else g.release(k.command);
    }
    q.length = 0;
    this.advance(now);
    this.hud.update(g);
    if (this.audio) this.audio.intensity = g.mode === 'marathon' ? Math.min(1, g.level / 14) : g.mode === 'sprint' ? 0.7 : 0.25;
  }

  private advance(to: number): void {
    while (this.clock + 1 <= to) { this.game.tick(); this.clock++; }
  }

  private playDemo(now: number): void {
    if (now - this.clock > MAX_CATCH_UP) this.clock = now - MAX_CATCH_UP;
    while (this.clock + 1 <= now) { this.demo.step(this.game); this.game.tick(); this.clock++; }
  }

  private dispatch(): void {
    const g = this.game;
    if (g.events.length === 0) return;
    const quiet = this.state === 'title';
    for (const e of g.events) {
      this.scene.handle(e, g);
      if (!quiet) { this.audio?.handle(e, g); this.hud.handle(e); }
    }
    g.events.length = 0;
  }

  private day(): number {
    const g = this.game;
    if (this.state === 'title') return g.lines / 12;
    if (g.mode === 'marathon') return (g.level - 1) / 2;
    if (g.mode === 'sprint') return (Math.min(g.lines, SPRINT_LINES) / SPRINT_LINES) * 4;
    return g.lines / 20;
  }

  // ---- layout ---------------------------------------------------------------------

  private layout(): void {
    this.sizeDirty = false;
    const k = this.save.settings.graphics === 'light' ? 0.66 : 1;
    this.renderer.resize(this.deviceW * k, this.deviceH * k);
    const { w, h: height } = this.renderer.size;
    this.scene.resize(w, height);
  }

  private placeHud(): void {
    const f = this.scene.frame, k = innerWidth / this.renderer.size.w;
    this.hud.place((f.originX + f.shiftX) * k, (f.originY + f.shiftY) * k, Math.round(f.cell * k * 100) / 100);
    const c = f.sky.sun, sun = `rgb(${c.map((v) => Math.round(255 * Math.pow(0.25 + 0.75 * v, 1 / 2.2))).join(' ')})`;
    if (sun !== this.sun) { this.sun = sun; document.documentElement.style.setProperty('--sun', sun); }
  }
}

function fatal(message: string): void {
  document.body.append(h('div', { class: 'fatal', attrs: { role: 'alert' } }, h('p', { text: message })));
}

async function boot(): Promise<void> {
  window.addEventListener('error', (e) => window.vitrail.log(`error: ${e.error?.stack ?? e.message}`));
  window.addEventListener('unhandledrejection', (e) => window.vitrail.log(`rejection: ${String(e.reason)}`));
  const save = sanitize(await window.vitrail.readSave().catch(() => null));
  await Promise.all(['600 20px "Grenze Gotisch Variable"', '500 20px "Alegreya Sans"', '700 20px "Alegreya Sans"'].map((f) => document.fonts.load(f))).catch(() => {});
  let renderer: Renderer;
  try {
    renderer = new Renderer(document.getElementById('stage') as HTMLCanvasElement);
  } catch (e) {
    window.vitrail.log(`graphics: ${String(e)}`);
    fatal('Vitrail could not start its graphics. Updating your graphics driver usually fixes this.');
    return;
  }
  const app = new App(save, renderer);
  if (window.vitrail.test) window.__app = app;
}

void boot();
export type { App };
