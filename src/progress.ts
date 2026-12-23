/** Says what a long wait is doing: which step is running and how much is left. */

export interface ProgressOptions {
  /**
   * - 'block': the first load. It takes the place of the content, and each step is added below the one before.
   * - 'inline': a refresh. The content stays as it is, with a thin bar and one line of text above it.
   */
  mode: 'block' | 'inline';
  /** What is being waited for, for screen readers: "Loading orders". */
  label: string;
  /** The text for a count. Default "3 / 10". */
  countText?: (done: number, total: number) => string;
}

export interface ProgressHandle {
  /** The next step has started. It starts without a count. */
  step(text: string): void;
  /** How far this step is. A total that is unknown or 0 shows a moving bar without a value. */
  count(done: number, total: number): void;
  /** The wait is over, well or not: takes the bar away and gives the content back. */
  done(): void;
}

/** The bar is never narrower than this, so it can be seen at the start. */
const LEAST = 4;
/** A live region must be on the page, empty, before its first text: text that arrives with it is often not read out. */
const FIRST_TEXT_MS = 100;

export function attachProgress(host: HTMLElement, options: ProgressOptions): ProgressHandle {
  const { mode, label, countText = (done, total) => `${done} / ${total}` } = options;
  const doc = host.ownerDocument;
  const still = doc.defaultView!.matchMedia('(prefers-reduced-motion: reduce)');
  let current: string | null = null;
  let queue: string[] | null = []; // steps given before the live region is ready
  let known = false;
  let ended = false;
  let moving: Animation | null = null;

  const view = doc.createElement('div');
  view.dataset['progress'] = mode;

  const bar = doc.createElement('div');
  bar.setAttribute('role', 'progressbar');
  bar.setAttribute('aria-label', label);
  bar.style.cssText = 'overflow:hidden;height:var(--hedon-bar-size,4px);background:var(--hedon-bar-track,transparent)';
  const fill = doc.createElement('div'); // drawn as a border: forced colours take backgrounds away
  fill.style.cssText = 'border-top:var(--hedon-bar-size,4px) solid var(--hedon-bar,currentColor)';
  bar.append(fill);

  // Only the steps are announced. The count stands outside the live region.
  const steps = doc.createElement('div');
  steps.setAttribute('role', mode === 'block' ? 'log' : 'status');
  const list = doc.createElement('ol');
  if (mode === 'block') steps.append(list);
  const amount = doc.createElement('div');
  amount.dataset['count'] = '';

  if (mode === 'block') {
    view.append(steps, bar, amount);
  } else {
    const line = doc.createElement('div');
    line.style.cssText = 'display:flex;flex-wrap:wrap;justify-content:space-between;column-gap:1em';
    line.append(steps, amount);
    view.append(bar, line);
  }

  const focused = mode === 'block' && host.contains(doc.activeElement) ? (doc.activeElement as HTMLElement) : null; // hiding drops the focus
  const hidden: Array<{ el: HTMLElement | SVGElement; value: string; priority: string }> = [];
  if (mode === 'block') {
    for (const el of host.children as Iterable<HTMLElement | SVGElement>) {
      hidden.push({ el, value: el.style.getPropertyValue('display'), priority: el.style.getPropertyPriority('display') });
      el.style.setProperty('display', 'none', 'important'); // the hidden attribute loses to any display rule
    }
  }
  host.prepend(view);
  still.addEventListener('change', move);
  unknown();
  const timer = setTimeout(() => {
    const texts = queue ?? [];
    queue = null;
    texts.forEach(write);
  }, FIRST_TEXT_MS);

  function write(text: string): void {
    if (mode === 'inline') {
      steps.textContent = text;
      return;
    }
    list.lastElementChild?.removeAttribute('aria-current');
    const item = doc.createElement('li');
    item.textContent = text;
    item.setAttribute('aria-current', 'step');
    list.append(item);
  }

  function unknown(): void {
    known = false;
    for (const name of ['aria-valuemin', 'aria-valuemax', 'aria-valuenow', 'aria-valuetext']) bar.removeAttribute(name);
    amount.textContent = '';
    move();
  }

  /** The bar while there is no value: it travels, or stands still and pale for people who asked for less motion. */
  function move(): void {
    moving?.cancel();
    moving = null;
    if (known || ended) return;
    fill.style.width = still.matches ? '100%' : '40%';
    fill.style.opacity = still.matches ? '0.4' : '';
    if (!still.matches) {
      const way = getComputedStyle(bar).direction === 'rtl' ? -1 : 1; // it starts at the right there
      moving = fill.animate([{ transform: `translateX(${-100 * way}%)` }, { transform: `translateX(${250 * way}%)` }], { duration: 1400, iterations: Infinity, easing: 'ease-in-out' });
    }
  }

  return {
    step(text) {
      if (ended || text === current) return;
      current = text;
      if (queue) queue.push(text);
      else write(text);
      unknown();
    },
    count(done, total) {
      if (ended) return;
      if (!(total > 0 && total < Infinity) || Number.isNaN(done)) {
        if (known) unknown();
        return;
      }
      const now = Math.min(total, Math.max(0, done));
      known = true;
      move();
      const text = countText(now, total);
      bar.setAttribute('aria-valuemin', '0');
      bar.setAttribute('aria-valuemax', String(total));
      bar.setAttribute('aria-valuenow', String(now));
      bar.setAttribute('aria-valuetext', text);
      amount.textContent = text;
      fill.style.opacity = '';
      fill.style.width = `${Math.max(LEAST, (now / total) * 100)}%`;
    },
    done() {
      if (ended) return;
      ended = true;
      clearTimeout(timer);
      move();
      still.removeEventListener('change', move);
      view.remove();
      for (const { el, value, priority } of hidden) {
        // changed by the app in the meantime: that is what it wants now
        if (el.style.getPropertyValue('display') !== 'none' || el.style.getPropertyPriority('display') !== 'important') continue;
        el.style.removeProperty('display');
        if (value) el.style.setProperty('display', value, priority);
        if (!el.getAttribute('style')) el.removeAttribute('style');
      }
      const now = doc.activeElement;
      if (focused?.isConnected && (!now || now === doc.body || now === focused)) focused.focus({ preventScroll: true });
    },
  };
}
