/** A text field that suggests items while typing, and gives the app the chosen item, not just its text. */
import { attachPopover, type Placed } from './popover.js';

export interface AutocompleteOptions<Item> {
  /** The items for this text, best first. Pass `signal` to fetch(): it is aborted when the text changes. */
  source(query: string, signal: AbortSignal): readonly Item[] | Promise<readonly Item[]>;
  /** What a row shows. A string is set as text, never as HTML. */
  renderItem(item: Item, query: string): string | Node;
  /** Neighbouring items with the same group share one heading. null: no heading. */
  groupOf?(item: Item): string | null;
  /** What makes two items the same, such as an id. Default: the item itself. The highlight stays while the items are the same. */
  keyOf?(item: Item): unknown;
  /** An item was chosen. What the field shows then is yours to set. */
  onSelect(item: Item): void;
  /** How long typing must pause, in milliseconds. Default 300. */
  delay?: number;
  /** From how many characters on it searches. Default 2. */
  minLength?: number;
  /** The most items shown. Default 15. */
  limit?: number;
  /** Highlight the first item, so that Enter chooses it. Default false: Enter is the form's until an arrow key was pressed. */
  autoSelectFirst?: boolean;
  labels: {
    /** The name of the list, for screen readers: "Suggestions". */
    list: string;
    loading: string;
    empty: string;
    failed: string;
  };
}

/** Controls inside a row: a press on them is theirs. */
const CONTROLS = 'button, a[href], input, select, textarea, label, summary';

/** Attaches suggestions to the field. Returns a function that takes them off again. */
export function attachAutocomplete<Item>(input: HTMLInputElement, options: AutocompleteOptions<Item>): () => void {
  const { source, renderItem, groupOf = () => null, keyOf = (item: Item) => item, onSelect, delay = 300, minLength = 2, limit = 15, autoSelectFirst = false, labels } = options;
  const doc = input.ownerDocument;
  const id = `hedon-list-${Math.random().toString(36).slice(2, 10)}`;
  let items: readonly Item[] = [];
  let rows: HTMLElement[] = [];
  let active = -1;
  /** The text the items, or the message, belong to. null: none. */
  let answered: string | null = null;
  /** The text waited for: typing has not paused yet, or the answer is on its way. */
  let wanted: string | null = null;
  let failed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let request: AbortController | null = null;
  let closePopover: Placed | null = null;
  let choosing = false;

  const panel = doc.createElement('div');
  panel.dataset['autocomplete'] = '';
  panel.hidden = true;
  panel.tabIndex = -1; // a part that scrolls would be a Tab stop by itself
  const list = doc.createElement('div');
  list.id = id;
  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-label', labels.list);
  const message = doc.createElement('div');
  message.dataset['message'] = '';
  panel.append(message, list);
  // Apart from the panel, as a live region has to be on the page before its text.
  const status = doc.createElement('div');
  status.setAttribute('role', 'status');
  status.style.cssText = 'position:absolute;width:1px;height:1px;margin:-1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap';
  panel.dataset['hedonPart'] = status.dataset['hedonPart'] = '';
  (input.closest('label') ?? input).after(status, panel); // not inside a label, whose text names the field

  const before = new Map<string, string | null>();
  function set(name: string, value: string | null): void {
    if (!before.has(name)) before.set(name, input.getAttribute(name));
    if (value === null) input.removeAttribute(name);
    else input.setAttribute(name, value);
  }
  set('role', 'combobox');
  set('autocomplete', 'off');
  set('aria-autocomplete', 'list');
  set('aria-controls', id);
  set('aria-expanded', 'false');
  set('aria-activedescendant', null);

  const queryNow = () => input.value.trim();
  const isOpen = () => closePopover !== null;

  function open(): void {
    set('aria-expanded', String(items.length > 0));
    if (closePopover) {
      closePopover.place(); // now, as the highlighted row is scrolled into view next
      return;
    }
    panel.style.cssText = `box-sizing:border-box;min-width:${input.offsetWidth}px;overflow:auto`;
    closePopover = attachPopover(input, panel, { onClose: () => { closePopover = null; close(); } });
  }

  /** Closes the list and gives up what is on its way. */
  function close(): void {
    clearTimeout(timer);
    request?.abort();
    request = null;
    wanted = null;
    answered = null;
    failed = false;
    const off = closePopover;
    closePopover = null;
    off?.();
    items = [];
    rows = [];
    active = -1;
    list.replaceChildren();
    say('');
    list.removeAttribute('aria-busy');
    set('aria-expanded', 'false');
    set('aria-activedescendant', null);
  }

  function say(text: string): void {
    message.textContent = text;
    message.hidden = !text;
    list.hidden = !!text;
    status.textContent = text;
  }

  /** The text has changed: wait for a pause, then ask. */
  function onInput(): void {
    if (choosing) return; // the app fills in the field
    const query = queryNow();
    if ([...query].length < minLength) {
      close();
      return;
    }
    if (query === wanted || (query === answered && wanted === null)) return; // only a space was added
    clearTimeout(timer);
    request?.abort();
    request = null;
    if (query === answered) { // typed on and back again: the answer is here already
      wanted = null;
      list.removeAttribute('aria-busy');
      return;
    }
    wanted = query;
    if (isOpen()) waiting();
    timer = setTimeout(ask, delay);
  }

  /** Items stay while the next ones are on their way. A message does not: it was about another text. */
  function waiting(): void {
    if (items.length) {
      list.setAttribute('aria-busy', 'true');
    } else {
      answered = null;
      failed = false;
      say(labels.loading);
    }
  }

  function ask(): void {
    clearTimeout(timer);
    request?.abort();
    const query = queryNow();
    const mine = (request = new AbortController());
    wanted = query;
    const current = () => request === mine;
    const settle = (draw: () => void) => {
      if (!current()) return;
      if (queryNow() !== query) { // the app has changed the text
        close();
        return;
      }
      request = null;
      draw();
    };
    const fail = (error: unknown) => settle(() => {
      console.error(error);
      show(query, [], true);
    });
    const answer = (found: readonly Item[]) => settle(() => {
      try {
        if (!Array.isArray(found)) throw new TypeError('source() must give an array of items');
        show(query, found, false);
      } catch (error) { // also from renderItem and the like: a wait that never ends would tell nothing
        console.error(error);
        show(query, [], true);
      }
    });
    let found: readonly Item[] | Promise<readonly Item[]>;
    try {
      found = source(query, mine.signal);
    } catch (error) {
      fail(error);
      return;
    }
    if (typeof (found as Promise<readonly Item[]> | undefined)?.then !== 'function') {
      answer(found as readonly Item[]);
      return;
    }
    waiting();
    open();
    (found as Promise<readonly Item[]>).then(answer, fail);
  }

  function show(query: string, found: readonly Item[], failure: boolean): void {
    const next = found.slice(0, limit);
    const same = next.length === items.length && next.every((item, i) => Object.is(keyOf(item), keyOf(items[i]!)));
    draw(next, query);
    items = next;
    answered = query;
    wanted = null;
    failed = failure;
    list.removeAttribute('aria-busy');
    say(failed ? labels.failed : items.length ? '' : labels.empty);
    open();
    if (!same) panel.scrollTop = 0;
    highlight(same && active >= 0 ? active : autoSelectFirst && items.length ? 0 : -1);
  }

  function draw(next: readonly Item[], query: string): void {
    const drawn: HTMLElement[] = [];
    const parts: HTMLElement[] = [];
    let group: string | null = null;
    let into: HTMLElement | null = null;
    next.forEach((item, i) => {
      const name = groupOf(item);
      if (name !== group) into = null;
      group = name;
      if (name !== null && !into) {
        into = doc.createElement('div');
        into.setAttribute('role', 'group');
        const heading = doc.createElement('div');
        heading.id = `${id}-g${i}`;
        heading.dataset['heading'] = '';
        heading.setAttribute('role', 'presentation');
        heading.textContent = name;
        into.setAttribute('aria-labelledby', heading.id);
        into.append(heading);
        parts.push(into);
      }
      const row = doc.createElement('div');
      row.id = `${id}-${i}`;
      row.setAttribute('role', 'option');
      row.setAttribute('aria-selected', 'false');
      row.append(renderItem(item, query));
      for (const control of row.querySelectorAll(CONTROLS)) control.setAttribute('tabindex', '-1'); // Tab goes to the next field
      drawn.push(row);
      if (into) into.append(row);
      else parts.push(row);
    });
    rows = drawn;
    list.replaceChildren(...parts);
  }

  function highlight(index: number): void {
    rows[active]?.setAttribute('aria-selected', 'false');
    active = index;
    const row = rows[index];
    set('aria-activedescendant', row?.id ?? null);
    if (!row) return;
    row.setAttribute('aria-selected', 'true');
    if (!isOpen()) return;
    // By hand: scrollIntoView would move the page, too. The first row brings its heading along.
    const box = panel.getBoundingClientRect();
    const r = row.getBoundingClientRect();
    if (index === 0) panel.scrollTop = 0;
    else if (r.top < box.top + panel.clientTop) panel.scrollTop -= box.top + panel.clientTop - r.top;
    else if (r.bottom > box.top + panel.clientTop + panel.clientHeight) panel.scrollTop += r.bottom - (box.top + panel.clientTop + panel.clientHeight);
  }

  function choose(index: number): void {
    const item = items[index]!;
    close();
    choosing = true;
    try {
      onSelect(item);
    } finally {
      choosing = false;
    }
  }

  function onKey(event: KeyboardEvent): void {
    if (event.isComposing || event.keyCode === 229) return;
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
      if (event.key === 'Enter') close(); // it may send the form, too
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (isOpen() && items.length) {
        const step = event.key === 'ArrowDown' ? 1 : -1;
        highlight(active < 0 ? (step > 0 ? 0 : items.length - 1) : (active + step + items.length) % items.length);
      } else if (event.key === 'ArrowDown' && (!isOpen() || failed) && [...queryNow()].length >= minLength) {
        ask();
      } else {
        return;
      }
      event.preventDefault(); // the caret stays
    } else if (event.key === 'Enter') {
      if (isOpen() && wanted === null && active >= 0) {
        event.preventDefault();
        choose(active);
      } else if (wanted !== null && (active >= 0 || autoSelectFirst)) {
        event.preventDefault(); // meant for an item that is not here yet: neither choose nor send the form
      } else {
        close(); // it is the form's, and no list may appear after it was sent
      }
    } else if (event.key === 'Escape' && !isOpen()) {
      close(); // what is on its way is not wanted any more. An open list is closed by the popover
    }
  }

  /** The focus left the field, or a field inside a row. */
  function onBlur(event: FocusEvent): void {
    const to = event.relatedTarget as Node | null;
    if (to && (to === input || panel.contains(to))) return;
    const now = (input.getRootNode() as Document | ShadowRoot).activeElement;
    if (!to && now && (now === input || panel.contains(now))) return; // the whole window lost it
    close();
  }

  function onPress(event: Event): void {
    if (!(event.target as Element).closest('input, select, textarea')) event.preventDefault(); // the field keeps the focus
  }

  function onClick(event: Event): void {
    const target = event.target as Element;
    const row = target.closest<HTMLElement>('[role=option]');
    const control = target.closest(CONTROLS);
    if (!row || (control && row.contains(control))) return;
    const index = rows.indexOf(row);
    if (index >= 0) choose(index);
  }

  input.addEventListener('input', onInput);
  input.addEventListener('keydown', onKey);
  input.addEventListener('blur', onBlur);
  panel.addEventListener('focusout', onBlur);
  panel.addEventListener('mousedown', onPress);
  panel.addEventListener('click', onClick);

  return () => {
    close();
    input.removeEventListener('input', onInput);
    input.removeEventListener('keydown', onKey);
    input.removeEventListener('blur', onBlur);
    panel.remove();
    status.remove();
    for (const [name, value] of before) {
      if (value === null) input.removeAttribute(name);
      else input.setAttribute(name, value);
    }
    before.clear();
  };
}
