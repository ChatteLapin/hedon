/** Suggests a reload when that would help: a new version, a part that is gone, or trouble with the connection. */
const SECOND = 1000;
const MINUTE = 60 * SECOND;
const FAILURES = 2;
const FAILURES_WITHIN = 10 * SECOND;
const CHECK_EVERY = 15 * MINUTE;
const CHECK_AT_MOST = MINUTE;
const AWAY_FAILURE = MINUTE;
const AWAY_VERSION = 60 * MINUTE;
const WEIGHT = { version: 1, connection: 2, missing: 3 };
export function attachReloadPrompt(host, options) {
    const { currentVersion, latestVersion, labels } = options;
    const doc = host.ownerDocument;
    const win = doc.defaultView;
    let shown = null;
    let failures = [];
    let waiting = null; // to show once online again: a reload while offline would lose the page
    let checks = 0;
    let checkedAt = -Infinity;
    let failureAwayUntil = 0;
    let versionAwayUntil = 0;
    let cameFrom = null;
    let disposed = false;
    // Both are on the page, empty, from the start: a live region that arrives with its text is often not read out.
    const urgent = doc.createElement('div');
    urgent.setAttribute('role', 'alert');
    const calm = doc.createElement('div');
    calm.setAttribute('role', 'status');
    host.append(urgent, calm);
    function show(reason) {
        const now = Date.now();
        if (disposed || now < failureAwayUntil || (reason === 'version' && now < versionAwayUntil))
            return;
        if (win.navigator.onLine === false) {
            if (!waiting || WEIGHT[waiting] < WEIGHT[reason])
                waiting = reason;
            return;
        }
        if (shown && WEIGHT[shown] >= WEIGHT[reason])
            return;
        // One notice taking the place of another: whoever stands on a button stays on the same one.
        const at = [...host.querySelectorAll('[data-reload] button')].indexOf(doc.activeElement);
        empty();
        shown = reason;
        const box = doc.createElement('div');
        box.dataset['reload'] = reason;
        const text = doc.createElement('p');
        text.textContent = labels[reason];
        box.append(text, button(labels.reload, () => (options.onReload ? options.onReload() : win.location.reload())), button(labels.close, close));
        box.addEventListener('focusin', (event) => {
            const from = event.relatedTarget;
            if (from && !box.contains(from))
                cameFrom = from;
        });
        (reason === 'version' ? calm : urgent).append(box);
        if (at >= 0)
            box.querySelectorAll('button')[at].focus({ preventScroll: true });
    }
    function button(label, onClick) {
        const el = doc.createElement('button');
        el.type = 'button';
        el.textContent = label;
        el.addEventListener('click', onClick);
        return el;
    }
    function empty() {
        urgent.replaceChildren();
        calm.replaceChildren();
        shown = null;
    }
    /** Takes the notice away, and the focus back to where it was if it was on the notice. */
    function clear() {
        const inside = urgent.contains(doc.activeElement) || calm.contains(doc.activeElement);
        empty();
        if (inside && cameFrom?.isConnected)
            cameFrom.focus({ preventScroll: true });
        cameFrom = null;
    }
    function close() {
        if (shown === 'version') {
            versionAwayUntil = Date.now() + AWAY_VERSION;
        }
        else {
            failureAwayUntil = Date.now() + AWAY_FAILURE;
            failures = [];
        }
        clear();
    }
    async function check() {
        if (doc.visibilityState !== 'visible' || Date.now() - checkedAt < CHECK_AT_MOST)
            return;
        checkedAt = Date.now();
        const mine = ++checks;
        let latest = null;
        try {
            latest = await latestVersion();
        }
        catch {
            // not known; that is not a new version
        }
        if (disposed || mine !== checks || !latest || !currentVersion)
            return;
        if (latest !== currentVersion)
            show('version');
        else if (shown === 'version')
            clear(); // it was taken back
    }
    function onVisible() {
        void check();
    }
    function onOnline() {
        const reason = waiting;
        waiting = null;
        if (reason)
            show(reason);
    }
    function onOffline() {
        if (!shown)
            return;
        waiting = shown;
        clear();
    }
    const timer = win.setInterval(onVisible, CHECK_EVERY);
    doc.addEventListener('visibilitychange', onVisible);
    win.addEventListener('online', onOnline);
    win.addEventListener('offline', onOffline);
    return {
        reportFailure() {
            const now = Date.now();
            if (disposed || now < failureAwayUntil)
                return;
            failures = [...failures.filter((at) => now - at <= FAILURES_WITHIN), now];
            if (failures.length < FAILURES)
                return;
            failures = [];
            show('connection');
        },
        reportMissingPart() {
            show('missing');
        },
        dispose() {
            if (disposed)
                return;
            disposed = true;
            win.clearInterval(timer);
            doc.removeEventListener('visibilitychange', onVisible);
            win.removeEventListener('online', onOnline);
            win.removeEventListener('offline', onOffline);
            clear();
            urgent.remove();
            calm.remove();
        },
    };
}
