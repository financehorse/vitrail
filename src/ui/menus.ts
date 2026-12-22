import { SOFT_DROP_INSTANT, type Game, type Mode } from '../core/game';
import { keyName } from '../input/keyboard';
import { COMMANDS, defaultSettings, MAX_START_LEVEL, type Best, type Command, type SaveData, type Settings } from '../settings';
import { fmtClock, fmtInt, fmtTime, h } from './dom';

export interface MenuHost {
  save: SaveData;
  start(mode: Mode): void;
  resume(): void;
  restart(): void;
  toTitle(): void;
  quit(): void;
  /** Settings changed: apply now and write to disk. */
  changed(): void;
  sound(kind: 'move' | 'select' | 'back'): void;
  /** Dim the board while a menu covers it. */
  backdrop(dim: boolean): void;
}

const COMMAND_NAMES: Record<Command, string> = {
  left: 'Move left', right: 'Move right', softDrop: 'Soft drop', hardDrop: 'Hard drop', cw: 'Rotate right',
  ccw: 'Rotate left', flip: 'Rotate 180°', hold: 'Hold', pause: 'Pause', restart: 'Restart',
};
const MODE_HINT: Record<Mode, string> = {
  marathon: 'The light moves on every two levels, and the pieces fall faster. Press left or right to set the starting level.',
  sprint: 'Clear 40 lines as fast as you can.',
  zen: 'No speed-up and no game over. If the window fills, it shatters and you carry on.',
};
const TABS = ['Controls', 'Feel', 'Sound', 'Display'] as const;
type Tab = (typeof TABS)[number];

/** All full-screen menus. Keyboard focus is the selection, so mouse and keys always agree. */
export class Menus {
  private el: HTMLElement | null = null;
  private onBack: (() => void) | null = null;
  private capture: ((code: string | null) => void) | null = null;
  private tab: Tab = 'Controls';

  constructor(private readonly root: HTMLElement, private readonly host: MenuHost) {
    window.addEventListener('keydown', (e) => this.key(e));
  }

  get open(): boolean { return this.el !== null; }

  close(): void {
    this.capture?.(null);
    this.el?.remove();
    this.el = null;
    this.onBack = null;
  }

  private present(el: HTMLElement, back: (() => void) | null, focus?: HTMLElement | null): void {
    this.close();
    this.el = el;
    this.onBack = back;
    this.root.append(el);
    (focus ?? this.rows()[0])?.focus({ preventScroll: true });
  }

  /** Put keyboard focus back after the window was clicked or refocused. */
  refocus(): void {
    if (this.el && !this.el.contains(document.activeElement)) this.rows()[0]?.focus();
  }

  // ---- navigation -----------------------------------------------------------

  private rows(): HTMLElement[] {
    return this.el ? [...this.el.querySelectorAll<HTMLElement>('[data-nav]')] : [];
  }

  private key(e: KeyboardEvent): void {
    if (!this.el || e.altKey || e.ctrlKey || e.metaKey) return;
    if (this.capture) {
      e.preventDefault(); e.stopImmediatePropagation();
      if (!e.repeat) this.capture(e.code === 'Escape' ? null : e.code);
      return;
    }
    const step = e.code === 'ArrowDown' ? 1 : e.code === 'ArrowUp' ? -1 : 0;
    if (step !== 0) {
      e.preventDefault();
      this.moveFocus(step);
    } else if (e.code === 'Escape') {
      e.preventDefault();
      if (!e.repeat && this.onBack) { this.host.sound('back'); this.onBack(); }
    } else if ((e.code === 'Enter' || e.code === 'Space') && e.repeat) {
      e.preventDefault(); // holding the key must not click through several screens
    }
  }

  private moveFocus(step: number): void {
    const rows = this.rows();
    if (rows.length === 0) return;
    const active = document.activeElement as HTMLElement | null;
    // The two key slots on one line count as one stop.
    const group = active?.closest<HTMLElement>('.set');
    let i = active ? rows.indexOf(active) : -1;
    const from = i;
    if (from < 0) { rows[0].focus(); return; }
    do i = (i + step + rows.length) % rows.length;
    while (i !== from && group && rows[i].closest('.set') === group);
    const slot = active?.dataset.slot, line = rows[i].closest('.set');
    const same = slot ? line?.querySelector<HTMLElement>(`[data-slot="${slot}"]`) : null;
    (same ?? rows[i]).focus();
    this.host.sound('move');
  }

  private action(label: string, run: () => void, note = '', kind: 'select' | 'back' = 'select'): HTMLButtonElement {
    const b = h('button', {
      class: 'row', attrs: { 'data-nav': '', type: 'button' },
      on: { click: () => { this.host.sound(kind); run(); }, pointerenter: () => b.focus({ preventScroll: true }) },
    }, h('span', { text: label }), note ? h('span', { class: 'note', text: note }) : null);
    return b;
  }

  // ---- title ------------------------------------------------------------------

  title(focusMode: Mode = 'marathon'): void {
    const { save } = this.host, hint = h('p', { class: 'hint' });
    const best = (m: Mode): string => {
      const b = save.bests[m][0];
      return !b ? '' : m === 'sprint' ? `Best ${fmtTime(b.time)}` : `Best ${fmtInt(b.score)}`;
    };
    const mode = (m: Mode, label: string): HTMLButtonElement => {
      const b = this.action(label, () => this.host.start(m), best(m) || ' ');
      b.addEventListener('focus', () => { hint.textContent = MODE_HINT[m]; });
      b.dataset.mode = m;
      return b;
    };
    const marathon = mode('marathon', 'Marathon'), note = marathon.querySelector<HTMLElement>('.note')!;
    const label = marathon.querySelector('span')!;
    const showLevel = (): void => {
      label.textContent = save.startLevel > 1 ? `Marathon, level ${save.startLevel}` : 'Marathon';
      note.textContent = best('marathon');
    };
    showLevel();
    marathon.addEventListener('keydown', (e) => {
      const d = e.code === 'ArrowRight' ? 1 : e.code === 'ArrowLeft' ? -1 : 0;
      if (d === 0) return;
      e.preventDefault();
      const next = Math.min(MAX_START_LEVEL, Math.max(1, save.startLevel + d));
      if (next === save.startLevel) return;
      save.startLevel = next;
      this.host.changed(); this.host.sound('move'); showLevel();
    });
    const k = (c: Command): string => keyName(save.settings.keys[c][0]);
    const controls = `${k('left')} ${k('right')} move, ${k('cw')} rotate, ${k('softDrop')} soft drop, ${k('hardDrop')} hard drop, ${k('hold')} hold.`;
    const settings = this.action('Settings', () => this.settings(() => this.title()));
    settings.addEventListener('focus', () => { hint.textContent = controls; });
    const quit = this.action('Quit', () => this.host.quit());
    quit.addEventListener('focus', () => { hint.textContent = controls; });
    const nav = h('nav', {}, marathon, mode('sprint', 'Sprint'), mode('zen', 'Zen'), settings, quit);
    this.host.backdrop(false);
    this.present(
      h('section', { class: 'screen title' }, h('h1', { text: 'Vitrail' }), nav, hint), null,
      nav.querySelector<HTMLElement>(`[data-mode="${focusMode}"]`),
    );
  }

  // ---- pause and results ------------------------------------------------------

  pause(focusRestart = false): void {
    const restart = this.action('Restart', () => this.host.restart());
    this.present(
      h('section', { class: 'screen sheet' }, h('div', { class: 'card' },
        h('h2', { text: 'Paused' }),
        this.action('Resume', () => this.host.resume()),
        restart,
        this.action('Settings', () => this.settings(() => this.pause())),
        this.action('Quit to title', () => this.host.toTitle(), '', 'back'),
      )),
      () => this.host.resume(), focusRestart ? restart : null,
    );
  }

  results(g: Game, isBest: boolean, previous: Best | undefined): void {
    const sprint = g.mode === 'sprint', done = g.overReason === 'complete';
    const heading = sprint ? (done ? 'Finished' : 'Not this time') : g.mode === 'zen' ? 'Rested' : 'Lights out';
    const headline = sprint && done ? fmtTime(g.time) : sprint ? `${g.lines} of 40 lines` : fmtInt(g.score);
    const fact = (k: string, v: string): HTMLElement => h('div', {}, h('span', { text: k }), h('b', { text: v }));
    let line = '';
    if (isBest) line = 'New best';
    else if (previous) line = `Best ${sprint ? fmtTime(previous.time) : fmtInt(previous.score)}`;
    const again = this.action('Play again', () => this.host.restart());
    this.present(
      h('section', { class: 'screen sheet' }, h('div', { class: 'card' },
        h('h2', { text: heading }),
        h('div', { class: 'headline', text: headline }),
        h('div', { class: 'newbest', text: line }),
        h('div', { class: 'facts' },
          fact('Lines', fmtInt(g.lines)), fact(sprint ? 'Score' : 'Level', sprint ? fmtInt(g.score) : String(g.level)),
          fact('Time', fmtClock(g.time)), fact('Pieces', fmtInt(g.stats.pieces)),
          fact('Quads', fmtInt(g.stats.quads)), fact('T-spins', fmtInt(g.stats.spins)),
          fact('Best combo', fmtInt(g.stats.maxCombo)), fact('Perfect clears', fmtInt(g.stats.perfects)),
        ),
        again, this.action('Title screen', () => this.host.toTitle(), '', 'back'),
      )),
      () => this.host.toTitle(), again,
    );
  }

  // ---- settings ---------------------------------------------------------------

  settings(back: () => void): void {
    const pane = h('div', { class: 'pane' }), tabs = h('div', { class: 'tabs', attrs: { role: 'tablist' } });
    const buttons = TABS.map((t) => h('button', {
      text: t, attrs: { role: 'tab', type: 'button', 'data-nav': '', 'data-tab': t },
      on: {
        click: () => { this.host.sound('move'); select(t); },
        keydown: (e: KeyboardEvent) => {
          const d = e.code === 'ArrowRight' ? 1 : e.code === 'ArrowLeft' ? -1 : 0;
          if (d === 0) return;
          e.preventDefault();
          const next = TABS[(TABS.indexOf(t) + d + TABS.length) % TABS.length];
          select(next); this.host.sound('move');
          buttons[TABS.indexOf(next)].focus();
        },
      },
    }));
    const select = (t: Tab): void => {
      this.tab = t;
      buttons.forEach((b) => {
        const on = b.dataset.tab === t;
        b.setAttribute('aria-selected', String(on));
        b.tabIndex = on ? 0 : -1;
        // Up and down should visit only the open tab, not all four.
        if (on) b.setAttribute('data-nav', ''); else b.removeAttribute('data-nav');
      });
      pane.replaceChildren(...this.pane(t, () => select(t)));
      pane.scrollTop = 0;
    };
    tabs.append(...buttons);
    select(this.tab);
    this.host.backdrop(true);
    this.present(
      h('section', { class: 'screen sheet' }, h('div', { class: 'card wide' },
        h('h2', { text: 'Settings' }), tabs, pane, this.action('Done', back, '', 'back'),
      )),
      back, buttons[TABS.indexOf(this.tab)],
    );
  }

  private pane(tab: Tab, redraw: () => void): HTMLElement[] {
    const s = this.host.save.settings;
    const pct = (v: number): string => `${Math.round(v * 100)}%`;
    switch (tab) {
      case 'Controls':
        return [
          ...COMMANDS.map((c) => this.keyRow(c, redraw)),
          this.action('Reset keys', () => { s.keys = defaultSettings().keys; this.host.changed(); redraw(); this.focusLast(); }),
        ];
      case 'Feel':
        return [
          this.slider('Delay before repeat', s.das, 50, 300, 5, (v) => `${v} ms`, (v) => { s.das = v; }),
          this.slider('Repeat interval', s.arr, 0, 80, 2, (v) => (v === 0 ? 'Instant' : `${v} ms`), (v) => { s.arr = v; }),
          this.slider('Soft drop speed', s.softDrop, 10, SOFT_DROP_INSTANT, 5, (v) => (v >= SOFT_DROP_INSTANT ? 'Instant' : `${v} rows/s`), (v) => { s.softDrop = v; }),
          this.action('Reset feel', () => {
            const d = defaultSettings();
            s.das = d.das; s.arr = d.arr; s.softDrop = d.softDrop;
            this.host.changed(); redraw(); this.focusLast();
          }),
        ];
      case 'Sound':
        return [
          this.slider('Overall volume', s.master, 0, 1, 0.05, pct, (v) => { s.master = v; }),
          this.slider('Effects', s.sfx, 0, 1, 0.05, pct, (v) => { s.sfx = v; }),
          this.slider('Music', s.music, 0, 1, 0.05, pct, (v) => { s.music = v; }),
        ];
      case 'Display':
        return [
          this.choice('Fullscreen', () => (s.fullscreen ? 'On' : 'Off'), () => { s.fullscreen = !s.fullscreen; }),
          this.choice('Landing guide', () => (s.ghost ? 'On' : 'Off'), () => { s.ghost = !s.ghost; }),
          this.slider('Screen shake', s.shake, 0, 1, 0.05, pct, (v) => { s.shake = v; }),
          this.choice('Reduced motion', () => (s.reducedMotion ? 'On' : 'Off'), () => { s.reducedMotion = !s.reducedMotion; }),
          this.choice('Graphics', () => (s.graphics === 'full' ? 'Full' : 'Light'), () => { s.graphics = s.graphics === 'full' ? 'light' : 'full'; }),
        ];
    }
  }

  private focusLast(): void {
    const rows = this.el?.querySelectorAll<HTMLElement>('.pane [data-nav]');
    rows?.[rows.length - 1]?.focus();
  }

  private slider(
    label: string, value: number, min: number, max: number, step: number,
    show: (v: number) => string, set: (v: number) => void,
  ): HTMLElement {
    const val = h('span', { class: 'val', text: show(value) });
    const input = h('input', { attrs: { type: 'range', min: String(min), max: String(max), step: String(step), 'data-nav': '', 'aria-label': label } });
    const fill = (): void => input.style.setProperty('--fill', `${((Number(input.value) - min) / (max - min)) * 100}%`);
    input.value = String(value);
    fill();
    input.addEventListener('input', () => {
      const v = Number(input.value);
      set(v); val.textContent = show(v); fill();
      this.host.changed(); this.host.sound('move');
    });
    return h('label', { class: 'row set' }, h('span', { text: label }), input, val);
  }

  private choice(label: string, show: () => string, flip: () => void): HTMLElement {
    const val = h('span', { class: 'val', text: show() });
    const go = (): void => { flip(); val.textContent = show(); this.host.changed(); this.host.sound('move'); };
    const b = h('button', {
      class: 'row set', attrs: { type: 'button', 'data-nav': '' },
      on: { click: go, keydown: (e: KeyboardEvent) => { if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') { e.preventDefault(); if (!e.repeat) go(); } } },
    }, h('span', { text: label }), val);
    return b;
  }

  /** Re-read a value that changed elsewhere, such as F11 toggling fullscreen. */
  refreshDisplay(): void {
    if (!this.el || this.tab !== 'Display') return;
    const val = this.el.querySelector('.pane .val');
    if (val) val.textContent = this.host.save.settings.fullscreen ? 'On' : 'Off';
  }

  private keyRow(c: Command, redraw: () => void): HTMLElement {
    const keys = this.host.save.settings.keys;
    const slots = [0, 1].map((i) => {
      const code = keys[c][i];
      const b: HTMLButtonElement = h('button', {
        class: code ? '' : 'empty', text: code ? keyName(code) : 'Add',
        attrs: { type: 'button', 'data-nav': '', 'data-slot': String(i), 'data-command': c, 'aria-label': `${COMMAND_NAMES[c]}, key ${i + 1}: ${code ? keyName(code) : 'none'}` },
        on: {
          click: () => this.listen(b, c, i, redraw),
          keydown: (e: KeyboardEvent) => {
            if (this.capture) return;
            if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') { e.preventDefault(); slots[1 - i].focus(); }
            // Every command keeps at least one key.
            if ((e.code === 'Delete' || e.code === 'Backspace') && keys[c].length > 1 && code) {
              keys[c].splice(i, 1); this.host.changed(); this.reopen(redraw, c, 0);
            }
          },
        },
      });
      return b;
    });
    return h('div', { class: 'row set' }, h('span', { text: COMMAND_NAMES[c] }), h('div', { class: 'keys' }, ...slots));
  }

  private listen(b: HTMLButtonElement, c: Command, slot: number, redraw: () => void): void {
    b.textContent = 'Press a key';
    b.classList.add('wait');
    this.capture = (code) => {
      this.capture = null;
      if (code !== null) { assignKey(this.host.save.settings.keys, c, slot, code); this.host.changed(); this.host.sound('select'); }
      if (this.el) this.reopen(redraw, c, slot);
    };
    b.addEventListener('blur', () => this.capture?.(null), { once: true });
  }

  private reopen(redraw: () => void, c: Command, slot: number): void {
    const pane = this.el?.querySelector('.pane'), top = pane?.scrollTop ?? 0;
    redraw();
    if (pane) pane.scrollTop = top;
    this.el?.querySelector<HTMLElement>(`[data-command="${c}"][data-slot="${slot}"]`)?.focus({ preventScroll: true });
  }
}

/** Give `code` to a command. If another command loses its only key, it gets the old one in exchange. */
export function assignKey(keys: Settings['keys'], c: Command, slot: number, code: string): void {
  const mine = keys[c], old = mine[slot];
  if (old === code) return;
  if (mine.includes(code)) { mine.reverse(); return; }
  const owner = COMMANDS.find((o) => keys[o].includes(code));
  if (owner) {
    // Taking a command's last key with nothing to swap back would leave it unusable.
    if (keys[owner].length === 1 && !old) return;
    keys[owner] = keys[owner].filter((k) => k !== code);
    if (keys[owner].length === 0) keys[owner] = [old];
  }
  if (old) mine[slot] = code; else mine.push(code);
}
