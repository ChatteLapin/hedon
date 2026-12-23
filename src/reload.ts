/** Suggests a reload when that would help: a new version, a part that is gone, or trouble with the connection. */

export type ReloadReason = 'connection' | 'missing' | 'version';

export interface ReloadPromptOptions {
  /** The version this page runs. */
  currentVersion: string;
  /** The version on the server now, or null if it cannot be told. Fetch it past the HTTP cache: `{ cache: 'no-store' }`. */
  latestVersion(): Promise<string | null>;
  labels: {
    /** "The connection was lost for a moment. Reloading may help." */
    connection: string;
    /** "This page is out of date and part of it could not be loaded." */
    missing: string;
    /** "A new version is ready." */
    version: string;
    reload: string;
    close: string;
  };
  /** What the reload button does. Default: `location.reload()`. */
  onReload?: () => void;
}

export interface ReloadPromptHandle {
  /** A read failed in a way a reload can fix: no connection, or 502, 503, 504. Not input errors, a plain 500, or requests the app aborted. */
  reportFailure(): void;
  /** A script or style of this version is no longer on the server. */
  reportMissingPart(): void;
  dispose(): void;
}

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const FAILURES = 2;
const FAILURES_WITHIN = 10 * SECOND;
const CHECK_EVERY = 15 * MINUTE;
const CHECK_AT_MOST = MINUTE;
const AWAY_FAILURE = MINUTE;
const AWAY_VERSION = 60 * MINUTE;
const WEIGHT: Record<ReloadReason, number> = { version: 1, connection: 2, missing: 3 };

export function attachReloadPrompt(host: HTMLElement, options: ReloadPromptOptions): ReloadPromptHandle {
  const { currentVersion, latestVersion, labels } = options;
  const doc = host.ownerDocument;
  const win = doc.defaultView!;
  let shown: ReloadReason | null = null;
  let failures: number[] = [];
  let waiting: ReloadReason | null = null; // to show once online again: a reload while offline would lose the page
  let checks = 0;
  let checkedAt = -Infinity;
  let failureAwayUntil = 0;
  let versionAwayUntil = 0;
  let cameFrom: Element | null = null;
  let disposed = false;

  // Both are on the page, empty, from the start: a live region that arrives with its text is often not read out.
  const urgent = doc.createElement('div');
  urgent.setAttribute('role', 'alert');
  const calm = doc.createElement('div');
  calm.setAttribute('role', 'status');
  host.append(urgent, calm);

  function show(reason: ReloadReason): void {
    const now = Date.now();
    if (disposed || now < failureAwayUntil || (reason === 'version' && now < versionAwayUntil)) return;
    if (win.navigator.onLine === false) {
      if (!waiting || WEIGHT[waiting] < WEIGHT[reason]) waiting = reason;
      return;
    }
    if (shown && WEIGHT[shown] >= WEIGHT[reason]) return;
    // One notice taking the place of another: whoever stands on a button stays on the same one.
    const at = [...host.querySelectorAll('[data-reload] button')].indexOf(doc.activeElement as Element);
    empty();
    shown = reason;

    const box = doc.createElement('div');
    box.dataset['reload'] = reason;
    const text = doc.createElement('p');
    text.textContent = labels[reason];
    box.append(text, button(labels.reload, () => (options.onReload ? options.onReload() : win.location.reload())), button(labels.close, close));
    box.addEventListener('focusin', (event) => {
      const from = event.relatedTarget as Element | null;
      if (from && !box.contains(from)) cameFrom = from;
    });
    (reason === 'version' ? calm : urgent).append(box);
    if (at >= 0) box.querySelectorAll('button')[at]!.focus({ preventScroll: true });
  }

  function button(label: string, onClick: () => void): HTMLButtonElement {
    const el = doc.createElement('button');
    el.type = 'button';
    el.textContent = label;
    el.addEventListener('click', onClick);
    return el;
  }

  function empty(): void {
    urgent.replaceChildren();
    calm.replaceChildren();
    shown = null;
  }

  /** Takes the notice away, and the focus back to where it was if it was on the notice. */
  function clear(): void {
    const inside = urgent.contains(doc.activeElement) || calm.contains(doc.activeElement);
    empty();
    if (inside && cameFrom?.isConnected) (cameFrom as HTMLElement).focus({ preventScroll: true });
    cameFrom = null;
  }

  function close(): void {
    if (shown === 'version') {
      versionAwayUntil = Date.now() + AWAY_VERSION;
    } else {
      failureAwayUntil = Date.now() + AWAY_FAILURE;
      failures = [];
    }
    clear();
  }

  async function check(): Promise<void> {
    if (doc.visibilityState !== 'visible' || Date.now() - checkedAt < CHECK_AT_MOST) return;
    checkedAt = Date.now();
    const mine = ++checks;
    let latest: string | null = null;
    try {
      latest = await latestVersion();
    } catch {
      // not known; that is not a new version
    }
    if (disposed || mine !== checks || !latest || !currentVersion) return;
    if (latest !== currentVersion) show('version');
    else if (shown === 'version') clear(); // it was taken back
  }

  function onVisible(): void {
    void check();
  }
  function onOnline(): void {
    const reason = waiting;
    waiting = null;
    if (reason) show(reason);
  }
  function onOffline(): void {
    if (!shown) return;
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
      if (disposed || now < failureAwayUntil) return;
      failures = [...failures.filter((at) => now - at <= FAILURES_WITHIN), now];
      if (failures.length < FAILURES) return;
      failures = [];
      show('connection');
    },
    reportMissingPart() {
      show('missing');
    },
    dispose() {
      if (disposed) return;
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
