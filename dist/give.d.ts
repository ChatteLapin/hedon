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
/** Whether copying can work here, to decide if a button for it is shown. The browser may still refuse. */
export declare function canCopy(kind: GiveKind): boolean;
/** Whether the share menu can take this here, to decide if a button for it is shown. */
export declare function canShare(kind: GiveKind): boolean;
/** Copies text. Call it from a press. */
export declare function copyText(text: string): Promise<GiveResult>;
/**
 * Copies a PNG image. Call it from a press, before any `await`.
 * If the image is still to be made, give the promise itself: `copyImage(draw())`, not `copyImage(await draw())`. Safari refuses what starts after the press.
 * Rejects only when that promise rejects, with its error.
 */
export declare function copyImage(image: Blob | Promise<Blob>): Promise<GiveResult>;
/**
 * Opens the share menu with text, a link or files. Call it from a press, and have files ready by then: making them first may take too long for the browser.
 * 'done' means that an app took it, not that the person sent it.
 */
export declare function share(data: ShareData): Promise<GiveResult>;
/** Saves it as a file. Browsers do not tell whether the person went through with it, so neither does this. */
export declare function save(content: Blob | string, name: string): void;
