/** A panel that comes up from the bottom of the window, over a page that waits behind it: filters, details, actions on a phone. */

import { keepStyle } from './style.js';

/** 'removed': the panel, or what it is in, is no longer on the page. */
export type SheetCloseReason = 'outside' | 'escape' | 'removed';

export interface SheetOptions {
  /** It has closed by itself. Not called when you close it. */
  onClose?: (reason: SheetCloseReason) => void;
  /** Gets the focus when it opens. Default: the panel itself, so that a screen reader starts with its name and no on-screen keyboard comes up. */
  focus?: HTMLElement | null;
}

const STYLES = ['position', 'left', 'right', 'top', 'bottom', 'width', 'margin-top', 'margin-bottom', 'max-height', 'overscroll-behavior', 'z-index'];
/** Some of the page stays in sight above it, to press and to see where one is. */
const PAGE_LEAST = 48;
/** A finger that moved further than this did not tap. */
const MOVE_PX = 10;

interface Open {
  panel: HTMLElement;
}
/** The open sheets, the newest last. */
const OPEN: Open[] = [];
/** What gives the page back. One for all sheets, as the older one may close first. */
let backScroll: (() => void) | null = null;
let backAside: (() => void) | null = null;

/** The page waits while any sheet is open, and everything beside the newest one is inert. */
function hold(doc: Document): void {
  backAside?.();
  const newest = OPEN[OPEN.length - 1];
  backAside = newest ? setAside(newest.panel) : null;
  if (newest && !backScroll) {
    backScroll = keepStyle(doc.documentElement, ['overflow']);
    doc.documentElement.style.overflow = 'hidden';
  } else if (!newest) {
    backScroll?.();
    backScroll = null;
  }
}

/** Opens the panel as a sheet. Returns a function that closes it and puts everything back. */
export function attachSheet(panel: HTMLElement, options: SheetOptions = {}): () => void {
  const doc = panel.ownerDocument;
  const win = doc.defaultView!;
  const root = doc.documentElement;
  const before = doc.activeElement instanceof HTMLElement && doc.activeElement !== doc.body ? doc.activeElement : null;
  const wasHidden = panel.hidden;
  const attributes = ['role', 'aria-modal', 'tabindex', 'popover'].map((name) => [name, panel.getAttribute(name)] as const);
  const backStyle = keepStyle(panel, STYLES);
  const self: Open = { panel };
  let closed = false;
  let pressed: { x: number; y: number } | null = null; // the press began outside: a text selection that ends there does not count

  panel.hidden = false;
  // A dialog while it is open only: the same element may be a plain part of the page on a wide window.
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  if (!panel.hasAttribute('tabindex')) panel.tabIndex = -1;
  for (const [name, value] of [['position', 'fixed'], ['left', '0'], ['right', '0'], ['top', 'auto'], ['width', 'auto'], ['margin-top', '0'], ['margin-bottom', '0'], ['overscroll-behavior', 'contain']] as const) panel.style.setProperty(name, value);
  // In the top layer where popovers exist: no transform, overflow or stacking of the page gets in its way.
  const layered = typeof panel.showPopover === 'function';
  if (layered) {
    panel.setAttribute('popover', 'manual');
    panel.showPopover();
  } else {
    panel.style.zIndex = '2147483646';
  }
  OPEN.push(self);
  hold(doc);

  /** Above the on-screen keyboard, and never taller than what can be seen. */
  function place(): void {
    const seen = win.visualViewport;
    // Zoomed in with two fingers, the visible part is smaller, but there is no keyboard: stay where it is.
    const zoomed = !!seen && Math.abs(seen.scale - 1) > 0.01;
    const height = seen && !zoomed ? seen.height : win.innerHeight;
    const below = seen && !zoomed ? Math.max(0, root.clientHeight - seen.offsetTop - seen.height) : 0;
    panel.style.bottom = `${Math.round(below)}px`;
    panel.style.maxHeight = `${Math.max(0, Math.round(height - PAGE_LEAST))}px`;
  }

  function finish(reason: SheetCloseReason | null): void {
    if (closed) return;
    closed = true;
    OPEN.splice(OPEN.indexOf(self), 1);
    gone.disconnect();
    win.removeEventListener('pointerdown', onPress, true);
    win.removeEventListener('pointerup', onLift, true);
    win.removeEventListener('click', onClick, true);
    win.removeEventListener('keydown', onKey);
    win.removeEventListener('resize', place);
    win.visualViewport?.removeEventListener('resize', place);
    win.visualViewport?.removeEventListener('scroll', place);
    const now = doc.activeElement;
    const ours = !now || now === doc.body || panel.contains(now);
    hold(doc);
    if (layered && panel.isConnected && panel.matches(':popover-open')) panel.hidePopover();
    for (const [name, value] of attributes) {
      if (value === null) panel.removeAttribute(name);
      else panel.setAttribute(name, value);
    }
    panel.hidden = wasHidden;
    backStyle();
    if (ours && before?.isConnected) before.focus({ preventScroll: true });
    if (reason) options.onClose?.(reason);
  }

  const top = () => OPEN[OPEN.length - 1] === self;
  /** Beside the panel. What another part puts over it (a menu opened from inside, a tip) is not the page. */
  const outside = (event: Event) => {
    const at = event.composedPath()[0];
    return at === doc || at === root || at === doc.body || (at instanceof Element && !panel.contains(at) && at.contains(panel)) || onBackdrop(event);
  };
  /** A press on ::backdrop has the panel itself as its target. */
  function onBackdrop(event: Event): boolean {
    if (!(event instanceof MouseEvent) || event.composedPath()[0] !== panel || (!event.clientX && !event.clientY)) return false;
    const box = panel.getBoundingClientRect();
    return event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom;
  }
  function onPress(event: PointerEvent): void {
    pressed = top() && outside(event) ? { x: event.clientX, y: event.clientY } : null;
  }
  /** A finger: Safari sends no click for a tap on the bare page. Where one does follow, it would land on what is behind. */
  function onLift(event: PointerEvent): void {
    const at = pressed;
    if (event.pointerType === 'mouse' || !at) return;
    pressed = null;
    if (!top() || !outside(event) || Math.hypot(event.clientX - at.x, event.clientY - at.y) > MOVE_PX) return;
    swallowClick(win);
    finish('outside');
  }
  // A mouse: on the click, not on the press, for the same reason.
  function onClick(event: Event): void {
    const both = pressed && top() && outside(event);
    pressed = null;
    if (!both) return;
    event.preventDefault();
    event.stopPropagation();
    finish('outside');
  }
  function onKey(event: KeyboardEvent): void {
    if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing || event.keyCode === 229 || !top()) return;
    // A modal dialog opened over it: the browser closes that one, after this.
    if ([...doc.querySelectorAll('dialog:modal')].some((dialog) => !dialog.contains(panel))) return;
    event.preventDefault(); // one press closes one thing
    event.stopImmediatePropagation();
    finish('escape');
  }

  const gone = new MutationObserver(() => {
    if (!panel.isConnected || (layered && !panel.matches(':popover-open'))) finish('removed');
  });
  gone.observe(doc, { childList: true, subtree: true });
  win.addEventListener('pointerdown', onPress, true);
  win.addEventListener('pointerup', onLift, true);
  win.addEventListener('click', onClick, true);
  win.addEventListener('keydown', onKey); // the window, after the document: a menu or a tip opened from inside gets the key first
  win.addEventListener('resize', place);
  win.visualViewport?.addEventListener('resize', place);
  win.visualViewport?.addEventListener('scroll', place);
  place();
  (options.focus ?? panel).focus({ preventScroll: true });
  return () => finish(null);
}

/** Drops the one click that follows a finger lifted just now, if any. The next press is a new one. */
function swallowClick(win: Window): void {
  const drop = (event: MouseEvent) => {
    if (!event.isTrusted || !event.detail) return; // made by code, or by a key
    event.preventDefault();
    event.stopPropagation();
    end();
  };
  const end = () => {
    clearTimeout(late);
    win.removeEventListener('click', drop, true);
    win.removeEventListener('pointerdown', end, true);
  };
  const late = setTimeout(end, 700);
  win.addEventListener('click', drop, true);
  win.addEventListener('pointerdown', end, true);
}

/** Makes everything beside the panel inert, and gives back only what it has changed. */
function setAside(panel: HTMLElement): () => void {
  const changed: HTMLElement[] = [];
  for (let at: Element = panel; at.parentElement; at = at.parentElement) {
    for (const other of at.parentElement.children) {
      // Parts of this library (a tip, a status line) stay usable.
      if (other === at || !(other instanceof HTMLElement) || other.inert || other.dataset['hedonPart'] !== undefined) continue;
      other.inert = true;
      changed.push(other);
    }
  }
  return () => {
    for (const one of changed) one.inert = false;
  };
}
