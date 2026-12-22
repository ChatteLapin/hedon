/**
 * Short explanations that appear quickly, never go off screen, and can be reached by mouse, touch and keyboard
 * (the title attribute cannot be reached by touch or keyboard).
 *
 * One layer per page. Listeners sit on `root`, so elements added later work too: `data-tip="text"` is enough.
 * The tip cannot be clicked or hovered, so never put links or what the person must know only in it.
 * Only position and visibility are set here; looks are yours (see the README for the attributes to style).
 */
export type TipSide = 'top' | 'bottom' | 'left' | 'right';
export interface AttachTooltipsOptions {
    /** Richer content for an element, built only when its tip is about to show. Return null to use `data-tip`. */
    render?: (element: Element) => Node | string | null;
    /** Class names for the layer, for your styles. */
    className?: string;
    /** Space between the element and the tip, px. Default 8. */
    gap?: number;
}
/** Starts the tooltip layer for elements with `data-tip` inside `root`. Returns a function that removes it all. */
export declare function attachTooltips(root?: Document | Element, options?: AttachTooltipsOptions): () => void;
