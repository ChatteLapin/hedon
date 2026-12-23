/**
 * Keeps a panel next to its element: menus, suggestion lists, small panels.
 *
 * `placeNear` only places it. `attachPopover` also closes it and gives the focus back.
 */

export interface PlaceOptions {
  /** 'below' (default): under the anchor, or above it where there is more room. 'side': to the right, else to the left, else as 'below'. */
  placement?: 'below' | 'side';
  /** Between the anchor and the panel, in pixels. Default 4. */
  gap?: number;
}

/** 'parent': the panel this one was opened from has closed. 'removed': the anchor or the panel is no longer on the page, or was put away with what is around it (a dialog that closed, a hidden part). */
export type CloseReason = 'outside' | 'escape' | 'scroll' | 'resize' | 'parent' | 'removed';

export interface PopoverOptions extends PlaceOptions {
  /** It has closed by itself. Not called when you close it. */
  onClose(reason: CloseReason): void;
}

/** Closes (or stops), when called. */
export interface Placed {
  (): void;
  /** Places the panel now. It is placed again by itself in the next frame after its size has changed; this is for code that measures it before. */
  place(): void;
}

/** Kept free at the edges of the window. */
const MARGIN = 8;
/** With less room than this beside the anchor, the panel may cover the anchor instead of shrinking further. */
const LEAST_HEIGHT = 120;
const STYLES = ['position', 'left', 'top', 'right', 'bottom', 'margin-left', 'margin-top', 'margin-right', 'margin-bottom', 'max-width', 'max-height', 'z-index'];

/** Places the panel and keeps it there while things scroll and change size. Returns a function that stops and puts the panel back as it was. */
export function placeNear(anchor: Element, panel: HTMLElement, options: PlaceOptions = {}): Placed {
  const { stop, own } = show(panel);
  const place = () => put(anchor, panel, options, own);
  const unwatch = watch(anchor, panel, place, (event) => {
    if (!inside(panel, event.target as Node)) place();
  }, place);
  let stopped = false;
  return Object.assign(() => {
    if (stopped) return;
    stopped = true;
    unwatch();
    stop();
  }, { place: () => { if (!stopped) place(); } });
}

interface Open {
  anchor: Element;
  panel: HTMLElement;
  close(reason: CloseReason): void;
}
/** The open popovers, the newest last. */
const OPEN: Open[] = [];

/** Whether a node belongs to this popover: in its panel, its anchor, or a popover opened from inside it. */
function within(open: Open, node: Node): boolean {
  return inside(open.panel, node) || inside(open.anchor, node) || OPEN.some((other) => other !== open && inside(open.panel, other.anchor) && within(other, node));
}

/** `contains`, also through shadow roots. */
function inside(parent: Node, node: Node | null): boolean {
  for (let at = node; at; at = (at.getRootNode() as ShadowRoot).host ?? null) if (parent.contains(at)) return true;
  return false;
}

/** Whether something around it was put away: a closed dialog, a hidden or an inert part. An anchor hidden by a style alone does not count: it may show on hover only. */
function away(node: Element): boolean {
  for (let at: Element | null = node; at; at = at.parentElement ?? (at.getRootNode() as ShadowRoot).host ?? null) {
    if (at.hasAttribute('inert') || (at !== node && (at.hasAttribute('hidden') || (at.localName === 'dialog' && !at.hasAttribute('open'))))) return true;
  }
  return false;
}

/** The element that has the focus, also inside shadow roots. null: none (the body). */
function focused(doc: Document): Element | null {
  let at = doc.activeElement;
  while (at?.shadowRoot?.activeElement) at = at.shadowRoot.activeElement;
  return at === doc.body ? null : at;
}

/** The document, and the shadow roots around a node: some events do not leave those. */
function roots(node: Node): Node[] {
  const list: Node[] = [node.ownerDocument!];
  for (let root = node.getRootNode(); root instanceof ShadowRoot; root = root.host.getRootNode()) list.push(root);
  return list;
}

/** Opens the panel next to the anchor. Returns a function that closes it. */
export function attachPopover(anchor: HTMLElement, panel: HTMLElement, options: PopoverOptions): Placed {
  const doc = anchor.ownerDocument;
  const win = doc.defaultView!;
  let closed = false;
  let held = false; // the focus was in the panel, and did not leave it for another element
  let touch: number | null = null; // a finger that went down outside
  const { stop, own } = show(panel);
  let at = put(anchor, panel, options, own);
  const place = () => {
    at = put(anchor, panel, options, own);
  };

  const self: Open = { anchor, panel, close: (reason) => finish(reason) };
  OPEN.push(self);

  /** While someone types in it, the on-screen keyboard may resize and scroll the page. The panel follows then. */
  function typing(): boolean {
    const el = focused(doc);
    if (!el || !within(self, el)) return false;
    if (el instanceof HTMLInputElement) return !/^(?:button|checkbox|color|file|image|radio|range|reset|submit)$/.test(el.type);
    return el instanceof HTMLTextAreaElement || (el as HTMLElement).isContentEditable;
  }

  function finish(reason: CloseReason | null): void {
    if (closed) return;
    closed = true;
    OPEN.splice(OPEN.indexOf(self), 1);
    for (const other of [...OPEN]) if (inside(panel, other.anchor)) other.close('parent');
    unwatch();
    gone.disconnect();
    win.removeEventListener('pointerdown', onPress, true);
    win.removeEventListener('pointerup', onLift, true);
    win.removeEventListener('pointercancel', onLift, true);
    doc.removeEventListener('keydown', onKey);
    doc.removeEventListener('focusin', onFocus, true);
    doc.removeEventListener('focusout', onBlur, true);
    const now = focused(doc);
    // With the focus nowhere, only what was in the panel is given back: an app may close it from a blur of the anchor.
    // After Escape always, as some browsers never focus a button that was clicked.
    const ours = now ? inside(panel, now) : held || reason === 'escape';
    stop();
    if (ours) back();
    if (ours && reason === 'outside') again();
    if (reason) options.onClose(reason);
  }
  /** The press that closed it takes the focus away after this, unless it lands on something that keeps it. For a finger, that is just before the click. */
  function again(): void {
    const check = () => {
      if (!focused(doc)) back();
    };
    const end = () => {
      win.removeEventListener('click', end, true);
      clearTimeout(late);
      check();
    };
    setTimeout(check);
    const late = setTimeout(end, 700);
    win.addEventListener('click', end, true);
  }
  function back(): void {
    if (anchor.isConnected) anchor.focus({ preventScroll: true });
  }

  function onPress(event: PointerEvent): void {
    touch = null;
    if (within(self, event.composedPath()[0] as Node)) return;
    if (event.pointerType === 'touch') touch = event.pointerId; // it may be the start of a scroll: wait until it lifts
    else finish('outside');
  }
  function onLift(event: PointerEvent): void {
    if (event.pointerId !== touch) return;
    touch = null;
    if (event.type === 'pointerup') finish('outside');
  }
  function onFocus(event: Event): void {
    held = inside(panel, event.composedPath()[0] as Node);
  }
  function onBlur(event: FocusEvent): void {
    if (event.relatedTarget && !inside(panel, event.relatedTarget as Node)) held = false;
  }
  function onKey(event: KeyboardEvent): void {
    if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
    if (OPEN[OPEN.length - 1] !== self) return;
    event.preventDefault(); // one press closes one thing: not the dialog around it, too
    event.stopImmediatePropagation();
    finish('escape');
  }
  function onScroll(event: Event): void {
    if (!inside(event.target as Node, anchor)) return; // the panel, or another part of the page
    const now = anchor.getBoundingClientRect();
    if (Math.abs(now.left - at.left) < 1 && Math.abs(now.top - at.top) < 1) return; // a scroll from before it opened
    if (typing()) place();
    else finish('scroll');
  }
  function onResize(): void {
    if (typing()) place();
    else finish('resize');
  }

  const unwatch = watch(anchor, panel, place, onScroll, onResize);
  const gone = new MutationObserver(() => {
    if (!anchor.isConnected || !panel.isConnected || away(panel) || (away(anchor) && (!anchor.getClientRects().length || getComputedStyle(anchor).visibility !== 'visible'))) finish('removed');
    else if (panel.hasAttribute('popover') && !panel.matches(':popover-open')) finish('removed'); // moved on the page: that hides it
  });
  for (const root of new Set([...roots(anchor), ...roots(panel)])) gone.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['inert', 'hidden', 'open'] });
  held = inside(panel, focused(doc));
  win.addEventListener('pointerdown', onPress, true); // capture: the press that opens it is past this point already
  win.addEventListener('pointerup', onLift, true);
  win.addEventListener('pointercancel', onLift, true);
  doc.addEventListener('keydown', onKey);
  doc.addEventListener('focusin', onFocus, true);
  doc.addEventListener('focusout', onBlur, true);
  return Object.assign(() => finish(null), { place: () => { if (!closed) place(); } });
}

/** The limits the panel came with, in its style attribute. */
type Own = Record<'max-width' | 'max-height', string>;

/** Takes the panel out of the reach of overflow, transforms and modal dialogs. */
function show(panel: HTMLElement): { stop(): void; own: Own } {
  const styles = STYLES.map((name) => [name, panel.style.getPropertyValue(name), panel.style.getPropertyPriority(name)] as const);
  const wasHidden = panel.hidden;
  const own: Own = { 'max-width': panel.style.maxWidth, 'max-height': panel.style.maxHeight };
  const popover = panel.getAttribute('popover');
  const layered = typeof panel.showPopover === 'function' && !(popover !== null && panel.matches(':popover-open'));
  panel.hidden = false;
  for (const name of STYLES) if (!name.startsWith('max')) panel.style.setProperty(name, name.startsWith('margin') ? '0' : name === 'position' ? 'fixed' : 'auto');
  if (layered) {
    panel.setAttribute('popover', 'manual'); // not 'auto', which would close by rules of its own
    panel.showPopover();
  } else {
    panel.style.zIndex = '2147483647';
  }
  const stop = () => {
    if (layered) {
      if (panel.isConnected && panel.matches(':popover-open')) panel.hidePopover();
      if (popover === null) panel.removeAttribute('popover');
      else panel.setAttribute('popover', popover);
    }
    panel.hidden = wasHidden;
    delete panel.dataset['side'];
    for (const [name, value, priority] of styles) {
      if (value) panel.style.setProperty(name, value, priority);
      else panel.style.removeProperty(name);
    }
    if (!panel.getAttribute('style')) panel.removeAttribute('style');
  };
  return { stop, own };
}

/** Places the panel once. Returns where the anchor was. */
function put(anchor: Element, panel: HTMLElement, options: PlaceOptions, own: Own): DOMRect {
  const { placement = 'below', gap = 4 } = options;
  const at = anchor.getBoundingClientRect();
  if (!anchor.getClientRects().length) return at; // not on the page now: stay
  // With `zoom` in CSS, lengths in styles are multiplied by it, and places on the screen are not.
  const zoom = (panel as { currentCSSZoom?: number }).currentCSSZoom || 1;
  const a = new DOMRect(at.x / zoom, at.y / zoom, at.width / zoom, at.height / zoom);
  const doc = panel.ownerDocument;
  const seen = doc.defaultView!.visualViewport; // without the on-screen keyboard
  const left = (seen?.offsetLeft ?? 0) / zoom + MARGIN;
  const top = (seen?.offsetTop ?? 0) / zoom + MARGIN;
  const right = left + (seen?.width ?? doc.documentElement.clientWidth) / zoom - 2 * MARGIN;
  const bottom = top + (seen?.height ?? doc.documentElement.clientHeight) / zoom - 2 * MARGIN;

  // Its own size, at a place where nothing squeezes it. offsetWidth: an opening animation that scales it does not count.
  const { style } = panel;
  const scrolled = panel.scrollTop;
  style.left = '0px';
  style.top = '0px';
  style.setProperty('max-width', own['max-width']);
  style.setProperty('max-height', own['max-height']);
  if (panel.offsetWidth > right - left) limit(panel, 'max-width', right - left);
  const width = panel.offsetWidth;
  let height = panel.offsetHeight;

  let side: 'below' | 'above' | 'right' | 'left';
  let x: number;
  let y: number;
  if (placement === 'side' && a.right + gap + width <= right) {
    [side, x, y] = ['right', a.right + gap, a.top];
  } else if (placement === 'side' && a.left - gap - width >= left) {
    [side, x, y] = ['left', a.left - gap - width, a.top];
  } else {
    const under = bottom - a.bottom - gap;
    const over = a.top - gap - top;
    side = height <= under || under >= over ? 'below' : 'above';
    const room = Math.min(bottom - top, Math.max(under, over));
    if (height > room && room >= LEAST_HEIGHT) height = limit(panel, 'max-height', room);
    x = getComputedStyle(anchor).direction === 'rtl' ? a.right - width : a.left;
    y = side === 'below' ? a.bottom + gap : a.top - gap - height;
  }
  if (height > bottom - top) height = limit(panel, 'max-height', bottom - top);
  style.left = `${Math.max(left, Math.min(x, right - width))}px`;
  style.top = `${Math.max(top, Math.min(y, bottom - height))}px`;
  if (panel.scrollTop !== scrolled) panel.scrollTop = scrolled;
  panel.dataset['side'] = side;
  return at;
}

/** Limits the outer size, whatever box-sizing says. Returns the height it has then. */
function limit(panel: HTMLElement, name: 'max-width' | 'max-height', size: number): number {
  const s = getComputedStyle(panel);
  const around = name === 'max-width' ? ['padding-left', 'padding-right', 'border-left-width', 'border-right-width'] : ['padding-top', 'padding-bottom', 'border-top-width', 'border-bottom-width'];
  const extra = s.boxSizing === 'border-box' ? 0 : around.reduce((sum, one) => sum + parseFloat(s.getPropertyValue(one)), 0);
  panel.style.setProperty(name, `${Math.max(0, size - extra)}px`);
  return panel.offsetHeight;
}

function watch(anchor: Element, panel: HTMLElement, place: () => void, onScroll: (event: Event) => void, onResize: () => void): () => void {
  const win = panel.ownerDocument.defaultView!;
  const seen = win.visualViewport;
  let frame = 0;
  // In the next frame: placing it may change its size, and an observer must not chase itself.
  const sizes = new ResizeObserver(() => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(place);
  });
  sizes.observe(panel);
  sizes.observe(anchor);
  const scrollers = [win, ...roots(anchor).slice(1)]; // scroll events do not bubble, and stay inside a shadow root
  for (const one of scrollers) one.addEventListener('scroll', onScroll, { capture: true, passive: true });
  win.addEventListener('resize', onResize);
  seen?.addEventListener('resize', place);
  seen?.addEventListener('scroll', place);
  place();
  return () => {
    sizes.disconnect();
    cancelAnimationFrame(frame);
    for (const one of scrollers) one.removeEventListener('scroll', onScroll, { capture: true });
    win.removeEventListener('resize', onResize);
    seen?.removeEventListener('resize', place);
    seen?.removeEventListener('scroll', place);
  };
}
