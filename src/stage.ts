/** Looking closely at an image inside a frame: zoom and move with a mouse, a trackpad, fingers or keys. */

import { keepStyle } from './style.js';

export interface ImageStageState {
  /** 1 is the image's actual size. */
  scale: number;
  fitted: boolean;
}

export interface ImageStageOptions {
  /** The frame is part of a page that scrolls: the wheel zooms only with Cmd/Ctrl or a trackpad pinch, and one finger scrolls the page until the image is zoomed. Default false. */
  embedded?: boolean;
  /** The scale has changed, also when the image has loaded. For your own buttons and percentage. */
  onChange?(state: ImageStageState): void;
}

export interface ImageStageHandle {
  fit(): void;
  actualSize(): void;
  /** Around the middle of the frame. 1.25 is one step in, 0.8 one step out. */
  zoomBy(factor: number): void;
  dispose(): void;
}

const MOST = 8;
const TAP_MS = 300;
const TAP_NEAR = 30;
const TAP_STILL = 10;
const CONTROLS = 'button, a[href], input, select, textarea, label, summary, [role=button], [role=link], [tabindex]';

/** `host` is the frame. The first `img` in it is the image; anything else in it is yours. */
export function attachImageStage(host: HTMLElement, options: ImageStageOptions = {}): ImageStageHandle {
  const { embedded = false, onChange } = options;
  const img = host.querySelector('img');
  if (!img) throw new Error('attachImageStage: there is no img in the host');
  const hostStyle = keepStyle(host, ['overflow-x', 'overflow-y', 'position', 'touch-action']);
  const imgStyle = img.getAttribute('style');
  const tabindex = host.getAttribute('tabindex');

  let natural = { w: 0, h: 0 };
  let scale = 1;
  let x = 0;
  let y = 0;
  let fitted = true;
  let told = '';
  const fingers = new Map<number, { x: number; y: number }>();
  let press: { x: number; y: number; at: number; moved: boolean } | null = null;
  let tap: { x: number; y: number; at: number } | null = null;
  let byMouse = true;
  let gesture = 1;

  const fitScale = () => Math.min(1, host.clientWidth / natural.w, host.clientHeight / natural.h);
  /** Actual size is always within reach, however large the image. */
  const mostScale = () => Math.max(1, fitScale() * MOST);
  const ready = () => natural.w > 0 && natural.h > 0 && host.clientWidth > 0 && host.clientHeight > 0;

  function draw(): void {
    if (!ready()) return;
    x = keep(x, natural.w * scale, host.clientWidth);
    y = keep(y, natural.h * scale, host.clientHeight);
    img!.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
    host.style.touchAction = embedded && fitted ? 'pan-x pan-y' : 'none';
    host.toggleAttribute('data-zoomed', !fitted);
    const now = `${scale} ${fitted}`;
    if (now === told) return;
    told = now;
    onChange?.({ scale, fitted });
  }

  function fit(): void {
    if (!ready()) return;
    fitted = true;
    scale = fitScale();
    draw();
  }

  /** The point of the image under (px, py) stays there. */
  function zoomTo(next: number, px = host.clientWidth / 2, py = host.clientHeight / 2): void {
    if (!ready() || !(next > 0)) return;
    const least = fitScale();
    const to = Math.min(mostScale(), Math.max(least, next));
    x = px - ((px - x) / scale) * to;
    y = py - ((py - y) / scale) * to;
    scale = to;
    fitted = to <= least * 1.0001;
    draw();
  }

  function clear(): void {
    host.removeAttribute('data-zoomed');
    host.removeAttribute('data-dragging');
    hostStyle();
    restore(img!, 'style', imgStyle);
  }

  function load(): void {
    // Safari gives the size an SVG is drawn at, so it is measured without the page's limits.
    img!.style.cssText = `${imgStyle ?? ''};position:absolute;width:auto;height:auto;max-width:none;max-height:none`;
    void img!.offsetWidth;
    natural = { w: img!.naturalWidth, h: img!.naturalHeight };
    restore(img!, 'style', imgStyle);
    if (!natural.w || !natural.h) { // broken, or an SVG file without a size: left as the page shows it
      clear();
      return;
    }
    host.style.overflow = 'hidden';
    if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
    img!.style.cssText = `${imgStyle ?? ''};position:absolute;left:0;top:0;margin:0;width:${natural.w}px;height:${natural.h}px;max-width:none;max-height:none;transform-origin:0 0;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none`;
    fit();
  }

  function resized(): void {
    if (!ready()) return;
    if (fitted || scale <= fitScale()) fit();
    else draw();
  }

  /** A place on the screen, inside the frame. */
  function at(event: { clientX: number; clientY: number }): { x: number; y: number } {
    const r = host.getBoundingClientRect();
    return { x: event.clientX - r.left - host.clientLeft, y: event.clientY - r.top - host.clientTop };
  }
  function onControl(event: Event): boolean {
    const control = (event.target as Element).closest(CONTROLS);
    return !!control && control !== host && host.contains(control);
  }

  function toggle(p: { x: number; y: number }): void {
    if (fitted) zoomTo(Math.max(1, fitScale() * 2), p.x, p.y);
    else fit();
  }

  function onWheel(event: WheelEvent): void {
    if (!ready() || (embedded && !event.ctrlKey && !event.metaKey)) return;
    event.preventDefault();
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? host.clientHeight : 1;
    const by = Math.max(-100, Math.min(100, event.deltaY * unit));
    const p = at(event);
    // A pinch on a trackpad comes as small steps with ctrlKey set.
    zoomTo(scale * Math.exp(-by * (event.ctrlKey && Math.abs(by) < 50 ? 0.01 : 0.002)), p.x, p.y);
  }

  function onDown(event: PointerEvent): void {
    if (onControl(event) || (event.pointerType === 'mouse' && event.button !== 0)) return;
    byMouse = event.pointerType === 'mouse';
    const p = at(event);
    fingers.set(event.pointerId, p);
    press = fingers.size === 1 ? { ...p, at: event.timeStamp, moved: false } : null;
  }

  function onMove(event: PointerEvent): void {
    const from = fingers.get(event.pointerId);
    if (!from) return;
    if (byMouse && !(event.buttons & 1)) { // let go where we could not see it, such as in a context menu
      onUp(event);
      return;
    }
    const p = at(event);
    if (press && !press.moved && Math.hypot(p.x - press.x, p.y - press.y) > TAP_STILL) {
      press.moved = true;
      // Not before: a click would go to the frame instead of what is in it. A finger is captured by itself.
      if (byMouse) host.setPointerCapture(event.pointerId);
    }
    const others = [...fingers].filter(([id]) => id !== event.pointerId).map(([, q]) => q);
    fingers.set(event.pointerId, p);
    if (!others.length) {
      if (fitted) return;
      host.setAttribute('data-dragging', '');
      x += p.x - from.x;
      y += p.y - from.y;
      draw();
      return;
    }
    const other = others[0]!;
    const before = Math.hypot(from.x - other.x, from.y - other.y);
    const after = Math.hypot(p.x - other.x, p.y - other.y);
    x += (p.x - from.x) / 2;
    y += (p.y - from.y) / 2;
    zoomTo(before > 0 ? (scale * after) / before : scale, (p.x + other.x) / 2, (p.y + other.y) / 2);
  }

  function onUp(event: PointerEvent): void {
    if (!fingers.delete(event.pointerId)) return;
    if (!fingers.size) host.removeAttribute('data-dragging');
    const p = at(event);
    const still = event.type === 'pointerup' && press && !press.moved && event.timeStamp - press.at < TAP_MS;
    press = null;
    if (!still || byMouse) {
      tap = null;
      return;
    }
    // Double taps by hand: not every browser turns them into a dblclick.
    if (tap && event.timeStamp - tap.at < TAP_MS && Math.hypot(p.x - tap.x, p.y - tap.y) < TAP_NEAR) {
      tap = null;
      toggle(p);
    } else {
      tap = { ...p, at: event.timeStamp };
    }
  }

  function onDouble(event: MouseEvent): void {
    if (byMouse && !onControl(event)) toggle(at(event));
  }

  /** With touch-action alone, two fingers could still scroll an embedded frame. */
  function onTouchMove(event: TouchEvent): void {
    if (event.cancelable && fingers.size && (event.touches.length > 1 || !fitted || !embedded)) event.preventDefault();
  }

  /** Safari on a Mac: a trackpad pinch has events of its own. */
  function onGesture(event: Event): void {
    if (fingers.size) return;
    event.preventDefault();
    const { scale: now, clientX, clientY } = event as Event & { scale: number; clientX: number; clientY: number };
    if (event.type === 'gesturestart') {
      gesture = scale;
      return;
    }
    const p = at({ clientX, clientY });
    zoomTo(gesture * now, p.x, p.y);
  }

  function onKey(event: KeyboardEvent): void {
    if (event.target !== host || event.ctrlKey || event.metaKey || event.altKey) return;
    const { key } = event;
    if (key === '+' || key === '=') zoomTo(scale * 1.25);
    else if (key === '-' || key === '_') zoomTo(scale / 1.25);
    else if (key === '0') fit();
    else if (key.startsWith('Arrow') && !fitted) { // while it fits, the arrows are the page's
      if (key === 'ArrowLeft') x += host.clientWidth / 8;
      if (key === 'ArrowRight') x -= host.clientWidth / 8;
      if (key === 'ArrowUp') y += host.clientHeight / 8;
      if (key === 'ArrowDown') y -= host.clientHeight / 8;
      draw();
    } else return;
    event.preventDefault();
  }

  const onDrag = (event: Event) => event.preventDefault(); // the browser's own dragging of images

  if (tabindex === null) host.tabIndex = 0;
  const sizes = new ResizeObserver(resized);
  sizes.observe(host);
  img.addEventListener('load', load);
  img.addEventListener('error', load);
  img.addEventListener('dragstart', onDrag);
  host.addEventListener('wheel', onWheel, { passive: false });
  host.addEventListener('pointerdown', onDown);
  host.addEventListener('pointermove', onMove);
  host.addEventListener('pointerup', onUp);
  host.addEventListener('pointercancel', onUp);
  host.addEventListener('dblclick', onDouble);
  host.addEventListener('touchmove', onTouchMove, { passive: false });
  host.addEventListener('gesturestart', onGesture);
  host.addEventListener('gesturechange', onGesture);
  host.addEventListener('keydown', onKey);
  if (img.complete) load();

  return {
    fit,
    actualSize: () => zoomTo(1),
    zoomBy: (factor) => zoomTo(scale * factor),
    dispose() {
      sizes.disconnect();
      img.removeEventListener('load', load);
      img.removeEventListener('error', load);
      img.removeEventListener('dragstart', onDrag);
      host.removeEventListener('wheel', onWheel);
      host.removeEventListener('pointerdown', onDown);
      host.removeEventListener('pointermove', onMove);
      host.removeEventListener('pointerup', onUp);
      host.removeEventListener('pointercancel', onUp);
      host.removeEventListener('dblclick', onDouble);
      host.removeEventListener('touchmove', onTouchMove);
      host.removeEventListener('gesturestart', onGesture);
      host.removeEventListener('gesturechange', onGesture);
      host.removeEventListener('keydown', onKey);
      clear();
      restore(host, 'tabindex', tabindex);
    },
  };
}

/** Centred when smaller than the frame, else no gap at the edges. */
function keep(offset: number, size: number, frame: number): number {
  return size <= frame ? (frame - size) / 2 : Math.min(0, Math.max(frame - size, offset));
}

function restore(el: Element, name: string, value: string | null): void {
  if (value !== null) el.setAttribute(name, value);
  // Asked for first: after changes through el.style, removing alone leaves style="" behind.
  else if (el.hasAttribute(name)) el.removeAttribute(name);
}
