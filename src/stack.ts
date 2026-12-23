/**
 * A list, its detail and a further detail: side by side where there is room, one at a time on a phone,
 * with the browser's back button and edge swipe.
 */

import { keepStyle } from './style.js';

export interface StackOptions {
  /** The pane that is open: 0 is the first. */
  depth: number;
  /** One pane at a time. false: side by side, and this part does nothing. */
  stacked: boolean;
  /**
   * The person went back to this pane, which is shown already. Bring your state in line.
   * Return false to refuse (unsaved changes, say): the pane they were on comes back.
   */
  onBack(depth: number): boolean | void;
  /** Tells stacks apart in the history when a page has more than one. Default 'stack'. */
  name?: string;
}

export interface StackHandle {
  /** Your state has changed. Deeper adds to the history, shallower goes back in it. */
  setDepth(depth: number): void;
  setStacked(stacked: boolean): void;
  dispose(): void;
}

const SLIDE_MS = 250;
const GIVE_UP_MS = 1000;
const BY = 'hedon:by';
const PANE = ['grid-row-start', 'grid-row-end', 'grid-column-start', 'grid-column-end', 'min-width', 'min-height', 'overflow-x', 'overflow-y', 'visibility', 'z-index'];
const HOST = ['display', 'grid-template-rows', 'grid-template-columns', 'grid-template-areas', 'overflow-x', 'overflow-y'];

/** The history belongs to the whole page, so a step back of our own is known to all stacks, also to one made meanwhile. */
const STACKS = new Set<{ back(): void; align(): void; giveUp(): void }>();
let stepping = false;

/** The person went back or forward. All stacks hear of it before any of them changes the history again. */
function popped(): void {
  if (stepping) return; // our own step: every stack is brought in line right after
  for (const stack of [...STACKS]) stack.back();
  for (const stack of [...STACKS]) stack.align();
}

function stepBack(win: Window, by: number): void {
  stepping = true;
  const done = (event?: Event) => {
    clearTimeout(timer);
    win.removeEventListener('popstate', done);
    stepping = false;
    for (const stack of [...STACKS]) event ? stack.align() : stack.giveUp();
  };
  const timer = setTimeout(done, GIVE_UP_MS); // popstate may never come: the app's state counts
  win.addEventListener('popstate', done);
  win.history.go(-by);
}

/** The panes are the children of `host`, in order. What another part of hedon put beside its element is not one. */
export function attachStack(host: HTMLElement, options: StackOptions): StackHandle {
  const { onBack } = options;
  const doc = host.ownerDocument;
  const win = doc.defaultView!;
  const key = `hedon:${options.name ?? 'stack'}`;
  let { depth, stacked } = options;
  let disposed = false;
  let running: Animation[] = [];
  const saved = new Map<HTMLElement, { style: () => void; inert: boolean; tabindex: string | null }>();
  let hostStyle: (() => void) | null = null;
  const focusIn = new Map<Element, HTMLElement>();

  const panes = () => ([...host.children] as HTMLElement[]).filter((el) => !el.hasAttribute('data-hedon-part'));

  // ---- The screen ----

  function draw(from: number | null): void {
    for (const one of running) one.cancel();
    running = [];
    if (!stacked) return;
    const all = panes();
    all.forEach((pane, i) => {
      if (!saved.has(pane)) {
        saved.set(pane, { style: keepStyle(pane, PANE), inert: pane.inert, tabindex: pane.getAttribute('tabindex') });
        pane.style.gridArea = '1 / 1';
        pane.style.minWidth = pane.style.minHeight = '0';
        pane.style.overflow = 'auto';
      }
      pane.inert = i !== depth;
      pane.style.visibility = i === depth ? '' : 'hidden'; // not display: none, which would lose its scroll position
    });
    if (from === null || from === depth || win.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const coming = all[depth];
    const going = all[from];
    if (!coming || !going) return;
    const deeper = depth > from;
    const away = getComputedStyle(host).direction === 'rtl' ? -1 : 1;
    const right = { transform: `translateX(${100 * away}%)` };
    const left = { transform: `translateX(${-30 * away}%)` };
    const here = { transform: 'none' };
    const timing = { duration: SLIDE_MS, easing: 'ease-out' };
    going.style.visibility = '';
    (deeper ? coming : going).style.zIndex = '1';
    const slide = going.animate(deeper ? [here, left] : [here, right], timing);
    running = [slide, coming.animate(deeper ? [right, here] : [left, here], timing)];
    const settle = () => {
      going.style.visibility = panes()[depth] === going ? '' : 'hidden';
      coming.style.zIndex = going.style.zIndex = '';
    };
    slide.onfinish = settle;
    slide.oncancel = () => {
      coming.style.zIndex = going.style.zIndex = '';
    };
  }

  /** Shows another pane, and takes the focus along if it was in the one before. */
  function go(to: number, slide: boolean): void {
    const from = depth;
    const all = panes();
    const now = doc.activeElement as HTMLElement | null;
    const inside = !!now && now !== host && host.contains(now);
    const old = all[from];
    if (inside && old?.contains(now)) focusIn.set(old, now);
    depth = to;
    draw(slide ? from : null);
    const pane = all[to];
    if (!stacked || !pane || !inside || from === to) return;
    const back = to < from ? focusIn.get(pane) : undefined;
    if (back?.isConnected) {
      back.focus({ preventScroll: true });
    } else {
      if (!pane.hasAttribute('tabindex')) pane.tabIndex = -1;
      pane.focus({ preventScroll: true });
    }
  }

  function layout(on: boolean): void {
    if (on) {
      hostStyle = keepStyle(host, HOST);
      host.style.display = 'grid';
      host.style.gridTemplate = 'minmax(0, 1fr) / minmax(0, 1fr)';
      host.style.overflow = 'hidden';
      return;
    }
    for (const one of running) one.cancel();
    running = [];
    for (const [pane, was] of saved) {
      was.style();
      pane.inert = was.inert;
      if (was.tabindex === null) pane.removeAttribute('tabindex');
    }
    saved.clear();
    hostStyle?.();
    hostStyle = null;
  }

  // ---- The history ----

  /** The pane this entry is for. null: the entry is not one of ours. */
  function here(): number | null {
    const state: unknown = win.history.state;
    const value = state && typeof state === 'object' ? (state as Record<string, unknown>)[key] : undefined;
    return typeof value === 'number' ? value : null;
  }
  /** How many entries on top were added by this stack. With two stacks, the one below may be the other's. */
  function ours(): number {
    const state = win.history.state as Record<string, unknown> | null;
    const by = state?.[BY];
    return Array.isArray(by) && by[0] === key && typeof by[1] === 'number' ? by[1] : 0;
  }
  /** The state may belong to a router: only our keys are added. */
  const stateFor = (n: number) => {
    const state: unknown = win.history.state;
    return { ...(state && typeof state === 'object' ? state : {}), [key]: n };
  };

  /** Brings the history in line with the screen. */
  function align(): void {
    if (!stacked || disposed || stepping) return;
    let at = here();
    if (at === null) {
      // Opened here, or something else has added an entry. Back must lead to the first pane, not out of the page.
      win.history.replaceState(stateFor(0), '');
      at = 0;
    }
    if (at > depth) {
      const by = Math.min(at - depth, ours());
      if (by) stepBack(win, by);
      else win.history.replaceState(stateFor(depth), ''); // the entry belongs to another stack: it stays
      return;
    }
    while (at < depth) win.history.pushState({ ...stateFor(++at), [BY]: [key, ours() + 1] }, '');
  }

  function back(): void {
    const at = here();
    if (!stacked || at === null || at >= depth) return; // forward to a pane the app has closed is undone by align
    const from = depth;
    go(at, false); // the browser has its own animation for this
    if (onBack(at) === false && depth === at) go(from, false);
  }

  const added = new MutationObserver(() => draw(null));
  added.observe(host, { childList: true });
  const self = {
    back,
    align: () => {
      if (here() !== null) align();
    },
    giveUp: () => {
      if (stacked && (here() ?? 0) > depth) win.history.replaceState(stateFor(depth), '');
    },
  };
  if (!STACKS.size) win.addEventListener('popstate', popped);
  STACKS.add(self);
  if (stacked) layout(true);
  draw(null);
  align();

  return {
    setDepth(next) {
      if (disposed) return;
      if (next !== depth) go(next, true);
      align();
    },
    setStacked(next) {
      if (disposed || next === stacked) return;
      stacked = next;
      layout(next);
      draw(null);
      align();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      STACKS.delete(self);
      added.disconnect();
      if (!STACKS.size) win.removeEventListener('popstate', popped);
      if (stacked) layout(false);
    },
  };
}
