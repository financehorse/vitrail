type Child = Node | string | null | false;
type Props = { class?: string; text?: string; on?: Partial<Record<keyof HTMLElementEventMap, (e: never) => void>>; attrs?: Record<string, string> };

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...kids: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (props.class) el.className = props.class;
  if (props.text !== undefined) el.textContent = props.text;
  for (const [k, v] of Object.entries(props.attrs ?? {})) el.setAttribute(k, v);
  for (const [k, fn] of Object.entries(props.on ?? {})) el.addEventListener(k, fn as EventListener);
  for (const c of kids) if (c) el.append(c);
  return el;
}

const whole = new Intl.NumberFormat('en-US');
export const fmtInt = (n: number): string => whole.format(Math.floor(n));

/** 83456 ms -> "1:23.45" */
export function fmtTime(ms: number): string {
  const cs = Math.floor(ms / 10), m = Math.floor(cs / 6000), s = Math.floor(cs / 100) % 60;
  return `${m}:${String(s).padStart(2, '0')}.${String(cs % 100).padStart(2, '0')}`;
}
/** 83456 ms -> "1:23" */
export function fmtClock(ms: number): string {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
