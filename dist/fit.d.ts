/** How many overlapping items (avatars, thumbnails) fit in a row, and when to show "+N". No DOM. */
export interface FitCountOptions {
    /** The free width of the row. */
    width: number;
    /** How many items there are. */
    count: number;
    /** The width of one item. */
    size: number;
    /** How far each item covers the one before it. Default 0. Negative for a gap. */
    overlap?: number;
    /** The width of "+N" itself. It grows with the digits of N, so it can be a function of N. */
    moreWidth: number | ((more: number) => number);
    /** How far "+N" covers the last item shown. Default 0. Negative for a gap. Not counted when "+N" stands alone. */
    moreOverlap?: number;
}
export interface FitCount {
    /** Show this many items, from the first. */
    shown: number;
    /** The N of "+N". 0: no "+N". */
    more: number;
}
export declare function fitCount(options: FitCountOptions): FitCount;
