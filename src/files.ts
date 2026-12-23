/**
 * One entry for files that are picked, dropped or pasted.
 *
 * It hands over the `File`s and nothing more: no reading, no sending. The checks look at what a file claims to be
 * (its type and name), so the code that reads the content still has to cope with a wrong one.
 */

export type RejectReason = 'type' | 'empty' | 'size' | 'count' | 'folder';

export interface Rejection {
  /** The file's name, or the folder's. */
  readonly name: string;
  readonly reason: RejectReason;
}

export interface FileRules {
  /** Like the `accept` attribute: 'image/*', 'image/png', '.vrm'. One match is enough. Default: anything. */
  accept?: readonly string[];
  maxBytes?: number;
  /** Default 1. The first ones are taken; the rest are rejected as 'count'. */
  maxFiles?: number;
}

function matches(file: File, accept: readonly string[] | undefined): boolean {
  if (!accept || accept.length === 0) return true;
  const type = file.type.toLowerCase();
  const name = file.name.toLowerCase();
  return accept.some((entry) => {
    const rule = entry.trim().toLowerCase();
    if (rule === '*/*') return true;
    if (rule.startsWith('.')) return name.endsWith(rule);
    if (rule.endsWith('/*')) return type.startsWith(rule.slice(0, -1));
    return type === rule;
  });
}

export function checkFiles(files: Iterable<File>, rules: FileRules): { accepted: File[]; rejected: Rejection[] } {
  const accepted: File[] = [];
  const rejected: Rejection[] = [];
  for (const file of files) {
    const reason: RejectReason | null = !matches(file, rules.accept) ? 'type'
      : file.size === 0 ? 'empty'
      : rules.maxBytes !== undefined && file.size > rules.maxBytes ? 'size'
      : accepted.length >= (rules.maxFiles ?? 1) ? 'count'
      : null;
    if (reason) rejected.push({ name: file.name, reason });
    else accepted.push(file);
  }
  return { accepted, rejected };
}

export interface AttachFilesOptions extends FileRules {
  /** Called only when there is at least one file to hand over. */
  onFiles(files: [File, ...File[]]): void;
  onReject?(rejections: Rejection[]): void;
  /** Also take files pasted anywhere on the page, except while typing in a field. Default false. */
  paste?: boolean;
  /** Return true to refuse for now, for example while the last file is being processed. */
  disabled?(): boolean;
}

export interface FilesHandle {
  /** Opens the file picker. Call it from a press (browsers require one). */
  open(): void;
  dispose(): void;
}

const hasFiles = (transfer: DataTransfer | null): transfer is DataTransfer => !!transfer && Array.from(transfer.types).includes('Files');

// Dropping a file beside the zone makes the browser leave the page and open it. While any zone is attached, stop that.
const guards = new WeakMap<Window, number>();

function guard(event: DragEvent): void {
  if (event.defaultPrevented || !hasFiles(event.dataTransfer)) return;
  const target = event.composedPath()[0];
  if (target instanceof Element && target.closest('input[type="file"]')) return; // the browser takes it there by itself
  event.preventDefault();
  event.dataTransfer.dropEffect = 'none';
}

function holdGuard(view: Window): () => void {
  const count = guards.get(view) ?? 0;
  guards.set(view, count + 1);
  if (count === 0) {
    view.addEventListener('dragover', guard);
    view.addEventListener('drop', guard);
  }
  return () => {
    const left = (guards.get(view) ?? 1) - 1;
    guards.set(view, left);
    if (left > 0) return;
    view.removeEventListener('dragover', guard);
    view.removeEventListener('drop', guard);
  };
}

/** Must run inside the event: the items are gone afterwards. */
function readTransfer(transfer: DataTransfer): { files: File[]; folders: Rejection[] } {
  const files: File[] = [];
  const folders: Rejection[] = [];
  for (const item of Array.from(transfer.items)) {
    if (item.kind !== 'file') continue;
    const entry = item.webkitGetAsEntry?.();
    if (entry?.isDirectory) {
      folders.push({ name: entry.name, reason: 'folder' });
      continue;
    }
    const file = item.getAsFile();
    if (file) files.push(file);
  }
  if (files.length === 0 && folders.length === 0) files.push(...Array.from(transfer.files)); // no items in some browsers
  return { files, folders };
}

function isTyping(event: Event): boolean {
  const target = event.composedPath()[0];
  if (!(target instanceof Element)) return false;
  return target.closest('input, textarea, select') !== null || (target as HTMLElement).isContentEditable === true;
}

/** Whether the person cannot use the zone now: not on screen, inert, or behind a modal dialog. */
function outOfReach(zone: HTMLElement, event: Event): boolean {
  if (!zone.getClientRects().length || getComputedStyle(zone).visibility !== 'visible') return true;
  const { target } = event;
  const all = [...zone.ownerDocument.querySelectorAll('dialog[open]')].filter((el) => el.matches(':modal'));
  const modal = all.find((el) => el === (target as Element).closest?.('dialog')) ?? all[all.length - 1];
  let covered = !!modal;
  for (let at: Element | null = zone; at; at = at.parentElement ?? (at.getRootNode() as ShadowRoot).host ?? null) {
    if (at.hasAttribute('inert')) return true;
    if (at === modal) covered = false;
  }
  return covered;
}

/**
 * Makes `zone` take files. `zone` gets the attribute `data-files-over` while files are held over it; looks are yours.
 * Dropping needs a mouse, so also offer a button that calls `open()`.
 */
export function attachFiles(zone: HTMLElement, options: AttachFilesOptions): FilesHandle {
  const doc = zone.ownerDocument;
  const view = doc.defaultView;
  if (!view) throw new Error('attachFiles: the zone is not in a window');
  const refused = (): boolean => options.disabled?.() ?? false;

  const take = (files: Iterable<File>, folders: Rejection[] = []): void => {
    const { accepted, rejected } = checkFiles(files, options);
    const all = [...folders, ...rejected];
    if (all.length > 0) options.onReject?.(all);
    const [first, ...rest] = accepted;
    if (first) options.onFiles([first, ...rest]);
  };

  const input = doc.createElement('input');
  input.type = 'file';
  input.hidden = true;
  input.multiple = (options.maxFiles ?? 1) > 1;
  if (options.accept) input.accept = options.accept.join(',');
  zone.append(input);

  const stop = (event: Event): void => event.stopPropagation();
  const onChange = (): void => {
    const files = Array.from(input.files ?? []);
    input.value = ''; // so the same file can be picked again
    if (!refused()) take(files);
  };
  // Safari does not say where a dragleave goes to (relatedTarget is null), not even when it goes to a child of the zone.
  // So wait a moment: if it is still over the zone, another dragover follows.
  let leaving: ReturnType<typeof setTimeout> | undefined;
  const mark = (on: boolean): void => {
    clearTimeout(leaving);
    zone.toggleAttribute('data-files-over', on);
  };
  const onOver = (event: DragEvent): void => {
    if (event.defaultPrevented || !hasFiles(event.dataTransfer)) return;
    event.preventDefault();
    const no = refused();
    event.dataTransfer.dropEffect = no ? 'none' : 'copy';
    mark(!no);
  };
  const onLeave = (event: DragEvent): void => {
    if (event.relatedTarget) {
      if (!zone.contains(event.relatedTarget as Node)) mark(false);
    } else {
      clearTimeout(leaving);
      leaving = setTimeout(() => mark(false), 150);
    }
  };
  const onDrop = (event: DragEvent): void => {
    mark(false);
    if (event.defaultPrevented || !hasFiles(event.dataTransfer)) return;
    event.preventDefault();
    if (refused()) return;
    const { files, folders } = readTransfer(event.dataTransfer);
    take(files, folders);
  };
  const onPaste = (event: ClipboardEvent): void => {
    if (event.defaultPrevented || isTyping(event) || refused() || !hasFiles(event.clipboardData)) return;
    if (outOfReach(zone, event)) return;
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
  if (options.paste) doc.addEventListener('paste', onPaste);
  const releaseGuard = holdGuard(view);
  let disposed = false;

  return {
    open() {
      if (!disposed && !refused()) input.click();
    },
    dispose() {
      if (disposed) return;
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
