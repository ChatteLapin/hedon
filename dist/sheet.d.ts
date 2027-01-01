/** A panel that comes up from the bottom of the window, over a page that waits behind it: filters, details, actions on a phone. */
/** 'removed': the panel, or what it is in, is no longer on the page. */
export type SheetCloseReason = 'outside' | 'escape' | 'removed';
export interface SheetOptions {
    /** It has closed by itself. Not called when you close it. */
    onClose?: (reason: SheetCloseReason) => void;
    /** Gets the focus when it opens. Default: the panel itself, so that a screen reader starts with its name and no on-screen keyboard comes up. */
    focus?: HTMLElement | null;
}
/** Opens the panel as a sheet. Returns a function that closes it and puts everything back. */
export declare function attachSheet(panel: HTMLElement, options?: SheetOptions): () => void;
