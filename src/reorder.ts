/** Changing the order of items, within a list or between groups, with a mouse, a finger or the keyboard. */

export interface ReorderMove {
  id: string;
  /** The `data-group` it goes to. null when there are no groups. */
  toGroup: string | null;
  /** The item it goes before. null: to the end. */
  beforeId: string | null;
}

export interface ReorderPlace {
  id: string;
  group: string | null;
  /** From 1. */
  position: number;
  /** How many items the group has, this one included. */
  count: number;
}

export interface ReorderOptions {
  /** Update your data and draw the list again. The part moves no elements itself. */
  onMove(move: ReorderMove): void;
  /** The part of an item to take it by, such as '.grip'. Without it, the whole item; a finger then has to rest on it first. */
  handle?: string;
  /** Which items and groups, as selectors, when lists with different things are inside each other. Default: all. */
  items?: string;
  groups?: string;
  /** What the keyboard does, said to screen readers: "Tea, picked up. 2 of 5." */
  labels: Record<'picked' | 'moved' | 'dropped' | 'cancelled', (place: ReorderPlace) => string>;
}

interface Place {
  group: string | null;
  beforeId: string | null;
}

interface Slot {
  group: HTMLElement;
  /** null: the end. */
  before: HTMLElement | null;
}

const START = 5;
const REST_MS = 400;
const REST_STILL = 10;
const EDGE = 40;
const SPEED = 12;
const FOCUS_MS = 1000;
/** With how often each was attached: detaching one must not stop another on the same element. */
const CONTAINERS = new Map<HTMLElement, number>();
const CONTROLS = 'button, a[href], input, select, textarea, label, summary, [contenteditable]';

/** Items are the elements with `data-item="id"`, groups those with `data-group="name"`, in one column each. */
export function attachReorder(container: HTMLElement, options: ReorderOptions): () => void {
  const { onMove, handle, labels, items: itemMatch = '[data-item]', groups: groupMatch = '[data-group]' } = options;
  const doc = container.ownerDocument;
  const win = doc.defaultView!;
  /** In a shadow root, the document knows only its host. */
  const root = () => container.getRootNode() as Document | ShadowRoot;
  let press: { pointer: number; id: string; x: number; y: number; touch: boolean; armed: boolean; from: EventTarget; timer?: ReturnType<typeof setTimeout> } | null = null;
  let drag: { ghost: HTMLElement; dx: number; dy: number; x: number; y: number; frame: number; to: Slot | null } | null = null;
  /** Names and ids, not elements: the app may draw the list again at any time. */
  let held: { id: string; at: Place; from: ReorderPlace } | null = null;
  let selecting: Array<[string, string]> | null = null;
  let marked: HTMLElement | null = null;
  let lifted: HTMLElement | null = null;
  let stopFocus: (() => void) | null = null;

  const status = doc.createElement('div');
  status.setAttribute('role', 'status');
  status.style.cssText = 'position:absolute;width:1px;height:1px;margin:-1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap';
  status.dataset['hedonPart'] = '';
  container.after(status);

  CONTAINERS.set(container, (CONTAINERS.get(container) ?? 0) + 1);

  /** Not when it is in a list of its own inside this one. */
  const isOurs = (from: Element | null): boolean => {
    for (let el = from; el; el = el.parentElement) if (CONTAINERS.has(el as HTMLElement)) return el === container;
    return false;
  };
  const named = () => [...(container.matches(groupMatch) ? [container] : []), ...container.querySelectorAll<HTMLElement>(groupMatch)].filter(isOurs);
  /** Not the ones inside the item itself. */
  const groups = (item: HTMLElement): HTMLElement[] => {
    const found = named();
    return found.length ? found.filter((group) => !item.contains(group)) : [container];
  };
  const groupOf = (from: Element, item?: HTMLElement): HTMLElement | null => {
    const found = named();
    if (!found.length) return container;
    for (let el: Element | null = from; el; el = el.parentElement) if (found.includes(el as HTMLElement) && !item?.contains(el)) return el as HTMLElement;
    return null;
  };
  const all = () => [...container.querySelectorAll<HTMLElement>('[data-item]')].filter((el) => el.matches(itemMatch) && isOurs(el.parentElement));
  const itemsOf = (group: HTMLElement) => all().filter((el) => groupOf(el.parentElement!) === group);
  const find = (id: string) => all().find((el) => idOf(el) === id);
  const nameOf = (group: HTMLElement) => group.dataset['group'] ?? null;
  const idOf = (item: HTMLElement) => item.dataset['item']!;

  /** The item this event may take hold of. */
  function grabbed(event: Event): HTMLElement | null {
    const target = event.target as Element;
    const grip = handle ? target.closest(handle) : target;
    const item = grip?.closest<HTMLElement>('[data-item]');
    if (!item || !container.contains(item) || !item.matches(itemMatch) || !isOurs(item.parentElement)) return null;
    if (handle) return item;
    const control = target.closest(CONTROLS);
    return control && control !== item && item.contains(control) ? null : item;
  }

  function lift(item: HTMLElement | null): void {
    if (lifted === item) return;
    lifted?.removeAttribute('data-dragging');
    lifted = item;
    item?.setAttribute('data-dragging', '');
  }

  const isHere = (item: HTMLElement, slot: Slot): boolean => {
    if (groupOf(item) !== slot.group) return false;
    const list = itemsOf(slot.group);
    return (list[list.indexOf(item) + 1] ?? null) === slot.before;
  };

  function mark(item: HTMLElement | null, slot: Slot | null = null): void {
    marked?.removeAttribute('data-drop');
    marked = null;
    if (!item || !slot || isHere(item, slot)) return;
    const rest = itemsOf(slot.group).filter((el) => el !== item);
    marked = slot.before ?? rest[rest.length - 1] ?? slot.group;
    marked.setAttribute('data-drop', slot.before ? 'before' : rest.length ? 'after' : 'into');
  }

  function move(item: HTMLElement, slot: Slot): void {
    if (isHere(item, slot)) return;
    keepFocus(item);
    onMove({ id: idOf(item), toGroup: nameOf(slot.group), beforeId: slot.before ? idOf(slot.before) : null });
  }

  function focusOn(item?: HTMLElement): void {
    (handle ? item?.querySelector<HTMLElement>(handle) : item)?.focus({ preventScroll: true });
  }

  /** The app draws the list again, now or a little later, and the focus may fall out of it. */
  function keepFocus(item: HTMLElement): void {
    stopFocus?.();
    if (!item.contains(root().activeElement)) return;
    const id = idOf(item);
    const check = () => {
      const now = root().activeElement;
      if (now && now !== doc.body) {
        if (!container.contains(now)) stopFocus?.(); // moved on, on purpose
        return;
      }
      focusOn(find(id));
    };
    const redrawn = new MutationObserver(check);
    redrawn.observe(container, { childList: true, subtree: true });
    const timer = setTimeout(() => stopFocus?.(), FOCUS_MS);
    stopFocus = () => {
      redrawn.disconnect();
      clearTimeout(timer);
      stopFocus = null;
    };
  }

  // ---- Mouse and finger ----

  function onDown(event: PointerEvent): void {
    if (press || drag || (event.pointerType === 'mouse' && event.button !== 0)) return;
    const item = grabbed(event);
    if (!item) return;
    if (held) cancelHeld();
    const touch = event.pointerType !== 'mouse';
    press = { pointer: event.pointerId, id: idOf(item), from: event.target!, x: event.clientX, y: event.clientY, touch, armed: !touch || !!handle };
    if (!press.armed) press.timer = setTimeout(() => {
      if (!press) return;
      press.armed = true;
      start(press.x, press.y);
    }, REST_MS);
    if (touch) {
      selection(false);
      // On the element itself: after the list is drawn again, touches still go to the old one.
      press.from.addEventListener('touchmove', onTouchMove as EventListener, { passive: false });
    }
    win.addEventListener('pointermove', onPointerMove);
    win.addEventListener('pointerup', onUp);
    win.addEventListener('pointercancel', onUp);
    win.addEventListener('keydown', onEscape, true);
  }

  function onPointerMove(event: PointerEvent): void {
    if (event.pointerId !== press?.pointer) return;
    if (!press.touch && !(event.buttons & 1)) { // let go where we could not see it, such as in a context menu
      end();
      return;
    }
    const far = Math.hypot(event.clientX - press.x, event.clientY - press.y);
    if (!drag) {
      if (!press.armed) {
        if (far > REST_STILL) end(); // it is scrolling the page
        return;
      }
      if (far <= START) return;
      start(event.clientX, event.clientY);
    }
    if (!drag) return;
    drag.x = event.clientX;
    drag.y = event.clientY;
    follow();
  }

  function onUp(event: PointerEvent): void {
    if (event.pointerId !== press?.pointer) return;
    const done = drag;
    if (done) follow();
    const to = done?.to ?? null;
    const item = press && find(press.id);
    const drop = event.type === 'pointerup';
    end();
    if (!done) return;
    swallowClick();
    if (drop && to && item) move(item, to);
  }

  function onEscape(event: KeyboardEvent): void {
    if (event.key !== 'Escape' || !drag) return;
    event.preventDefault();
    event.stopPropagation();
    end();
    win.addEventListener('pointerup', swallowClick, { once: true });
  }

  function start(x: number, y: number): void {
    const item = find(press!.id);
    if (!item) {
      end();
      return;
    }
    const r = item.getBoundingClientRect();
    const ghost = item.cloneNode(true) as HTMLElement;
    for (const el of [ghost, ...ghost.querySelectorAll('[id], [data-item], [name]')]) {
      el.removeAttribute('id');
      el.removeAttribute('name'); // a checked radio button would uncheck the real one of its group
      el.removeAttribute('data-item');
    }
    ghost.setAttribute('aria-hidden', 'true');
    ghost.dataset['ghost'] = '';
    ghost.inert = true;
    ghost.style.cssText += `;position:fixed;left:0;top:0;margin:0;box-sizing:border-box;width:${r.width}px;height:${r.height}px;pointer-events:none;z-index:2147483647;opacity:0.85`;
    container.append(ghost);
    const base = ghost.getBoundingClientRect(); // not (0, 0) inside a parent with a transform
    drag = { ghost, dx: r.left - press!.x - base.left, dy: r.top - press!.y - base.top, x, y, frame: 0, to: null };
    lift(item);
    selection(false);
    const tick = () => {
      if (!drag) return;
      if (scrollNear(drag.x, drag.y)) follow();
      drag.frame = win.requestAnimationFrame(tick);
    };
    follow();
    drag.frame = win.requestAnimationFrame(tick);
  }

  function follow(): void {
    const item = drag && press && find(press.id);
    if (!drag || !item) return;
    drag.ghost.style.translate = `${drag.x + drag.dx}px ${drag.y + drag.dy}px`;
    drag.to = slotAt(item, drag.x, drag.y);
    mark(item, drag.to);
  }

  /** Before the first item whose middle is below the point; past all of them, the end. */
  function slotAt(item: HTMLElement, x: number, y: number): Slot | null {
    const under = root().elementFromPoint(x, y);
    if (!under || !container.contains(under)) return null;
    const group = groupOf(under, item);
    if (!group || !container.contains(group)) return null;
    const before = itemsOf(group).filter((el) => el !== item).find((el) => {
      const r = el.getBoundingClientRect();
      return y < r.top + r.height / 2;
    });
    return { group, before: before ?? null };
  }

  /** Scrolls what the pointer is near the edge of. Returns whether anything moved. */
  function scrollNear(x: number, y: number): boolean {
    const page = doc.scrollingElement;
    for (let el: Element | null = root().elementFromPoint(x, y) ?? container; el; el = el.parentElement ?? (el.getRootNode() as Partial<ShadowRoot>).host ?? null) {
      const isPage = el === page;
      const r = el.getBoundingClientRect();
      const css = getComputedStyle(el);
      if ((isPage || /auto|scroll/.test(css.overflowY)) && el.scrollHeight > el.clientHeight) {
        const by = pull(y, isPage ? 0 : r.top, isPage ? win.innerHeight : r.bottom, win.innerHeight);
        const was = el.scrollTop;
        if (by) el.scrollTop += by;
        if (el.scrollTop !== was) return true;
      }
      if ((isPage || /auto|scroll/.test(css.overflowX)) && el.scrollWidth > el.clientWidth) {
        const by = pull(x, isPage ? 0 : r.left, isPage ? win.innerWidth : r.right, win.innerWidth);
        const was = el.scrollLeft;
        if (by) el.scrollLeft += by;
        if (el.scrollLeft !== was) return true;
      }
    }
    return false;
  }

  function end(): void {
    clearTimeout(press?.timer);
    press?.from.removeEventListener('touchmove', onTouchMove as EventListener);
    press = null;
    if (drag) {
      win.cancelAnimationFrame(drag.frame);
      drag.ghost.remove();
      drag = null;
      lift(null);
      mark(null);
    }
    selection(true);
    win.removeEventListener('pointermove', onPointerMove);
    win.removeEventListener('pointerup', onUp);
    win.removeEventListener('pointercancel', onUp);
    win.removeEventListener('keydown', onEscape, true);
  }

  /** No text selection while something is held. Through setProperty: Safari has no userSelect property to assign. */
  function selection(on: boolean): void {
    const names = ['user-select', '-webkit-user-select', '-webkit-touch-callout'];
    if (!on && !selecting) {
      selecting = names.map((name) => [name, container.style.getPropertyValue(name)]);
      for (const name of names) container.style.setProperty(name, 'none');
    } else if (on && selecting) {
      for (const [name, value] of selecting) container.style.setProperty(name, value);
      if (!container.getAttribute('style')) container.removeAttribute('style');
      selecting = null;
    }
  }

  function swallowClick(): void {
    const stop = (event: Event) => {
      event.preventDefault();
      event.stopPropagation();
    };
    win.addEventListener('click', stop, { capture: true, once: true });
    setTimeout(() => win.removeEventListener('click', stop, true), 50);
  }

  const onTouchMove = (event: TouchEvent) => {
    if (press?.armed && event.cancelable) event.preventDefault(); // or the list would scroll instead
  };
  const onMenu = (event: Event) => {
    if (press?.touch) event.preventDefault(); // the menu of a long press
  };
  const onNative = (event: Event) => {
    if (press) event.preventDefault(); // the browser's own dragging of links and images
  };

  // ---- Keyboard ----

  const slotsFor = (item: HTMLElement) => groups(item).flatMap((group): Slot[] => [...itemsOf(group).filter((el) => el !== item).map((before) => ({ group, before })), { group, before: null }]);
  const nameSlot = (slot: Slot): Place => ({ group: nameOf(slot.group), beforeId: slot.before && idOf(slot.before) });

  function placeOf(item: HTMLElement, slot: Slot): ReorderPlace {
    const rest = itemsOf(slot.group).filter((el) => el !== item);
    const position = (slot.before ? rest.indexOf(slot.before) : rest.length) + 1;
    return { id: idOf(item), group: nameOf(slot.group), position, count: rest.length + 1 };
  }
  /** The held item and its slot in the list as it is now. */
  function heldNow(): { item: HTMLElement; slots: Slot[]; i: number } | null {
    const item = held && find(held.id);
    if (!held || !item) return null;
    const slots = slotsFor(item);
    const { group, beforeId } = held.at;
    let i = slots.findIndex((slot) => nameOf(slot.group) === group && (slot.before && idOf(slot.before)) === beforeId);
    if (i < 0) i = slots.findIndex((slot) => isHere(item, slot)); // that place is gone
    return i < 0 ? null : { item, slots, i };
  }

  function release(): void {
    held = null;
    lift(null);
    mark(null);
  }
  function cancelHeld(): void {
    if (!held) return;
    const { from } = held;
    release();
    status.textContent = labels.cancelled(from);
  }

  function pickOrDrop(item: HTMLElement): void {
    const now = heldNow();
    if (now) {
      const slot = now.slots[now.i]!;
      release();
      status.textContent = labels.dropped(placeOf(now.item, slot));
      move(now.item, slot);
      return;
    }
    const slot = slotsFor(item).find((one) => isHere(item, one));
    if (!slot) return;
    const from = placeOf(item, slot);
    held = { id: idOf(item), at: nameSlot(slot), from };
    lift(item);
    status.textContent = labels.picked(from);
  }

  function onKey(event: KeyboardEvent): void {
    if (event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === ' ') {
      const item = grabbed(event);
      if (!item || (!handle && event.target !== item) || drag) return;
      event.preventDefault();
      if (!event.repeat) pickOrDrop(item);
      return;
    }
    const now = heldNow();
    if (!now) return;
    if (event.key === 'Escape') {
      event.stopPropagation(); // not the dialog around it, too
      cancelHeld();
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      const slot = now.slots[now.i + (event.key === 'ArrowDown' ? 1 : -1)];
      if (slot) {
        held!.at = nameSlot(slot);
        mark(now.item, slot);
        (marked ?? now.item).scrollIntoView({ block: 'nearest' });
        status.textContent = labels.moved(placeOf(now.item, slot));
      }
    } else return;
    event.preventDefault();
  }
  /** Screen readers press a button without any key: a click with detail 0. */
  const onClick = (event: MouseEvent) => {
    const item = handle && event.detail === 0 && !drag ? grabbed(event) : null;
    if (!item) return;
    event.stopPropagation(); // the row was not clicked
    pickOrDrop(item);
  };
  const onKeyUp = (event: KeyboardEvent) => {
    if (event.key === ' ' && grabbed(event) && (handle || event.target === grabbed(event))) event.preventDefault(); // or a button would be clicked
  };
  /** A little later: drawing the list again takes the focus away, too, and it is given back at once. */
  const onBlur = () => {
    if (held) setTimeout(() => {
      if (held && doc.hasFocus() && !find(held.id)?.contains(root().activeElement)) cancelHeld();
    });
  };

  /** The app has drawn the list again in the middle of a move. */
  const redrawn = new MutationObserver(() => {
    if (press && drag) {
      const item = find(press.id);
      if (!item) {
        end();
        return;
      }
      if (!drag.ghost.isConnected) container.append(drag.ghost);
      lift(item);
      follow();
    } else if (held) {
      const now = heldNow();
      if (!now) {
        cancelHeld();
        return;
      }
      held.at = nameSlot(now.slots[now.i]!);
      lift(now.item);
      mark(now.item, now.slots[now.i]);
      if (!root().activeElement || root().activeElement === doc.body) focusOn(now.item);
    }
  });
  redrawn.observe(container, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-item', 'data-group'] });

  container.addEventListener('pointerdown', onDown);
  container.addEventListener('touchmove', onTouchMove, { passive: false });
  container.addEventListener('contextmenu', onMenu);
  container.addEventListener('dragstart', onNative);
  container.addEventListener('keydown', onKey);
  container.addEventListener('keyup', onKeyUp);
  container.addEventListener('click', onClick);
  container.addEventListener('focusout', onBlur);

  let detached = false;
  return () => {
    end();
    release();
    stopFocus?.();
    redrawn.disconnect();
    if (detached) return;
    detached = true;
    const others = CONTAINERS.get(container)! - 1;
    if (others) CONTAINERS.set(container, others);
    else CONTAINERS.delete(container);
    status.remove();
    container.removeEventListener('pointerdown', onDown);
    container.removeEventListener('touchmove', onTouchMove);
    container.removeEventListener('contextmenu', onMenu);
    container.removeEventListener('dragstart', onNative);
    container.removeEventListener('keydown', onKey);
    container.removeEventListener('keyup', onKeyUp);
    container.removeEventListener('click', onClick);
    container.removeEventListener('focusout', onBlur);
  };
}

/** How far to scroll for a point near an edge, in one frame. */
function pull(at: number, from: number, to: number, window: number): number {
  const start = Math.max(0, from) + EDGE;
  const end = Math.min(window, to) - EDGE;
  const by = at < start ? at - start : at > end ? at - end : 0;
  return by && Math.sign(by) * Math.max(1, Math.min(1, Math.abs(by) / EDGE) * SPEED);
}

/** Drops the click that follows a drag, such as selecting text inside a row that can be clicked. */
export function attachClickGuard(element: HTMLElement, options: { threshold?: number } = {}): () => void {
  const { threshold = START } = options;
  const win = element.ownerDocument.defaultView!;
  let from: { x: number; y: number } | null = null;
  let moved = false;

  const onDown = (event: PointerEvent) => {
    from = { x: event.clientX, y: event.clientY };
    moved = false;
  };
  const onMove = (event: PointerEvent) => {
    if (from && Math.hypot(event.clientX - from.x, event.clientY - from.y) > threshold) moved = true;
  };
  const onUp = () => {
    from = null;
  };
  const onClick = (event: MouseEvent) => {
    if (!moved || event.detail === 0) return; // detail 0: from the keyboard or from code
    moved = false;
    event.preventDefault();
    event.stopPropagation();
  };
  element.addEventListener('pointerdown', onDown, true);
  win.addEventListener('pointermove', onMove, true);
  win.addEventListener('pointerup', onUp, true);
  win.addEventListener('pointercancel', onUp, true);
  element.addEventListener('click', onClick, true);
  return () => {
    element.removeEventListener('pointerdown', onDown, true);
    win.removeEventListener('pointermove', onMove, true);
    win.removeEventListener('pointerup', onUp, true);
    win.removeEventListener('pointercancel', onUp, true);
    element.removeEventListener('click', onClick, true);
  };
}
