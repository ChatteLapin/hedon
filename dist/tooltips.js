/**
 * Short explanations that appear quickly, never go off screen, and can be reached by mouse, touch and keyboard
 * (the title attribute cannot be reached by touch or keyboard).
 *
 * One layer per page. Listeners sit on `root`, so elements added later work too: `data-tip="text"` is enough.
 * The tip cannot be clicked or hovered, so never put links or what the person must know only in it.
 * Only position and visibility are set here; looks are yours (see the README for the attributes to style).
 */
const HOVER_MS = 100;
const HOVER_RICH_MS = 150;
const PRESS_MS = 450;
const MOVE_PX = 10;
const MARGIN = 4; // kept from the edges of the viewport
let count = 0;
// One layer per document, shared by every attachTooltips on it.
const LAYERS = new WeakMap();
function layerFor(doc, className) {
    const known = LAYERS.get(doc);
    if (known) {
        known.users += 1;
        return known.layer;
    }
    const layer = doc.createElement('div');
    layer.id = `hedon-tip-${(count += 1)}`;
    layer.setAttribute('role', 'tooltip');
    layer.className = className;
    layer.hidden = true;
    // In the top layer where popovers exist, so a modal <dialog> or a full-screen element does not cover it.
    if ('showPopover' in layer)
        layer.setAttribute('popover', 'manual');
    // Fixed to the viewport, never in the way of the pointer. Only layout here (it undoes the popover's centring);
    // looks, max-width included, are yours.
    layer.style.cssText = 'position:fixed;inset:auto;left:0;top:0;margin:0;z-index:2147483647;pointer-events:none';
    (doc.body ?? doc.documentElement).append(layer);
    LAYERS.set(doc, { layer, users: 1 });
    return layer;
}
function releaseLayer(doc) {
    const known = LAYERS.get(doc);
    if (!known)
        return;
    known.users -= 1;
    if (known.users > 0)
        return;
    known.layer.remove();
    LAYERS.delete(doc);
}
function setOpen(layer, open) {
    layer.hidden = !open;
    if (!layer.hasAttribute('popover'))
        return;
    try {
        if (open)
            layer.showPopover();
        else
            layer.hidePopover();
    }
    catch {
        // already in that state
    }
}
// aria-describedby is a list of ids: add or take out only ours, keeping what the app put there (even if it changed).
function describe(el, id, on) {
    const ids = (el.getAttribute('aria-describedby') ?? '').split(/\s+/).filter((x) => x && x !== id);
    if (on)
        ids.push(id);
    if (ids.length)
        el.setAttribute('aria-describedby', ids.join(' '));
    else
        el.removeAttribute('aria-describedby');
}
const isTextField = (e) => e instanceof HTMLTextAreaElement || (e instanceof HTMLInputElement && !['button', 'checkbox', 'radio', 'submit', 'reset', 'range', 'color', 'file', 'image'].includes(e.type)) ||
    (e instanceof HTMLElement && e.isContentEditable);
/** Starts the tooltip layer for elements with `data-tip` inside `root`. Returns a function that removes it all. */
export function attachTooltips(root = document, options = {}) {
    const doc = root instanceof Document ? root : root.ownerDocument;
    const gap = options.gap ?? 8;
    const layer = layerFor(doc, options.className ?? '');
    let shownFor = null;
    let byKeyboard = false; // the last focus came from Tab, not from a pointer
    let shownByKeyboard = false;
    let swallowTimer;
    // While a tip is shown, an element taken out of the page takes its tip with it.
    const gone = typeof MutationObserver === 'undefined' ? null : new MutationObserver(() => {
        if (shownFor && !shownFor.isConnected)
            hide();
    });
    let hoverTimer;
    let pressTimer;
    let press = null;
    let swallowClick = false;
    let lastPointer = { x: 0, y: 0 };
    let warmUntil = 0; // just after a tip closed, the next one opens at once (moving across a gap to a neighbour)
    const tipOf = (target) => {
        if (!(target instanceof Element))
            return null;
        const el = target.closest('[data-tip]');
        if (!el || (root instanceof Element && !root.contains(el)))
            return null;
        return el;
    };
    const content = (el) => {
        const rich = options.render?.(el);
        if (rich !== null && rich !== undefined && rich !== '')
            return rich;
        const text = el.getAttribute('data-tip');
        return text ? text : null;
    };
    const place = (el) => {
        const want = (el.getAttribute('data-tip-pos') ?? 'top');
        const page = doc.documentElement;
        const vw = page.clientWidth * (page.currentCSSZoom || 1);
        const vh = page.clientHeight * (page.currentCSSZoom || 1);
        const tip = layer.getBoundingClientRect();
        let a = el.getBoundingClientRect();
        if (want === 'cursor')
            a = new DOMRect(lastPointer.x, lastPointer.y, 0, 0);
        const side0 = want === 'cursor' ? 'bottom' : want;
        const fits = (s) => s === 'top' ? a.top - gap - tip.height >= MARGIN
            : s === 'bottom' ? a.bottom + gap + tip.height <= vh - MARGIN
                : s === 'left' ? a.left - gap - tip.width >= MARGIN
                    : a.right + gap + tip.width <= vw - MARGIN;
        const other = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' };
        const side = fits(side0) || !fits(other[side0]) ? side0 : other[side0];
        let x;
        let y;
        if (side === 'top' || side === 'bottom') {
            x = a.left + a.width / 2 - tip.width / 2;
            y = side === 'top' ? a.top - gap - tip.height : a.bottom + gap;
        }
        else {
            x = side === 'left' ? a.left - gap - tip.width : a.right + gap;
            y = a.top + a.height / 2 - tip.height / 2;
        }
        // Inside the viewport, with the arrow still pointing at the element.
        x = Math.min(Math.max(x, MARGIN), Math.max(MARGIN, vw - MARGIN - tip.width));
        y = Math.min(Math.max(y, MARGIN), Math.max(MARGIN, vh - MARGIN - tip.height));
        const arrow = side === 'top' || side === 'bottom'
            ? Math.min(Math.max(a.left + a.width / 2 - x, 8), tip.width - 8)
            : Math.min(Math.max(a.top + a.height / 2 - y, 8), tip.height - 8);
        // With `zoom` in CSS, lengths in styles are multiplied by it, and places on the screen are not.
        const zoom = layer.currentCSSZoom || 1;
        layer.style.transform = `translate(${Math.round(x / zoom)}px, ${Math.round(y / zoom)}px)`;
        layer.dataset['side'] = side;
        layer.style.setProperty('--hedon-tip-arrow', `${Math.round(arrow / zoom)}px`);
    };
    const hide = () => {
        clearTimeout(hoverTimer);
        if (!shownFor)
            return;
        describe(shownFor, layer.id, false);
        shownFor = null;
        shownByKeyboard = false;
        gone?.disconnect();
        setOpen(layer, false);
        layer.replaceChildren();
        const home = doc.body ?? doc.documentElement;
        if (layer.parentNode !== home)
            home.append(layer);
    };
    const show = (el) => {
        clearTimeout(hoverTimer);
        if (shownFor === el)
            return;
        hide();
        if (!el.isConnected)
            return;
        const c = content(el);
        if (c === null)
            return;
        // Outside a modal dialog everything is inert, also for screen readers: the tip goes in with its element.
        const dialog = el.closest('dialog');
        if (dialog?.matches(':modal'))
            dialog.append(layer);
        layer.replaceChildren(c);
        layer.style.transform = 'translate(-10000px, 0)';
        setOpen(layer, true); // measured before it is placed
        place(el);
        shownFor = el;
        describe(el, layer.id, true);
        gone?.observe(doc, { childList: true, subtree: true });
    };
    // Mouse: after a short wait; to a neighbour at once while one is open.
    const onOver = (e) => {
        if (e.pointerType !== 'mouse')
            return;
        lastPointer = { x: e.clientX, y: e.clientY };
        const el = tipOf(e.target);
        if (!el || el === shownFor)
            return;
        clearTimeout(hoverTimer);
        if (shownFor || Date.now() < warmUntil) {
            show(el);
            return;
        }
        hoverTimer = setTimeout(() => show(el), options.render ? HOVER_RICH_MS : HOVER_MS);
    };
    const onOut = (e) => {
        if (e.pointerType !== 'mouse')
            return;
        const from = tipOf(e.target);
        const to = tipOf(e.relatedTarget);
        if (from && to === from)
            return;
        clearTimeout(hoverTimer);
        if (shownFor && !to) {
            hide();
            warmUntil = Date.now() + 300;
        }
    };
    const onMouseMove = (e) => {
        if (e.pointerType !== 'mouse')
            return;
        lastPointer = { x: e.clientX, y: e.clientY };
        if (shownFor?.getAttribute('data-tip-pos') === 'cursor')
            place(shownFor);
    };
    // Touch and pen: a long press. Moving cancels it. The tip stays after the finger lifts, until the next touch or scroll.
    const endPress = () => {
        clearTimeout(pressTimer);
        if (press && press.el instanceof HTMLElement) {
            const st = press.el.style;
            // Safari keeps user-select as an alias of -webkit-user-select: clear both, then put back what was there.
            st.removeProperty('user-select');
            st.removeProperty('-webkit-user-select');
            if (press.select)
                st.setProperty('user-select', press.select);
            st.removeProperty('-webkit-touch-callout');
            if (press.callout)
                st.setProperty('-webkit-touch-callout', press.callout);
        }
        press = null;
    };
    const onDown = (e) => {
        swallowClick = false;
        clearTimeout(swallowTimer);
        byKeyboard = false;
        if (e.pointerType === 'mouse') {
            hide();
            return;
        }
        if (shownFor)
            hide();
        const el = tipOf(e.target);
        if (!el || (e.target instanceof Element && isTextField(e.target)))
            return;
        endPress();
        // No text selection during the press only. Through setProperty: Safari has no userSelect property to assign.
        const st = el instanceof HTMLElement ? el.style : null;
        const select = st ? st.getPropertyValue('user-select') || st.getPropertyValue('-webkit-user-select') : '';
        const callout = st ? st.getPropertyValue('-webkit-touch-callout') : '';
        st?.setProperty('-webkit-user-select', 'none');
        st?.setProperty('user-select', 'none');
        st?.setProperty('-webkit-touch-callout', 'none'); // iOS: no link preview over the tip
        press = { el, x: e.clientX, y: e.clientY, select, callout };
        pressTimer = setTimeout(() => {
            if (!press)
                return;
            show(press.el);
            swallowClick = shownFor === press.el; // nothing shown (an empty tip): the click is the element's
        }, PRESS_MS);
    };
    const onMove = (e) => {
        if (!press || e.pointerType === 'mouse')
            return;
        if (Math.hypot(e.clientX - press.x, e.clientY - press.y) > MOVE_PX)
            endPress();
    };
    // The click comes right after the finger lifts; if none does (moved away, Android), forget it soon.
    const onUp = () => {
        endPress();
        if (swallowClick) {
            clearTimeout(swallowTimer);
            swallowTimer = setTimeout(() => { swallowClick = false; }, 400);
        }
    };
    // The one click that follows a long press, and only that one.
    const onClick = (e) => {
        if (!swallowClick)
            return;
        swallowClick = false;
        e.preventDefault();
        e.stopPropagation();
    };
    const onContextMenu = (e) => {
        if (press || swallowClick)
            e.preventDefault(); // the long press is ours, not the menu's
    };
    // Keyboard: on focus reached with Tab (not with a click). Escape closes.
    const onFocusIn = (e) => {
        const el = tipOf(e.target);
        if (!el || !(e.target instanceof Element))
            return;
        // Not :focus-visible: text fields match it on a click or tap too.
        if (!byKeyboard)
            return;
        show(el);
        if (shownFor === el)
            shownByKeyboard = true;
    };
    const onFocusOut = (e) => {
        if (shownFor && tipOf(e.target) === shownFor && tipOf(e.relatedTarget) !== shownFor)
            hide();
    };
    const onKey = (e) => {
        swallowClick = false; // a click from Enter or Space is the element's
        if (e.key === 'Tab')
            byKeyboard = true;
        if (e.key === 'Escape' && shownFor) {
            hide();
            e.preventDefault(); // one press closes one thing: not the dialog around it, too
            e.stopPropagation();
        }
    };
    // Tab scrolls a far element into view: a tip shown by keyboard follows it instead of closing.
    const onScroll = () => {
        if (shownFor && shownByKeyboard && shownFor === doc.activeElement)
            place(shownFor);
        else
            hide();
    };
    const target = root;
    const opts = { capture: true };
    target.addEventListener('pointerover', onOver, opts);
    target.addEventListener('pointerout', onOut, opts);
    target.addEventListener('pointermove', onMouseMove, opts);
    doc.addEventListener('pointerdown', onDown, opts);
    doc.addEventListener('pointermove', onMove, opts);
    doc.addEventListener('pointerup', onUp, opts);
    doc.addEventListener('pointercancel', onUp, opts);
    doc.addEventListener('click', onClick, opts);
    doc.addEventListener('contextmenu', onContextMenu, opts);
    target.addEventListener('focusin', onFocusIn, opts);
    target.addEventListener('focusout', onFocusOut, opts);
    doc.addEventListener('keydown', onKey, opts);
    doc.addEventListener('scroll', onScroll, opts);
    doc.defaultView?.addEventListener('resize', onScroll);
    return () => {
        hide();
        endPress();
        target.removeEventListener('pointerover', onOver, opts);
        target.removeEventListener('pointerout', onOut, opts);
        target.removeEventListener('pointermove', onMouseMove, opts);
        doc.removeEventListener('pointerdown', onDown, opts);
        doc.removeEventListener('pointermove', onMove, opts);
        doc.removeEventListener('pointerup', onUp, opts);
        doc.removeEventListener('pointercancel', onUp, opts);
        doc.removeEventListener('click', onClick, opts);
        doc.removeEventListener('contextmenu', onContextMenu, opts);
        target.removeEventListener('focusin', onFocusIn, opts);
        target.removeEventListener('focusout', onFocusOut, opts);
        doc.removeEventListener('keydown', onKey, opts);
        doc.removeEventListener('scroll', onScroll, opts);
        doc.defaultView?.removeEventListener('resize', onScroll);
        clearTimeout(swallowTimer);
        releaseLayer(doc);
    };
}
