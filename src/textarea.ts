/**
 * A textarea that grows with what is written in it, and does not lose it.
 *
 * Nothing unpleasant: no tiny box to scroll in, nothing sent while an input method is still composing,
 * no text lost when the page closes. Only height and overflow are set here; looks are yours.
 */

export interface AttachTextareaOptions {
  /** The smallest height, in rows. Default 3. */
  minRows?: number;
  /** The largest height, as a share of the visible height (without the on-screen keyboard). Default 0.5. */
  maxViewportRatio?: number;
  /** Called on Cmd+Enter or Ctrl+Enter, but not while an input method is composing. */
  onSubmit?: () => void;
  /**
   * Keep what is written on this device under this key, and bring it back into an empty field.
   * No key, no draft. On a shared device, put the person in the key, and call `clearDrafts` on sign-out.
   */
  draftKey?: string;
  /** How long a draft is kept, in days. Default 7. */
  draftDays?: number;
}

export interface TextareaHandle {
  /** Call after setting `value` from code: that fires no input event, so height and draft would not follow. */
  refresh(): void;
  /** Saves the draft now, removes the listeners, and gives the height back to your styles. */
  dispose(): void;
}

const PREFIX = 'hedon:draft:';
const SAVE_MS = 400;
const DAY_MS = 86_400_000;

function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null; // blocked (some private modes, sandboxed frames)
  }
}

// Fields attached now, so that clearDrafts can stop their pending saves.
const LIVE = new Set<{ key: string | null; forget: () => void }>();

/**
 * Removes kept drafts whose key starts with `prefix` (all of them without one). For sign-out.
 * Fields still on the page drop their pending save too, so the text left in them is not written back.
 */
export function clearDrafts(prefix = ''): void {
  for (const f of LIVE) if (f.key !== null && f.key.startsWith(prefix)) f.forget();
  const s = storage();
  if (!s) return;
  try {
    const keys: string[] = [];
    for (let i = 0; i < s.length; i += 1) {
      const k = s.key(i);
      if (k?.startsWith(PREFIX + prefix)) keys.push(k);
    }
    for (const k of keys) s.removeItem(k);
  } catch {
    // nothing to do
  }
}

function readDraft(key: string, days: number): string | null {
  const s = storage();
  if (!s) return null;
  try {
    const raw = s.getItem(PREFIX + key);
    if (!raw) return null;
    const d = JSON.parse(raw) as { text?: unknown; at?: unknown };
    if (typeof d.text !== 'string' || typeof d.at !== 'number' || Date.now() - d.at > days * DAY_MS) {
      s.removeItem(PREFIX + key);
      return null;
    }
    return d.text;
  } catch {
    return null;
  }
}

function writeDraft(key: string, text: string): void {
  const s = storage();
  if (!s) return;
  try {
    if (text === '') s.removeItem(PREFIX + key);
    else s.setItem(PREFIX + key, JSON.stringify({ text, at: Date.now() }));
  } catch {
    // full or blocked: go on without drafts
  }
}

const px = (v: string) => Number.parseFloat(v) || 0;

/**
 * Makes `field` grow with its content, up to a share of the visible height; then it scrolls inside.
 * If the person drags it taller, that height becomes the new smallest one.
 */
export function attachTextarea(field: HTMLTextAreaElement, options: AttachTextareaOptions = {}): TextareaHandle {
  const minRows = Math.max(1, Math.floor(options.minRows ?? 3));
  const ratio = Math.min(1, Math.max(0.1, options.maxViewportRatio ?? 0.5));
  const days = options.draftDays ?? 7;
  const key = options.draftKey;
  const before = { height: field.style.height, overflowY: field.style.overflowY, rows: field.rows };
  field.rows = minRows;

  // Border-box heights in px. rowsHeight: minRows rows as your styles draw them, measured once the field is shown.
  // dragFloor: the height the person dragged to, if any. The floor is the larger of the two.
  let rowsHeight = 0;
  let dragFloor = 0;
  let lastCss = ''; // the inline height we wrote last; a different one was written by a drag of the corner
  let lastWidth = -1;
  const floor = () => Math.max(rowsHeight, dragFloor);

  const measureRows = () => {
    const kept = field.style.height;
    field.style.height = '';
    rowsHeight = field.getBoundingClientRect().height;
    field.style.height = kept;
  };

  // Scroll positions of the page and every scrolling box around the field: measuring shrinks the field for a moment.
  const scrollers = () => {
    const out: [Element, number][] = [];
    for (let e = field.parentElement; e; e = e.parentElement) if (e.scrollTop > 0) out.push([e, e.scrollTop]);
    const page = document.scrollingElement;
    if (page && page.scrollTop > 0 && !out.some(([e]) => e === page)) out.push([page, page.scrollTop]);
    return out;
  };

  const fit = () => {
    const width = field.getBoundingClientRect().width;
    if (!field.isConnected || width === 0) { // hidden: fit again when it is shown (the observer sees that), also at the same width
      lastWidth = -1;
      return;
    }
    if (rowsHeight === 0) measureRows();
    const cs = getComputedStyle(field);
    const borders = px(cs.borderTopWidth) + px(cs.borderBottomWidth);
    const padding = px(cs.paddingTop) + px(cs.paddingBottom);
    const viewport = window.visualViewport?.height ?? window.innerHeight;
    const low = floor();
    const maxHeight = Math.max(low, viewport * ratio);
    const toCss = (borderBox: number) => (cs.boxSizing === 'border-box' ? borderBox : borderBox - borders - padding);
    const kept = scrollers();
    const inner = field.scrollTop;
    const transition = field.style.transition;
    field.style.transition = 'none'; // no animation between the measuring height and the real one
    // Measure from the smallest height, so shrinking works too.
    field.style.height = `${toCss(low)}px`;
    const content = field.scrollHeight + borders; // scrollHeight has the padding, not the border
    field.style.height = `${toCss(Math.min(maxHeight, Math.max(low, content)))}px`;
    lastCss = field.style.height; // as the browser writes it back, to compare with later
    // Decided from what the box became: a max-height in your styles may cut it shorter.
    field.style.overflowY = 'hidden';
    field.style.overflowY = field.scrollHeight > field.clientHeight + 1 ? 'auto' : 'hidden';
    field.scrollTop = inner;
    for (const [e, top] of kept) if (e.scrollTop !== top) e.scrollTop = top;
    lastWidth = width;
    void field.offsetHeight; // apply the height with no transition before it comes back
    field.style.transition = transition;
  };

  // A draft is written only when this field changed it, so a field that was only looked at, or a sign-out that
  // cleared the drafts, is not undone by a save on leaving the page.
  let dirty = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stop = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  };
  const save = () => {
    stop();
    if (key !== undefined && dirty) writeDraft(key, field.value);
    dirty = false;
  };
  const saveSoon = () => {
    if (key === undefined) return;
    dirty = true;
    stop();
    timer = setTimeout(save, SAVE_MS);
  };
  const live = { key: key ?? null, forget: () => { stop(); dirty = false; } };

  const onInput = () => {
    fit();
    saveSoon();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== 'Enter' || !(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return;
    // Safari ends composition before this keydown and reports 229 for it.
    if (e.isComposing || e.keyCode === 229 || !options.onSubmit) return;
    e.preventDefault();
    if (e.repeat) return; // the key is held down: once is enough
    save();
    options.onSubmit();
  };
  const onHide = () => {
    if (document.visibilityState === 'hidden') save();
  };

  // An inline height we did not write is the person dragging the corner (browsers write it there): it becomes the
  // floor, even when the width changed in the same drag. Otherwise a change of width, or being shown, refits.
  // Measured in the next frame: resizing inside the observer's own callback would make it complain of a loop.
  let frame = 0;
  const onResize = () => {
    if (field.style.height !== lastCss && field.style.height !== '') {
      const h = field.getBoundingClientRect().height;
      if (h > 0) dragFloor = h;
      fit();
      return;
    }
    if (field.getBoundingClientRect().width !== lastWidth) fit();
  };
  const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(onResize);
  });

  // Read even into a filled field: that drops a draft that is too old.
  if (key !== undefined) {
    const draft = readDraft(key, days);
    if (draft && field.value === '') {
      field.value = draft;
      // Let the app's own listeners see the restored text.
      field.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }

  field.addEventListener('input', onInput);
  field.addEventListener('keydown', onKey);
  window.visualViewport?.addEventListener('resize', fit);
  window.addEventListener('resize', fit);
  window.addEventListener('pagehide', save);
  document.addEventListener('visibilitychange', onHide);
  fit();
  observer?.observe(field);
  LIVE.add(live);

  let disposed = false;
  return {
    refresh() {
      if (disposed) return;
      fit();
      saveSoon();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      save();
      LIVE.delete(live);
      observer?.disconnect();
      cancelAnimationFrame(frame);
      field.removeEventListener('input', onInput);
      field.removeEventListener('keydown', onKey);
      window.visualViewport?.removeEventListener('resize', fit);
      window.removeEventListener('resize', fit);
      window.removeEventListener('pagehide', save);
      document.removeEventListener('visibilitychange', onHide);
      field.style.height = before.height;
      field.style.overflowY = before.overflowY;
      field.rows = before.rows;
    },
  };
}
