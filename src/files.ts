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
  /** Also take files pasted anywhere on the page. What a text field can take itself (there is text with them) stays with the field, and editable content keeps every paste. Default false. */
  paste?: boolean;
  /** Return true to refuse for now, for example while the last file is being processed. */
  disabled?(): boolean;
}

/**
 * How `paste()` ended.
 * - 'done': there were files. They went to `onFiles`, `onReject`, or both.
 * - 'nothing': no files in the clipboard.
 * - 'denied': not allowed, or the person closed the browser's question.
 * - 'refused': `disabled()` said so, or the zone is gone.
 * - 'unavailable': this browser cannot do it. `canPasteFiles()` tells beforehand.
 * - 'failed': the clipboard could not be read for another reason.
 */
export type PasteResult = 'done' | 'nothing' | 'denied' | 'refused' | 'unavailable' | 'failed';

export interface FilesHandle {
  /** Opens the file picker. Call it from a press (browsers require one). */
  open(): void;
  /**
   * Takes the image in the clipboard, for devices without a keyboard. Call it from a press, before any `await`: the browser may ask the person first.
   * Works without the `paste` option. Rejects only when `onFiles` or `onReject` throws.
   */
  paste(): Promise<PasteResult>;
  dispose(): void;
}

const hasFiles = (transfer: DataTransfer | null): transfer is DataTransfer => !!transfer && Array.from(transfer.types).includes('Files');

// Dropping a file beside the zone makes the browser leave the page and open it. While any zone is attached, stop that.
const guards = new WeakMap<Window, number>();

// Browsers also offer an image of the page as a file while it is dragged. That is no new file, so remember where a drag began.
const ownDrags = new WeakSet<Window>();
const began = (event: Event): void => void ownDrags.add(event.currentTarget as Window);
const ended = (event: Event): void => void ownDrags.delete(event.currentTarget as Window);
/** The pointer is silent during a drag. When it speaks again the drag is over, also if its element is gone and no dragend came. */
const ENDS = ['dragend', 'pointermove', 'pointerdown'] as const;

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
    view.addEventListener('dragstart', began, true);
    for (const type of ENDS) view.addEventListener(type, ended, true);
  }
  return () => {
    const left = (guards.get(view) ?? 1) - 1;
    guards.set(view, left);
    if (left > 0) return;
    view.removeEventListener('dragover', guard);
    view.removeEventListener('drop', guard);
    view.removeEventListener('dragstart', began, true);
    for (const type of ENDS) view.removeEventListener(type, ended, true);
    ownDrags.delete(view);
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

/** Inputs that take no text, so a paste there is not meant for them. */
const NO_TEXT = new Set(['button', 'checkbox', 'color', 'file', 'image', 'radio', 'range', 'reset', 'submit']);

/** Whether the element with the focus takes this paste itself. */
function isForField(event: ClipboardEvent): boolean {
  const target = event.composedPath()[0];
  if (!(target instanceof Element)) return false;
  if ((target as HTMLElement).isContentEditable) return true;
  const field = target.closest<HTMLInputElement | HTMLTextAreaElement>('input, textarea');
  if (!field || NO_TEXT.has(field.type)) return false;
  // Some browsers put the address of a copied image beside it, and a field takes that as text.
  return ['text/plain', 'text/uri-list'].some((type) => event.clipboardData?.types.includes(type));
}

/** Whether `paste()` can work here, to decide if a button for it is shown. The person may still say no. */
export function canPasteFiles(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.clipboard?.read === 'function';
}

const EXTENSIONS: Readonly<Record<string, string>> = { jpeg: 'jpg', 'svg+xml': 'svg' };

/** One clipboard item is one thing in several types: take the one that fits, or the first, which is then rejected with its reason. */
async function readItem(item: ClipboardItem, rules: FileRules): Promise<File | null> {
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
function outOfReach(zone: HTMLElement, event: Event): boolean {
  if (!zone.getClientRects().length || getComputedStyle(zone).visibility !== 'visible') return true;
  const modals = [...zone.ownerDocument.querySelectorAll('dialog:modal')];
  const front = (event.target as Element).closest?.('dialog:modal'); // null: which of several is in front is not known
  let covered = modals.length > 0;
  for (let at: Element | null = zone; at; at = at.parentElement ?? (at.getRootNode() as ShadowRoot).host ?? null) {
    if (at.hasAttribute('inert')) return true;
    if (front ? at === front : modals.includes(at)) covered = false;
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
    if (event.defaultPrevented || ownDrags.has(view) || !hasFiles(event.dataTransfer)) return;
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
    if (event.defaultPrevented || ownDrags.has(view) || !hasFiles(event.dataTransfer)) return;
    event.preventDefault();
    if (refused()) return;
    const { files, folders } = readTransfer(event.dataTransfer);
    take(files, folders);
  };
  const onPaste = (event: ClipboardEvent): void => {
    if (event.defaultPrevented || isForField(event) || refused() || !hasFiles(event.clipboardData)) return;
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

  const pasteNow = async (): Promise<PasteResult> => {
    if (disposed || refused()) return 'refused';
    if (!canPasteFiles()) return 'unavailable';
    let files: File[];
    try {
      const items = await navigator.clipboard.read();
      files = (await Promise.all(items.map((item) => readItem(item, options)))).filter((file) => file !== null);
    } catch (error) {
      const name = error instanceof DOMException ? error.name : '';
      return name === 'NotAllowedError' ? 'denied' : name === 'DataError' ? 'nothing' : 'failed'; // DataError: an empty clipboard in some browsers
    }
    if (files.length === 0) return 'nothing';
    if (disposed || refused()) return 'refused'; // it may have changed while the browser asked
    take(files);
    return 'done';
  };
  let pasting: Promise<PasteResult> | undefined;

  return {
    open() {
      if (!disposed && !refused()) input.click();
    },
    paste() {
      // A second press while the browser asks joins the first, so nothing is taken twice.
      pasting ??= pasteNow().finally(() => { pasting = undefined; });
      return pasting;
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
