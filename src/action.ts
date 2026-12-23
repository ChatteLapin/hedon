/**
 * A button that tells what it is doing.
 *
 * `createAction` is the state (no DOM). `attachAction` draws it without a framework.
 * In React, read it with `useSyncExternalStore(action.subscribe, action.getSnapshot)`.
 */

export type ActionPhase = 'idle' | 'running' | 'cancelling' | 'done' | 'failed';
export type ActionResult = 'done' | 'failed' | 'cancelled' | 'busy';

export interface ActionSnapshot {
  readonly phase: ActionPhase;
  /** The text to show on the button now. */
  readonly label: string;
  /** Work is in progress (running or cancelling). */
  readonly busy: boolean;
  /** A press should do something now. False while busy, and while "done" is shown, so a double press does not start again. */
  readonly pressable: boolean;
  readonly canCancel: boolean;
  /** Why it failed. Only in the `failed` phase. */
  readonly error: string | null;
  /** What the person should know although it worked (see `note()`). Stays until the next start. */
  readonly notice: string | null;
}

export interface ActionContext<Step extends string> {
  /** Aborted when the person cancels. Pass it to fetch() and the like. */
  readonly signal: AbortSignal;
  /** Show another step. Throws if cancelled, so work that cannot watch `signal` still stops between steps. */
  step(name: Step): void;
  /** From here on it cannot be cancelled. Throws if it was cancelled already. Call it right before saving. */
  lock(): void;
  /** It worked, but not quite as asked: "The side photo was not used." Shown with "done" and kept until the next start. */
  note(text: string): void;
  /** The button's text from now on, once this run succeeds: "Make it" → "Choose another". Dropped when it fails or is cancelled. */
  idle(text: string): void;
}

export interface ActionOptions<Step extends string, Input> {
  labels: {
    idle: string;
    /** Shown until the first `step()`. */
    running: string;
    steps?: Record<Step, string>;
    cancelling?: string;
    done: string;
    /** Shown below the button after a cancel, like a notice: "Stopped. Nothing changed." */
    cancelled?: string;
    /** Texts that `idle()` may switch to. List them so the size allows for them from the start. */
    idleOthers?: readonly string[];
  };
  run(context: ActionContext<Step>, input: Input): Promise<unknown>;
  /** Turns an error into a sentence for the person. */
  errorText(error: unknown): string;
  /** Default false: the button is only disabled while running. */
  cancellable?: boolean;
  /**
   * What a cancel does while the work is still winding down.
   * - 'wait' (default): stay busy until it stops, so two runs never overlap.
   * - 'release': free the button at once. For work that cannot stop and whose result is thrown away. Two runs may then
   *   overlap, so `run` must touch nothing shared before `lock()`.
   */
  afterCancel?: 'wait' | 'release';
  /** How long "done" stays, in milliseconds. Default 1600. */
  doneMs?: number;
}

export interface Action<Input> {
  /** Never rejects. Returns 'busy' without running when work is already in progress. */
  start(input: Input): Promise<ActionResult>;
  cancel(): void;
  getSnapshot(): ActionSnapshot;
  subscribe(listener: () => void): () => void;
  /** Every text the button can show (a new array when `idle()` adds one). Lay them out on top of each other to keep the size still. */
  readonly labels: readonly string[];
  readonly cancellable: boolean;
  /** For when the screen goes away: cancels the work (unless it is past `lock()`) and stops telling listeners. It cannot be started again. */
  dispose(): void;
}

export function createAction<Step extends string = never, Input = void>(options: ActionOptions<Step, Input>): Action<Input> {
  const { labels, cancellable = false, afterCancel = 'wait', doneMs = 1600 } = options;
  const cancellingLabel = labels.cancelling ?? labels.running;
  const listeners = new Set<() => void>();
  let controller: AbortController | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let idleLabel = labels.idle;
  const cancelled = { notice: labels.cancelled ?? null };
  let known = [...new Set([labels.idle, ...(labels.idleOthers ?? []), labels.running, ...Object.values<string>(labels.steps ?? {}), ...(cancellable && afterCancel === 'wait' ? [cancellingLabel] : []), labels.done])];
  let disposed = false;
  let locked = false;
  let snapshot = make('idle', labels.idle);

  function make(phase: ActionPhase, label: string, extra: { canCancel?: boolean; error?: string; notice?: string | null } = {}): ActionSnapshot {
    return {
      phase,
      label,
      busy: phase === 'running' || phase === 'cancelling',
      pressable: phase === 'idle' || phase === 'failed',
      canCancel: extra.canCancel ?? false,
      error: extra.error ?? null,
      notice: extra.notice ?? null,
    };
  }

  function show(next: ActionSnapshot): void {
    if (disposed) return;
    snapshot = next;
    for (const listener of [...listeners]) {
      try {
        listener();
      } catch (error) {
        console.error(error); // a broken listener must not leave the button busy forever
      }
    }
  }

  function describe(error: unknown): string {
    try {
      return options.errorText(error);
    } catch {
      return String(error); // a broken errorText must not leave the button busy forever
    }
  }

  async function start(input: Input): Promise<ActionResult> {
    if (disposed || controller) return 'busy';
    clearTimeout(timer);
    const mine = new AbortController();
    controller = mine;
    let label = labels.running;
    locked = false;
    let notice: string | null = null;
    let nextIdle = idleLabel;
    const draw = () => show(make('running', label, { canCancel: cancellable && !locked }));
    const live = () => controller === mine;
    const context: ActionContext<Step> = {
      signal: mine.signal,
      step(name) {
        mine.signal.throwIfAborted();
        if (!live()) return;
        label = options.labels.steps?.[name] ?? label;
        draw();
      },
      lock() {
        mine.signal.throwIfAborted();
        if (!live() || locked) return;
        locked = true;
        draw();
      },
      note(text) {
        if (live()) notice = text;
      },
      idle(text) {
        if (live()) nextIdle = text;
      },
    };
    draw();
    try {
      await options.run(context, input);
    } catch (error) {
      if (!live()) return 'cancelled'; // released by cancel(): the button may belong to a newer run
      controller = null;
      if (mine.signal.aborted) {
        show(make('idle', idleLabel, cancelled));
        return 'cancelled';
      }
      show(make('failed', idleLabel, { error: describe(error) }));
      return 'failed';
    }
    if (!live()) return 'cancelled';
    // Cancelled too late: the work did finish, so say so.
    controller = null;
    idleLabel = nextIdle;
    if (!known.includes(idleLabel)) known = [...known, idleLabel];
    show(make('done', labels.done, { notice }));
    if (!disposed) timer = setTimeout(() => show(make('idle', idleLabel, { notice })), doneMs);
    return 'done';
  }

  return {
    start,
    cancel() {
      if (!controller || !snapshot.canCancel) return;
      const current = controller;
      if (afterCancel === 'release') {
        controller = null;
        show(make('idle', idleLabel, cancelled));
      } else {
        show(make('cancelling', cancellingLabel));
      }
      current.abort();
    },
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    get labels() {
      return known;
    },
    cancellable,
    dispose() {
      disposed = true;
      clearTimeout(timer);
      listeners.clear();
      snapshot = make('idle', idleLabel);
      if (!locked) controller?.abort();
    },
  };
}

export interface AttachActionOptions {
  /** What a press does. Default: start the action. Use it to open a file picker first, for example. */
  onPress?: () => void;
  /** Text of the cancel button. Required when the action is cancellable. */
  cancelLabel?: string;
  /**
   * - 'longest' (default): always as large as the longest text, with the place of the cancel button kept.
   * - 'container': as wide as the host, for narrow places. The host decides the size; nothing is reserved.
   */
  size?: 'longest' | 'container';
  /** Class names for your own styles. `message` is the line below: a failure or a notice (`data-kind`). */
  classes?: { button?: string; cancel?: string; message?: string };
}

/**
 * Draws the action inside `host`: the button, a separate cancel button, the reason for a failure, and a status for
 * screen readers. Only layout is set here; looks are yours. `host` gets `data-phase`.
 * Returns a function that removes what was drawn (the action itself keeps going; use `action.dispose()` to stop it).
 */
export function attachAction(host: HTMLElement, action: Action<void>, options?: AttachActionOptions): () => void;
export function attachAction<Input>(host: HTMLElement, action: Action<Input>, options: AttachActionOptions & { onPress: () => void }): () => void;
export function attachAction(host: HTMLElement, action: Action<never> | Action<void>, options: AttachActionOptions = {}): () => void {
  if (action.cancellable && !options.cancelLabel) throw new Error('attachAction: cancelLabel is required for a cancellable action');
  const doc = host.ownerDocument;
  const fill = options.size === 'container';
  const toggle = (el: HTMLElement, on: boolean, display: string): void => {
    if (fill) el.style.display = on ? display : 'none';
    else el.style.visibility = on ? 'inherit' : 'hidden';
  };
  const press = options.onPress ?? (() => void (action as Action<void>).start());

  const row = doc.createElement('div');
  Object.assign(row.style, { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.5em' });

  const button = doc.createElement('button');
  button.type = 'button';
  if (options.classes?.button) button.className = options.classes.button;
  button.style.touchAction = 'manipulation'; // no double-tap zoom
  if (fill) Object.assign(button.style, { flex: '1 1 0', minWidth: '0' });
  // All texts share one grid cell, so the button is always as large as the longest one.
  const stack = doc.createElement('span');
  stack.style.display = 'inline-grid';
  const texts = new Map<string, HTMLElement>();
  const addTexts = (): void => {
    for (const label of action.labels) {
      if (texts.has(label)) continue;
      const text = doc.createElement('span');
      text.textContent = label;
      text.style.gridArea = '1 / 1';
      stack.append(text);
      texts.set(label, text);
    }
  };
  button.append(stack);
  row.append(button);

  let cancel: HTMLButtonElement | null = null;
  if (action.cancellable) {
    cancel = doc.createElement('button');
    cancel.type = 'button';
    if (options.classes?.cancel) cancel.className = options.classes.cancel;
    cancel.textContent = options.cancelLabel ?? '';
    cancel.style.touchAction = 'manipulation';
    row.append(cancel);
  }

  const message = doc.createElement('p');
  message.id = `action-message-${Math.random().toString(36).slice(2)}`;
  if (options.classes?.message) message.className = options.classes.message;
  message.style.margin = '0.25em 0 0';

  const status = doc.createElement('span');
  status.setAttribute('role', 'status');
  Object.assign(status.style, {
    position: 'absolute', width: '1px', height: '1px', overflow: 'hidden', clipPath: 'inset(50%)', whiteSpace: 'nowrap',
  });

  // The second press of a double press can land on the other button. Ignore it:
  // - in a 'container', whenever "cancel" comes or goes, because the buttons move under the pointer
  // - otherwise only right after a cancel, because the keyboard focus moves to the button
  const SETTLE_MS = 500;
  let cancelShown = false;
  let swappedAt = -Infinity;
  const settled = (): boolean => performance.now() - swappedAt >= SETTLE_MS;

  const draw = (): void => {
    const now = action.getSnapshot();
    if (now.canCancel !== cancelShown) {
      cancelShown = now.canCancel;
      if (fill) swappedAt = performance.now();
    }
    addTexts();
    host.dataset['phase'] = now.phase;
    for (const [label, text] of texts) toggle(text, label === now.label, 'inline');
    button.setAttribute('aria-busy', String(now.busy));
    // Not `disabled`: that would drop the keyboard focus.
    button.setAttribute('aria-disabled', String(!now.pressable));
    if (cancel) {
      if (!now.canCancel && (host.getRootNode() as Document | ShadowRoot).activeElement === cancel) button.focus();
      toggle(cancel, now.canCancel, 'inline-block');
    }
    const below = now.error ?? now.notice;
    message.textContent = below ?? '';
    message.hidden = !below;
    message.dataset['kind'] = now.error ? 'error' : 'notice';
    if (below) button.setAttribute('aria-describedby', message.id);
    else button.removeAttribute('aria-describedby');
    if (now.phase !== 'idle') status.textContent = now.error ?? [now.label, now.notice].filter(Boolean).join(' ');
    else if (!now.notice) status.textContent = '';
    else if (!status.textContent?.includes(now.notice)) status.textContent = now.notice; // else it was said with "done"
  };

  const onPress = (): void => {
    if (action.getSnapshot().pressable && settled()) press();
  };
  const onCancel = (): void => {
    if (fill && !settled()) return;
    swappedAt = performance.now();
    action.cancel();
  };
  button.addEventListener('click', onPress);
  cancel?.addEventListener('click', onCancel);
  const nodes = [row, message, status];
  host.append(...nodes);
  draw();
  const unsubscribe = action.subscribe(draw);

  return () => {
    unsubscribe();
    for (const node of nodes) node.remove();
    delete host.dataset['phase'];
  };
}
