/** A panel at the side of the page that stays open while one works. Its width can be changed, and the page and dialogs can make room for it. */

import { keepStyle } from './style.js';

export interface DrawerOptions {
  /** Which side of the window. Default 'right'. */
  side?: 'right' | 'left';
  /** The width in pixels before it was changed, on windows up to 1440 px. It grows with wider ones, up to 1.6 times. Default 400. */
  defaultWidth?: number;
  /** Remembers the width under this name, on the device. */
  key?: string;
  /** The page moves over by the drawer's width. Default false. */
  pushContent?: boolean;
  /** The name of the edge that is dragged, for screen readers: "Width of the notes". */
  resizeLabel: string;
}

export interface DrawerState {
  /** The width it really has. 0: no drawer is open. */
  width: number;
  side: 'right' | 'left';
  zIndex: number;
}

const LEAST = 300;
const PAGE_LEAST = 80;
const WIDE = 1440;
const GROW = 1.6;
const DIALOG_LEAST = 520;
const STORE = 'hedon-drawer:';
const VARS = ['--hedon-drawer-width', '--hedon-drawer-z', '--hedon-dialog-shift'];

interface Open {
  push: boolean;
  state: DrawerState;
}
const OPEN: Open[] = [];
const watchers = new Set<(state: DrawerState) => void>();
/** What the page had of its own, and what we have made of it. */
const padding: { left?: { own: string; ours: string }; right?: { own: string; ours: string } } = {};
let returned: MutationObserver | null = null;
let last: DrawerState = { width: 0, side: 'right', zIndex: 0 };

/** Tells the drawer opened last: now, and whenever it changes. */
export function watchDrawers(callback: (state: DrawerState) => void): () => void {
  watchers.add(callback);
  callback(last);
  return () => {
    watchers.delete(callback);
  };
}

function tell(doc: Document): void {
  const root = doc.documentElement.style;
  const { body } = doc;
  const top = OPEN[OPEN.length - 1];
  const next: DrawerState = top ? { ...top.state } : { width: 0, side: 'right', zIndex: 0 };
  const pushed = (side: 'left' | 'right') => Math.max(0, ...OPEN.filter((o) => o.push && o.state.side === side).map((o) => o.state.width));

  for (const side of ['left', 'right'] as const) {
    const name = `padding-${side}`;
    const by = pushed(side);
    const now = body.style.getPropertyValue(name);
    let pad = padding[side];
    // Someone else has set it meanwhile (a dialog that stops scrolling, say): theirs until they put ours back.
    if (pad && now && now !== pad.ours) continue;
    if (!by && !pad) continue;
    if (!pad || !now) pad = padding[side] = { own: now, ours: '' };
    if (by) {
      const still = keepStyle(body, ['transition-property']); // or it would measure where a transition is just now
      body.style.setProperty('transition-property', 'none', 'important');
      body.style.setProperty(name, pad.own);
      const own = parseFloat(getComputedStyle(body).getPropertyValue(name)) || 0;
      body.style.setProperty(name, now);
      void body.offsetWidth;
      still();
      body.style.setProperty(name, `${own + by}px`);
      pad.ours = body.style.getPropertyValue(name);
    } else {
      body.style.setProperty(name, pad.own);
      delete padding[side];
      if (!body.getAttribute('style')) body.removeAttribute('style');
    }
  }

  // The last drawer has closed while the padding was someone else's: when they put ours back, it goes.
  const waiting = (['left', 'right'] as const).some((side) => padding[side] && !pushed(side));
  if (waiting && !returned) {
    returned = new MutationObserver(() => tell(doc));
    returned.observe(body, { attributes: true, attributeFilter: ['style'] });
  } else if (!waiting && returned) {
    returned.disconnect();
    returned = null;
  }
  returned?.takeRecords(); // what was written above is ours: hearing of it would go round for ever

  if (top) {
    const free = doc.documentElement.clientWidth - next.width;
    root.setProperty(VARS[0]!, `${next.width}px`);
    root.setProperty(VARS[1]!, String(next.zIndex));
    root.setProperty(VARS[2]!, `${free >= DIALOG_LEAST ? (next.side === 'right' ? -next.width / 2 : next.width / 2) : 0}px`);
  } else {
    for (const name of VARS) root.removeProperty(name);
    if (!doc.documentElement.getAttribute('style')) doc.documentElement.removeAttribute('style');
  }
  if (next.width === last.width && next.side === last.side && next.zIndex === last.zIndex) return;
  last = next;
  for (const watcher of [...watchers]) watcher(next);
}

/** Call it when the drawer opens. Returns a function for when it closes. Showing and hiding the panel are yours. */
export function attachDrawer(panel: HTMLElement, options: DrawerOptions): () => void {
  const { side = 'right', defaultWidth = 400, key, pushContent = false, resizeLabel } = options;
  const doc = panel.ownerDocument;
  const win = doc.defaultView!;
  const giveBack = keepStyle(panel, ['position', 'top', 'bottom', 'left', 'right', 'width', 'box-sizing']);
  /** The width as a share of the window. null: the default. */
  let share = read();
  let drag: { id: number; offset: number } | null = null;

  const edge = doc.createElement('div');
  edge.setAttribute('role', 'separator');
  edge.setAttribute('aria-orientation', 'vertical');
  edge.setAttribute('aria-label', resizeLabel);
  edge.tabIndex = 0;
  edge.dataset['drawerEdge'] = side;
  edge.dataset['hedonPart'] = '';
  edge.style.cssText = 'position:fixed;top:0;bottom:0;width:9px;cursor:col-resize;touch-action:none';

  panel.style.boxSizing = 'border-box';
  panel.style.position = 'fixed';
  panel.style.top = panel.style.bottom = '0px';
  panel.style.setProperty(side, '0px');
  panel.style.setProperty(side === 'right' ? 'left' : 'right', 'auto');
  panel.after(edge);

  const self: Open = { push: pushContent, state: { width: 0, side, zIndex: 0 } };
  if (!OPEN.length) {
    for (const at of ['left', 'right'] as const) {
      // Ours and some more: made from ours, so it is still to come back. Anything less is the page's own by now.
      const now = parseFloat(doc.body.style.getPropertyValue(`padding-${at}`));
      if (!(now >= parseFloat(padding[at]?.ours ?? ''))) delete padding[at];
    }
  }
  OPEN.push(self);

  const seen = () => doc.documentElement.clientWidth;
  const least = () => Math.min(LEAST, Math.max(0, seen() - PAGE_LEAST));
  /** Some of the page stays in sight, also beside a drawer on the other side. */
  const most = () => Math.max(least(), seen() - PAGE_LEAST - Math.max(0, ...OPEN.filter((o) => o.state.side !== side).map((o) => o.state.width)));

  function read(): number | null {
    if (!key) return null;
    try {
      const value = Number(win.localStorage.getItem(STORE + key));
      return value > 0 && value <= 1 ? value : null;
    } catch {
      return null; // storage is blocked: it works, but is not remembered
    }
  }
  function write(): void {
    if (!key) return;
    try {
      if (share === null) win.localStorage.removeItem(STORE + key);
      else win.localStorage.setItem(STORE + key, String(share));
    } catch {
      // as above
    }
  }

  function draw(): void {
    const wanted = share === null ? defaultWidth * Math.min(GROW, Math.max(1, seen() / WIDE)) : share * seen();
    panel.style.width = `${Math.round(Math.max(least(), Math.min(most(), wanted)))}px`;
    measure();
  }

  /** offsetWidth: what CSS made of it, and without the transform of an opening animation. */
  function measure(): void {
    const width = panel.offsetWidth;
    self.state = { width, side, zIndex: Number(getComputedStyle(panel).zIndex) || 0 };
    edge.style.setProperty(side, `${width - 5}px`);
    edge.style.zIndex = getComputedStyle(panel).zIndex;
    edge.setAttribute('aria-valuemin', String(least()));
    edge.setAttribute('aria-valuemax', String(most()));
    edge.setAttribute('aria-valuenow', String(width));
    edge.setAttribute('aria-valuetext', `${width} px`);
    tell(doc);
  }

  function resize(width: number): void {
    share = Math.max(least(), Math.min(most(), width)) / (seen() || 1);
    draw();
    share = panel.offsetWidth / (seen() || 1); // a max-width in CSS may have the last word
  }

  const widthAt = (event: PointerEvent) => (side === 'right' ? seen() - event.clientX : event.clientX);

  function onDown(event: PointerEvent): void {
    if (event.button !== 0) return;
    event.preventDefault(); // no text selection
    edge.focus({ preventScroll: true });
    edge.setPointerCapture(event.pointerId);
    drag = { id: event.pointerId, offset: panel.offsetWidth - widthAt(event) };
    edge.setAttribute('data-dragging', '');
  }
  function onMove(event: PointerEvent): void {
    if (event.pointerId !== drag?.id) return;
    if (event.buttons) resize(widthAt(event) + drag.offset);
    else onUp(event); // let go where we could not see it, over a menu for example
  }
  function onUp(event: PointerEvent): void {
    if (event.pointerId !== drag?.id) return;
    drag = null;
    edge.removeAttribute('data-dragging');
    write();
  }
  function onDouble(): void {
    share = null;
    draw();
    write();
  }
  function onKey(event: KeyboardEvent): void {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const wider = side === 'right' ? 'ArrowLeft' : 'ArrowRight';
    const narrower = side === 'right' ? 'ArrowRight' : 'ArrowLeft';
    const step = event.shiftKey ? 80 : 16;
    if (event.key === wider) resize(panel.offsetWidth + step);
    else if (event.key === narrower) resize(panel.offsetWidth - step);
    else if (event.key === 'Home') resize(least());
    else if (event.key === 'End') resize(most());
    else return;
    event.preventDefault();
    write();
  }

  const sizes = new ResizeObserver(measure);
  sizes.observe(panel);
  win.addEventListener('resize', draw);
  edge.addEventListener('pointerdown', onDown);
  edge.addEventListener('pointermove', onMove);
  edge.addEventListener('pointerup', onUp);
  edge.addEventListener('pointercancel', onUp);
  edge.addEventListener('dblclick', onDouble);
  edge.addEventListener('keydown', onKey);
  draw();

  return () => {
    const i = OPEN.indexOf(self);
    if (i < 0) return;
    OPEN.splice(i, 1);
    sizes.disconnect();
    win.removeEventListener('resize', draw);
    edge.remove();
    giveBack();
    tell(doc);
  };
}
