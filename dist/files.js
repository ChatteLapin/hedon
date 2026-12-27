/**
 * One entry for files that are picked, dropped or pasted.
 *
 * It hands over the `File`s and nothing more: no reading, no sending. The checks look at what a file claims to be
 * (its type and name), so the code that reads the content still has to cope with a wrong one.
 */
function matches(file, accept) {
    if (!accept || accept.length === 0)
        return true;
    const type = file.type.toLowerCase();
    const name = file.name.toLowerCase();
    return accept.some((entry) => {
        const rule = entry.trim().toLowerCase();
        if (rule === '*/*')
            return true;
        if (rule.startsWith('.'))
            return name.endsWith(rule);
        if (rule.endsWith('/*'))
            return type.startsWith(rule.slice(0, -1));
        return type === rule;
    });
}
export function checkFiles(files, rules) {
    const accepted = [];
    const rejected = [];
    for (const file of files) {
        const reason = !matches(file, rules.accept) ? 'type'
            : file.size === 0 ? 'empty'
                : rules.maxBytes !== undefined && file.size > rules.maxBytes ? 'size'
                    : accepted.length >= (rules.maxFiles ?? 1) ? 'count'
                        : null;
        if (reason)
            rejected.push({ name: file.name, reason });
        else
            accepted.push(file);
    }
    return { accepted, rejected };
}
const hasFiles = (transfer) => !!transfer && Array.from(transfer.types).includes('Files');
// Dropping a file beside the zone makes the browser leave the page and open it. While any zone is attached, stop that.
const guards = new WeakMap();
// Browsers also offer an image of the page as a file while it is dragged. That is no new file, so remember where a drag began.
const ownDrags = new WeakSet();
const began = (event) => void ownDrags.add(event.currentTarget);
const ended = (event) => void ownDrags.delete(event.currentTarget);
/** The pointer is silent during a drag. When it speaks again the drag is over, also if its element is gone and no dragend came. */
const ENDS = ['dragend', 'pointermove', 'pointerdown'];
function guard(event) {
    if (event.defaultPrevented || !hasFiles(event.dataTransfer))
        return;
    const target = event.composedPath()[0];
    if (target instanceof Element && target.closest('input[type="file"]'))
        return; // the browser takes it there by itself
    event.preventDefault();
    event.dataTransfer.dropEffect = 'none';
}
function holdGuard(view) {
    const count = guards.get(view) ?? 0;
    guards.set(view, count + 1);
    if (count === 0) {
        view.addEventListener('dragover', guard);
        view.addEventListener('drop', guard);
        view.addEventListener('dragstart', began, true);
        for (const type of ENDS)
            view.addEventListener(type, ended, true);
    }
    return () => {
        const left = (guards.get(view) ?? 1) - 1;
        guards.set(view, left);
        if (left > 0)
            return;
        view.removeEventListener('dragover', guard);
        view.removeEventListener('drop', guard);
        view.removeEventListener('dragstart', began, true);
        for (const type of ENDS)
            view.removeEventListener(type, ended, true);
        ownDrags.delete(view);
    };
}
/** Must run inside the event: the items are gone afterwards. */
function readTransfer(transfer) {
    const files = [];
    const folders = [];
    for (const item of Array.from(transfer.items)) {
        if (item.kind !== 'file')
            continue;
        const entry = item.webkitGetAsEntry?.();
        if (entry?.isDirectory) {
            folders.push({ name: entry.name, reason: 'folder' });
            continue;
        }
        const file = item.getAsFile();
        if (file)
            files.push(file);
    }
    if (files.length === 0 && folders.length === 0)
        files.push(...Array.from(transfer.files)); // no items in some browsers
    return { files, folders };
}
/** Inputs that take no text, so a paste there is not meant for them. */
const NO_TEXT = new Set(['button', 'checkbox', 'color', 'file', 'image', 'radio', 'range', 'reset', 'submit']);
/** Whether the element with the focus takes this paste itself. */
function isForField(event) {
    const target = event.composedPath()[0];
    if (!(target instanceof Element))
        return false;
    if (target.isContentEditable)
        return true;
    const field = target.closest('input, textarea');
    if (!field || NO_TEXT.has(field.type))
        return false;
    // Some browsers put the address of a copied image beside it, and a field takes that as text.
    return ['text/plain', 'text/uri-list'].some((type) => event.clipboardData?.types.includes(type));
}
/** Whether `paste()` can work here, to decide if a button for it is shown. The person may still say no. */
export function canPasteFiles() {
    return typeof navigator !== 'undefined' && typeof navigator.clipboard?.read === 'function';
}
const EXTENSIONS = { jpeg: 'jpg', 'svg+xml': 'svg' };
/** One clipboard item is one thing in several types: take the one that fits, or the first, which is then rejected with its reason. */
async function readItem(item, rules) {
    const types = item.types.filter((type) => !type.startsWith('text/') && !type.startsWith('web '));
    // The clipboard gives no name. Browsers call a pasted image "image.png"; an extension in `accept` needs one too.
    const named = types.map((type) => {
        const [kind = 'file', sub = ''] = type.split('/');
        return new File([], `${kind}.${EXTENSIONS[sub] ?? sub}`, { type });
    });
    const best = named.find((file) => matches(file, rules.accept)) ?? named[0];
    return best ? new File([await item.getType(best.type)], best.name, { type: best.type }) : null;
}
/** Whether the person cannot use the zone now: not on screen, inert, or behind a modal dialog. */
function outOfReach(zone, event) {
    if (!zone.getClientRects().length || getComputedStyle(zone).visibility !== 'visible')
        return true;
    const modals = [...zone.ownerDocument.querySelectorAll('dialog:modal')];
    const front = event.target.closest?.('dialog:modal'); // null: which of several is in front is not known
    let covered = modals.length > 0;
    for (let at = zone; at; at = at.parentElement ?? at.getRootNode().host ?? null) {
        if (at.hasAttribute('inert'))
            return true;
        if (front ? at === front : modals.includes(at))
            covered = false;
    }
    return covered;
}
/**
 * Makes `zone` take files. `zone` gets the attribute `data-files-over` while files are held over it; looks are yours.
 * Dropping needs a mouse, so also offer a button that calls `open()`.
 */
export function attachFiles(zone, options) {
    const doc = zone.ownerDocument;
    const view = doc.defaultView;
    if (!view)
        throw new Error('attachFiles: the zone is not in a window');
    const refused = () => options.disabled?.() ?? false;
    const take = (files, folders = []) => {
        const { accepted, rejected } = checkFiles(files, options);
        const all = [...folders, ...rejected];
        if (all.length > 0)
            options.onReject?.(all);
        const [first, ...rest] = accepted;
        if (first)
            options.onFiles([first, ...rest]);
    };
    const input = doc.createElement('input');
    input.type = 'file';
    input.hidden = true;
    input.multiple = (options.maxFiles ?? 1) > 1;
    if (options.accept)
        input.accept = options.accept.join(',');
    zone.append(input);
    const stop = (event) => event.stopPropagation();
    const onChange = () => {
        const files = Array.from(input.files ?? []);
        input.value = ''; // so the same file can be picked again
        if (!refused())
            take(files);
    };
    // Safari does not say where a dragleave goes to (relatedTarget is null), not even when it goes to a child of the zone.
    // So wait a moment: if it is still over the zone, another dragover follows.
    let leaving;
    const mark = (on) => {
        clearTimeout(leaving);
        zone.toggleAttribute('data-files-over', on);
    };
    const onOver = (event) => {
        if (event.defaultPrevented || ownDrags.has(view) || !hasFiles(event.dataTransfer))
            return;
        event.preventDefault();
        const no = refused();
        event.dataTransfer.dropEffect = no ? 'none' : 'copy';
        mark(!no);
    };
    const onLeave = (event) => {
        if (event.relatedTarget) {
            if (!zone.contains(event.relatedTarget))
                mark(false);
        }
        else {
            clearTimeout(leaving);
            leaving = setTimeout(() => mark(false), 150);
        }
    };
    const onDrop = (event) => {
        mark(false);
        if (event.defaultPrevented || ownDrags.has(view) || !hasFiles(event.dataTransfer))
            return;
        event.preventDefault();
        if (refused())
            return;
        const { files, folders } = readTransfer(event.dataTransfer);
        take(files, folders);
    };
    const onPaste = (event) => {
        if (event.defaultPrevented || isForField(event) || refused() || !hasFiles(event.clipboardData))
            return;
        if (outOfReach(zone, event))
            return;
        const { files, folders } = readTransfer(event.clipboardData);
        event.preventDefault();
        take(files, folders);
    };
    // Otherwise a zone whose own click handler calls open() would call itself without end.
    input.addEventListener('click', stop);
    input.addEventListener('change', onChange);
    zone.addEventListener('dragover', onOver);
    zone.addEventListener('dragleave', onLeave);
    zone.addEventListener('drop', onDrop);
    if (options.paste)
        doc.addEventListener('paste', onPaste);
    const releaseGuard = holdGuard(view);
    let disposed = false;
    const pasteNow = async () => {
        if (disposed || refused())
            return 'refused';
        if (!canPasteFiles())
            return 'unavailable';
        let files;
        try {
            const items = await navigator.clipboard.read();
            files = (await Promise.all(items.map((item) => readItem(item, options)))).filter((file) => file !== null);
        }
        catch (error) {
            const name = error instanceof DOMException ? error.name : '';
            return name === 'NotAllowedError' ? 'denied' : name === 'DataError' ? 'nothing' : 'failed'; // DataError: an empty clipboard in some browsers
        }
        if (files.length === 0)
            return 'nothing';
        if (disposed || refused())
            return 'refused'; // it may have changed while the browser asked
        take(files);
        return 'done';
    };
    let pasting;
    return {
        open() {
            if (!disposed && !refused())
                input.click();
        },
        paste() {
            // A second press while the browser asks joins the first, so nothing is taken twice.
            pasting ??= pasteNow().finally(() => { pasting = undefined; });
            return pasting;
        },
        dispose() {
            if (disposed)
                return;
            disposed = true;
            zone.removeEventListener('dragover', onOver);
            zone.removeEventListener('dragleave', onLeave);
            zone.removeEventListener('drop', onDrop);
            doc.removeEventListener('paste', onPaste);
            mark(false);
            input.removeEventListener('click', stop);
            input.removeEventListener('change', onChange); // the picker may still be open
            input.remove();
            releaseGuard();
        },
    };
}
