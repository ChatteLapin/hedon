/**
 * Choose one of a few options that are all visible (day, week, month).
 *
 * The buttons are toggle buttons in a group (`aria-pressed`), each its own Tab stop. This is not the radio model
 * (one Tab stop and arrow keys): the two are never mixed.
 */
export function attachSegmented(group, options) {
    let value = options.value;
    let disposed = false;
    const before = new Map();
    /** Sets an attribute (null removes it), remembering what was there first. */
    function put(el, name, next) {
        let saved = before.get(el);
        if (!saved)
            before.set(el, (saved = new Map()));
        if (!saved.has(name))
            saved.set(name, el.getAttribute(name));
        write(el, name, next);
    }
    function draw() {
        for (const el of before.keys())
            if (el !== group && !group.contains(el))
                before.delete(el); // replaced buttons
        for (const button of group.querySelectorAll('button[data-value]')) {
            const chosen = button.dataset['value'] === value;
            if (!button.hasAttribute('type'))
                put(button, 'type', 'button'); // the default would submit a form around it
            put(button, 'aria-pressed', String(chosen));
            put(button, 'data-chosen', chosen ? '' : null);
        }
    }
    function onClick(event) {
        const button = event.target.closest('button[data-value]');
        if (!button || !group.contains(button))
            return;
        if (button.matches(':disabled') || button.getAttribute('aria-disabled') === 'true')
            return;
        const next = button.dataset['value'];
        if (next === value)
            return;
        value = next;
        draw();
        options.onChange(next);
    }
    if (group.tagName !== 'FIELDSET')
        put(group, 'role', 'group'); // a fieldset is a group already
    draw();
    group.addEventListener('click', onClick);
    return {
        get value() {
            return value;
        },
        set(next) {
            if (disposed)
                return; // an answer that arrives late must not mark buttons that no longer work
            value = next;
            draw();
        },
        dispose() {
            disposed = true;
            group.removeEventListener('click', onClick);
            for (const [el, saved] of before)
                for (const [name, was] of saved)
                    write(el, name, was);
            before.clear();
        },
    };
}
function write(el, name, value) {
    if (value === null)
        el.removeAttribute(name);
    else
        el.setAttribute(name, value);
}
