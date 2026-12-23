/**
 * A list, its detail and a further detail: side by side where there is room, one at a time on a phone,
 * with the browser's back button and edge swipe.
 */
export interface StackOptions {
    /** The pane that is open: 0 is the first. */
    depth: number;
    /** One pane at a time. false: side by side, and this part does nothing. */
    stacked: boolean;
    /**
     * The person went back to this pane, which is shown already. Bring your state in line.
     * Return false to refuse (unsaved changes, say): the pane they were on comes back.
     */
    onBack(depth: number): boolean | void;
    /** Tells stacks apart in the history when a page has more than one. Default 'stack'. */
    name?: string;
}
export interface StackHandle {
    /** Your state has changed. Deeper adds to the history, shallower goes back in it. */
    setDepth(depth: number): void;
    setStacked(stacked: boolean): void;
    dispose(): void;
}
/** The panes are the children of `host`, in order. What another part of hedon put beside its element is not one. */
export declare function attachStack(host: HTMLElement, options: StackOptions): StackHandle;
