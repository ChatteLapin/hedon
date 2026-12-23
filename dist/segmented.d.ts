/**
 * Choose one of a few options that are all visible (day, week, month).
 *
 * The buttons are toggle buttons in a group (`aria-pressed`), each its own Tab stop. This is not the radio model
 * (one Tab stop and arrow keys): the two are never mixed.
 */
export interface SegmentedOptions<Value extends string> {
    /** The `data-value` of the option chosen now. null: none. */
    value: Value | null;
    /** The person chose another option. Not called for the one already chosen, nor for `set()`. */
    onChange(value: Value): void;
}
export interface SegmentedHandle<Value extends string> {
    readonly value: Value | null;
    /** Choose from code. Also call it, with the same value, after adding or replacing buttons. */
    set(value: Value | null): void;
    /** Stops listening and gives back the attributes it set. `set` does nothing after this. */
    dispose(): void;
}
export declare function attachSegmented<Value extends string = string>(group: HTMLElement, options: SegmentedOptions<Value>): SegmentedHandle<Value>;
