/**
 * Keeps a panel next to its element: menus, suggestion lists, small panels.
 *
 * `placeNear` only places it. `attachPopover` also closes it and gives the focus back.
 */
export interface PlaceOptions {
    /** 'below' (default): under the anchor, or above it where there is more room. 'side': to the right, else to the left, else as 'below'. */
    placement?: 'below' | 'side';
    /** Between the anchor and the panel, in pixels. Default 4. */
    gap?: number;
}
/** 'parent': the panel this one was opened from has closed. 'removed': the anchor or the panel is no longer on the page, or was put away with what is around it (a dialog that closed, a hidden part). */
export type CloseReason = 'outside' | 'escape' | 'scroll' | 'resize' | 'parent' | 'removed';
export interface PopoverOptions extends PlaceOptions {
    /** It has closed by itself. Not called when you close it. */
    onClose(reason: CloseReason): void;
}
/** Closes (or stops), when called. */
export interface Placed {
    (): void;
    /** Places the panel now. It is placed again by itself in the next frame after its size has changed; this is for code that measures it before. */
    place(): void;
}
/** Places the panel and keeps it there while things scroll and change size. Returns a function that stops and puts the panel back as it was. */
export declare function placeNear(anchor: Element, panel: HTMLElement, options?: PlaceOptions): Placed;
/** Opens the panel next to the anchor. Returns a function that closes it. */
export declare function attachPopover(anchor: HTMLElement, panel: HTMLElement, options: PopoverOptions): Placed;
