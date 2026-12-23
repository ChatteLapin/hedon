/** Changing the order of items, within a list or between groups, with a mouse, a finger or the keyboard. */
export interface ReorderMove {
    id: string;
    /** The `data-group` it goes to. null when there are no groups. */
    toGroup: string | null;
    /** The item it goes before. null: to the end. */
    beforeId: string | null;
}
export interface ReorderPlace {
    id: string;
    group: string | null;
    /** From 1. */
    position: number;
    /** How many items the group has, this one included. */
    count: number;
}
export interface ReorderOptions {
    /** Update your data and draw the list again. The part moves no elements itself. */
    onMove(move: ReorderMove): void;
    /** The part of an item to take it by, such as '.grip'. Without it, the whole item; a finger then has to rest on it first. */
    handle?: string;
    /** Which items and groups, as selectors, when lists with different things are inside each other. Default: all. */
    items?: string;
    groups?: string;
    /** What the keyboard does, said to screen readers: "Tea, picked up. 2 of 5." */
    labels: Record<'picked' | 'moved' | 'dropped' | 'cancelled', (place: ReorderPlace) => string>;
}
/** Items are the elements with `data-item="id"`, groups those with `data-group="name"`, in one column each. */
export declare function attachReorder(container: HTMLElement, options: ReorderOptions): () => void;
/** Drops the click that follows a drag, such as selecting text inside a row that can be clicked. */
export declare function attachClickGuard(element: HTMLElement, options?: {
    threshold?: number;
}): () => void;
