/** Says what a long wait is doing: which step is running and how much is left. */
export interface ProgressOptions {
    /**
     * - 'block': the first load. It takes the place of the content, and each step is added below the one before.
     * - 'inline': a refresh. The content stays as it is, with a thin bar and one line of text above it.
     */
    mode: 'block' | 'inline';
    /** What is being waited for, for screen readers: "Loading orders". */
    label: string;
    /** The text for a count. Default "3 / 10". */
    countText?: (done: number, total: number) => string;
}
export interface ProgressHandle {
    /** The next step has started. It starts without a count. */
    step(text: string): void;
    /** How far this step is. A total that is unknown or 0 shows a moving bar without a value. */
    count(done: number, total: number): void;
    /** The wait is over, well or not: takes the bar away and gives the content back. */
    done(): void;
}
export declare function attachProgress(host: HTMLElement, options: ProgressOptions): ProgressHandle;
