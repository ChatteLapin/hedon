/**
 * A button that tells what it is doing.
 *
 * `createAction` is the state (no DOM). `attachAction` draws it without a framework.
 * In React, read it with `useSyncExternalStore(action.subscribe, action.getSnapshot)`.
 */
export function createAction(options) {
    const { labels, cancellable = false, afterCancel = 'wait', doneMs = 1600 } = options;
    const cancellingLabel = labels.cancelling ?? labels.running;
    const listeners = new Set();
    let controller = null;
    let timer;
    let idleLabel = labels.idle;
    const cancelled = { notice: labels.cancelled ?? null };
    let known = [...new Set([labels.idle, ...(labels.idleOthers ?? []), labels.running, ...Object.values(labels.steps ?? {}), ...(cancellable && afterCancel === 'wait' ? [cancellingLabel] : []), labels.done])];
    let disposed = false;
    let locked = false;
    let snapshot = make('idle', labels.idle);
    function make(phase, label, extra = {}) {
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
    function show(next) {
        if (disposed)
            return;
        snapshot = next;
        for (const listener of [...listeners]) {
            try {
                listener();
            }
            catch (error) {
                console.error(error); // a broken listener must not leave the button busy forever
            }
        }
    }
    function describe(error) {
        try {
            return options.errorText(error);
        }
        catch {
            return String(error); // a broken errorText must not leave the button busy forever
        }
    }
    async function start(input) {
        if (disposed || controller)
            return 'busy';
        clearTimeout(timer);
        const mine = new AbortController();
        controller = mine;
        let label = labels.running;
        locked = false;
        let notice = null;
        let nextIdle = idleLabel;
        const draw = () => show(make('running', label, { canCancel: cancellable && !locked }));
        const live = () => controller === mine;
        const context = {
            signal: mine.signal,
            step(name) {
                mine.signal.throwIfAborted();
                if (!live())
                    return;
                label = options.labels.steps?.[name] ?? label;
                draw();
            },
            lock() {
                mine.signal.throwIfAborted();
                if (!live() || locked)
                    return;
                locked = true;
                draw();
            },
            note(text) {
                if (live())
                    notice = text;
            },
            idle(text) {
                if (live())
                    nextIdle = text;
            },
        };
        draw();
        try {
            await options.run(context, input);
        }
        catch (error) {
            if (!live())
                return 'cancelled'; // released by cancel(): the button may belong to a newer run
            controller = null;
            if (mine.signal.aborted) {
                show(make('idle', idleLabel, cancelled));
                return 'cancelled';
            }
            show(make('failed', idleLabel, { error: describe(error) }));
            return 'failed';
        }
        if (!live())
            return 'cancelled';
        // Cancelled too late: the work did finish, so say so.
        controller = null;
        idleLabel = nextIdle;
        if (!known.includes(idleLabel))
            known = [...known, idleLabel];
        show(make('done', labels.done, { notice }));
        if (!disposed)
            timer = setTimeout(() => show(make('idle', idleLabel, { notice })), doneMs);
        return 'done';
    }
    return {
        start,
        cancel() {
            if (!controller || !snapshot.canCancel)
                return;
            const current = controller;
            if (afterCancel === 'release') {
                controller = null;
                show(make('idle', idleLabel, cancelled));
            }
            else {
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
            if (!locked)
                controller?.abort();
        },
    };
}
export function attachAction(host, action, options = {}) {
    if (action.cancellable && !options.cancelLabel)
        throw new Error('attachAction: cancelLabel is required for a cancellable action');
    const doc = host.ownerDocument;
    const fill = options.size === 'container';
    const toggle = (el, on, display) => {
        if (fill)
            el.style.display = on ? display : 'none';
        else
            el.style.visibility = on ? 'inherit' : 'hidden';
    };
    const press = options.onPress ?? (() => void action.start());
    const row = doc.createElement('div');
    Object.assign(row.style, { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.5em' });
    const button = doc.createElement('button');
    button.type = 'button';
    if (options.classes?.button)
        button.className = options.classes.button;
    button.style.touchAction = 'manipulation'; // no double-tap zoom
    if (fill)
        Object.assign(button.style, { flex: '1 1 0', minWidth: '0' });
    // All texts share one grid cell, so the button is always as large as the longest one.
    const stack = doc.createElement('span');
    stack.style.display = 'inline-grid';
    const texts = new Map();
    const addTexts = () => {
        for (const label of action.labels) {
            if (texts.has(label))
                continue;
            const text = doc.createElement('span');
            text.textContent = label;
            text.style.gridArea = '1 / 1';
            stack.append(text);
            texts.set(label, text);
        }
    };
    button.append(stack);
    row.append(button);
    let cancel = null;
    if (action.cancellable) {
        cancel = doc.createElement('button');
        cancel.type = 'button';
        if (options.classes?.cancel)
            cancel.className = options.classes.cancel;
        cancel.textContent = options.cancelLabel ?? '';
        cancel.style.touchAction = 'manipulation';
        row.append(cancel);
    }
    const message = doc.createElement('p');
    message.id = `action-message-${Math.random().toString(36).slice(2)}`;
    if (options.classes?.message)
        message.className = options.classes.message;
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
    const settled = () => performance.now() - swappedAt >= SETTLE_MS;
    const draw = () => {
        const now = action.getSnapshot();
        if (now.canCancel !== cancelShown) {
            cancelShown = now.canCancel;
            if (fill)
                swappedAt = performance.now();
        }
        addTexts();
        host.dataset['phase'] = now.phase;
        for (const [label, text] of texts)
            toggle(text, label === now.label, 'inline');
        button.setAttribute('aria-busy', String(now.busy));
        // Not `disabled`: that would drop the keyboard focus.
        button.setAttribute('aria-disabled', String(!now.pressable));
        if (cancel) {
            if (!now.canCancel && host.getRootNode().activeElement === cancel)
                button.focus();
            toggle(cancel, now.canCancel, 'inline-block');
        }
        const below = now.error ?? now.notice;
        message.textContent = below ?? '';
        message.hidden = !below;
        message.dataset['kind'] = now.error ? 'error' : 'notice';
        if (below)
            button.setAttribute('aria-describedby', message.id);
        else
            button.removeAttribute('aria-describedby');
        if (now.phase !== 'idle')
            status.textContent = now.error ?? [now.label, now.notice].filter(Boolean).join(' ');
        else if (!now.notice)
            status.textContent = '';
        else if (!status.textContent?.includes(now.notice))
            status.textContent = now.notice; // else it was said with "done"
    };
    const onPress = () => {
        if (action.getSnapshot().pressable && settled())
            press();
    };
    const onCancel = () => {
        if (fill && !settled())
            return;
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
        for (const node of nodes)
            node.remove();
        delete host.dataset['phase'];
    };
}
