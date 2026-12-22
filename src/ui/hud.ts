import { SPRINT_LINES, type Game, type GameEvent } from '../core/game';
import { fmtClock, fmtInt, fmtTime, h } from './dom';

const LINES = ['', 'Single', 'Double', 'Triple', 'Quad'];

interface Stat { root: HTMLElement; label: HTMLElement; value: HTMLElement; shown: string; name: string }

/** Labels, numbers and callouts around the board. Touches the DOM only when a value changes. */
export class Hud {
  private readonly stats: Stat[] = [];
  private readonly callout = h('div', { class: 'callout' });
  private readonly big = h('div', { class: 'big' });
  private readonly sub = h('div', { class: 'sub' });
  private readonly pts = h('div', { class: 'pts' });
  private readonly count = h('div', { class: 'count' });
  private calloutAnim: Animation | null = null;
  private countAnim: Animation | null = null;
  private lastTransform = '';

  constructor(private readonly root: HTMLElement) {
    const box = h('div', { class: 'stats' });
    for (let i = 0; i < 4; i++) {
      const label = h('span', { class: 'tag' }), value = h('b'), el = h('div', { class: 'stat' }, label, value);
      box.append(el);
      this.stats.push({ root: el, label, value, shown: '', name: '' });
    }
    this.callout.append(this.big, this.sub, this.pts);
    root.append(
      h('div', { class: 'tag tag-hold', text: 'Hold' }), h('div', { class: 'tag tag-next', text: 'Next' }),
      box, this.callout, this.count,
    );
  }

  show(on: boolean): void { this.root.classList.toggle('on', on); }

  /** Position in CSS pixels; includes the board's shake so labels move with it. */
  place(x: number, y: number, cell: number): void {
    const t = `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px)`;
    if (t !== this.lastTransform) { this.root.style.transform = t; this.lastTransform = t; }
    const c = `${cell}px`;
    if (this.root.style.getPropertyValue('--cell') !== c) this.root.style.setProperty('--cell', c);
  }

  private set(i: number, name: string, value: string): void {
    const s = this.stats[i];
    if (s.name !== name) { s.name = name; s.label.textContent = name; s.root.hidden = name === ''; }
    if (s.shown !== value) {
      s.shown = value; s.value.textContent = value;
      s.value.classList.toggle('long', value.length > 7);
    }
  }

  update(g: Game): void {
    if (g.mode === 'sprint') {
      this.set(0, 'Time', fmtTime(g.time));
      this.set(1, 'Lines left', String(Math.max(0, SPRINT_LINES - g.lines)));
      this.set(2, 'Pieces', String(g.stats.pieces));
      this.set(3, 'Pieces per second', g.time > 0 ? (g.stats.pieces / (g.time / 1000)).toFixed(2) : '0.00');
    } else {
      this.set(0, 'Score', fmtInt(g.score));
      this.set(1, g.mode === 'marathon' ? 'Level' : '', String(g.level));
      this.set(2, 'Lines', fmtInt(g.lines));
      this.set(3, 'Time', fmtClock(g.time));
    }
  }

  handle(e: GameEvent): void {
    if (e.type === 'spin') {
      this.say(e.spin === 'mini' ? 'T-spin mini' : 'T-spin', '', e.points);
    } else if (e.type === 'clear') {
      let name = LINES[e.lines];
      if (e.spin === 'full') name = `T-spin ${name.toLowerCase()}`;
      else if (e.spin === 'mini') name = `T-spin mini ${name.toLowerCase()}`;
      if (e.perfect) name = 'Perfect clear';
      const sub = [e.backToBack && 'Back-to-back', e.combo > 0 && `Combo ${e.combo}`].filter(Boolean).join('\n');
      this.say(name, sub, e.points);
    } else if (e.type === 'levelUp') {
      this.stats[1].value.animate([{ transform: 'scale(1.5)', color: 'var(--sun)' }, { transform: 'scale(1)' }], { duration: 500, easing: 'ease-out' });
    }
  }

  private say(big: string, sub: string, points: number): void {
    this.big.textContent = big;
    this.sub.innerText = sub;
    this.pts.textContent = `+${fmtInt(points)}`;
    this.calloutAnim?.cancel();
    this.calloutAnim = this.callout.animate(
      [
        { opacity: 0, transform: 'translateY(12px)' },
        { opacity: 1, transform: 'none', offset: 0.09, easing: 'linear' },
        { opacity: 1, transform: 'none', offset: 0.72 },
        { opacity: 0, transform: 'translateY(-8px)' },
      ],
      { duration: 1500, easing: 'cubic-bezier(.2,.9,.3,1)' },
    );
  }

  countdown(text: string, ms: number): void {
    this.count.textContent = text;
    this.countAnim?.cancel();
    this.countAnim = this.count.animate(
      [
        { opacity: 0, transform: 'translate(-50%,-50%) scale(1.35)' },
        { opacity: 1, transform: 'translate(-50%,-50%) scale(1)', offset: 0.22 },
        { opacity: 1, transform: 'translate(-50%,-50%) scale(1)', offset: 0.7 },
        { opacity: 0, transform: 'translate(-50%,-50%) scale(.94)' },
      ],
      { duration: ms, easing: 'ease-out' },
    );
  }

  clear(): void { this.calloutAnim?.cancel(); this.countAnim?.cancel(); }
}
