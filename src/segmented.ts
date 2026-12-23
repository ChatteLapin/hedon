/**
 * Choose one of a few options that are all visible (day, week, month).
 *
 * The buttons are toggle buttons in a group (`aria-pressed`), each its own Tab stop. This is not the radio model
 * (one Tab stop and arrow keys): the two are never mixed.
 */

export interface SegmentedOptions<Value extends string> {
  /** The `data-value` of the option chosen now. null: none. */
  value: Value | null;
  /** The person chose another option. Not called for the one already chosen, nor for `set()`. */
  onChange(value: Value): void;
}

export interface SegmentedHandle<Value extends string> {
  readonly value: Value | null;
  /** Choose from code. Also call it, with the same value, after adding or replacing buttons. */
  set(value: Value | null): void;
  /** Stops listening and gives back the attributes it set. `set` does nothing after this. */
  dispose(): void;
}

export function attachSegmented<Value extends string = string>(group: HTMLElement, options: SegmentedOptions<Value>): SegmentedHandle<Value> {
  let value = options.value;
  let disposed = false;
  const before = new Map<Element, Map<string, string | null>>();

  /** Sets an attribute (null removes it), remembering what was there first. */
  function put(el: Element, name: string, next: string | null): void {
    let saved = before.get(el);
    if (!saved) before.set(el, (saved = new Map()));
    if (!saved.has(name)) saved.set(name, el.getAttribute(name));
    write(el, name, next);
  }

  function draw(): void {
    for (const el of before.keys()) if (el !== group && !group.contains(el)) before.delete(el); // replaced buttons
    for (const button of group.querySelectorAll<HTMLButtonElement>('button[data-value]')) {
      const chosen = button.dataset['value'] === value;
      if (!button.hasAttribute('type')) put(button, 'type', 'button'); // the default would submit a form around it
      put(button, 'aria-pressed', String(chosen));
      put(button, 'data-chosen', chosen ? '' : null);
    }
  }

  function onClick(event: Event): void {
    const button = (event.target as Element).closest<HTMLButtonElement>('button[data-value]');
    if (!button || !group.contains(button)) return;
    if (button.matches(':disabled') || button.getAttribute('aria-disabled') === 'true') return;
    const next = button.dataset['value'] as Value;
    if (next === value) return;
    value = next;
    draw();
    options.onChange(next);
  }

  if (group.tagName !== 'FIELDSET') put(group, 'role', 'group'); // a fieldset is a group already
  draw();
  group.addEventListener('click', onClick);

  return {
    get value() {
      return value;
    },
    set(next) {
      if (disposed) return; // an answer that arrives late must not mark buttons that no longer work
      value = next;
      draw();
    },
    dispose() {
      disposed = true;
      group.removeEventListener('click', onClick);
      for (const [el, saved] of before) for (const [name, was] of saved) write(el, name, was);
      before.clear();
    },
  };
}

function write(el: Element, name: string, value: string | null): void {
  if (value === null) el.removeAttribute(name);
  else el.setAttribute(name, value);
}
