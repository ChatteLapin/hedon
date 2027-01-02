/**
 * Hands over what the page has made, such as a picture of a table: to the clipboard, to another app, or as a file.
 *
 * It says how that ended and nothing more: what to tell the person is yours. `/files` is the other direction.
 */

/**
 * How it ended.
 * - 'done': copied, or given to the app the person chose.
 * - 'cancelled': the person closed the share menu, or it is still open from an earlier press. Say nothing then.
 * - 'denied': the browser refused. Often it was not called from a press, or too long after one.
 * - 'unavailable': this browser cannot do it. `canCopy()` and `canShare()` tell beforehand.
 * - 'failed': something else went wrong.
 */
export type GiveResult = 'done' | 'cancelled' | 'denied' | 'unavailable' | 'failed';

export type GiveKind = 'text' | 'image';

/** The only image type that every browser takes into the clipboard. */
const PNG = 'image/png';

const nav = (): Partial<Navigator> => (typeof navigator === 'undefined' ? {} : navigator);

/** Whether copying can work here, to decide if a button for it is shown. The browser may still refuse. */
export function canCopy(kind: GiveKind): boolean {
  const clipboard: Partial<Clipboard> | undefined = nav().clipboard; // missing outside https
  if (kind === 'text') return typeof clipboard?.writeText === 'function';
  return typeof clipboard?.write === 'function' && typeof ClipboardItem === 'function' && (ClipboardItem.supports?.(PNG) ?? true);
}

/** Whether the share menu can take this here, to decide if a button for it is shown. */
export function canShare(kind: GiveKind): boolean {
  return takes(kind === 'text' ? { text: 'a' } : { files: [new File(['a'], 'a.png', { type: PNG })] });
}

function takes(data: ShareData): boolean {
  const n = nav();
  if (typeof n.share !== 'function') return false;
  return n.canShare ? n.canShare(data) : !data.files; // browsers without canShare() take no files
}

function ended(error: unknown): GiveResult {
  // Not `instanceof`: the error may come from another window.
  const name = (error as { name?: unknown } | null)?.name;
  return name === 'AbortError' ? 'cancelled' : name === 'NotAllowedError' ? 'denied' : 'failed';
}

/** Copies text. Call it from a press. */
export async function copyText(text: string): Promise<GiveResult> {
  if (!canCopy('text')) return 'unavailable';
  try {
    await navigator.clipboard.writeText(text);
    return 'done';
  } catch (error) {
    return ended(error);
  }
}

/**
 * Copies a PNG image. Call it from a press, before any `await`.
 * If the image is still to be made, give the promise itself: `copyImage(draw())`, not `copyImage(await draw())`. Safari refuses what starts after the press.
 * Rejects only when that promise rejects, with its error.
 */
export async function copyImage(image: Blob | Promise<Blob>): Promise<GiveResult> {
  const made = Promise.resolve(image);
  let broken: { error: unknown } | undefined;
  // This also keeps an image that fails after the browser has refused from being reported as unhandled.
  const watched = made.catch((error: unknown) => {
    broken = { error };
    throw error;
  });
  watched.catch(() => {});
  if (!canCopy('image')) return 'unavailable';
  try {
    await navigator.clipboard.write([new ClipboardItem({ [PNG]: watched })]);
    return 'done';
  } catch (error) {
    if (broken) throw broken.error;
    return ended(error);
  }
}

/**
 * Opens the share menu with text, a link or files. Call it from a press, and have files ready by then: making them first may take too long for the browser.
 * 'done' means that an app took it, not that the person sent it.
 */
export async function share(data: ShareData): Promise<GiveResult> {
  if (!takes(data)) return 'unavailable';
  try {
    await navigator.share(data);
    return 'done';
  } catch (error) {
    // InvalidStateError: a second press while the menu is still open. The first one goes on.
    return (error as { name?: unknown } | null)?.name === 'InvalidStateError' ? 'cancelled' : ended(error);
  }
}

/** A phone may ask the person first, and reads the content only after the answer. */
const KEEP_MS = 5 * 60_000;

/** Saves it as a file. Browsers do not tell whether the person went through with it, so neither does this. */
export function save(content: Blob | string, name: string): void {
  const url = URL.createObjectURL(typeof content === 'string' ? new Blob([content], { type: 'text/plain' }) : content);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), KEEP_MS);
}
