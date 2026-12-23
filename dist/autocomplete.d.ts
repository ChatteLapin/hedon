export interface AutocompleteOptions<Item> {
    /** The items for this text, best first. Pass `signal` to fetch(): it is aborted when the text changes. */
    source(query: string, signal: AbortSignal): readonly Item[] | Promise<readonly Item[]>;
    /** What a row shows. A string is set as text, never as HTML. */
    renderItem(item: Item, query: string): string | Node;
    /** Neighbouring items with the same group share one heading. null: no heading. */
    groupOf?(item: Item): string | null;
    /** What makes two items the same, such as an id. Default: the item itself. The highlight stays while the items are the same. */
    keyOf?(item: Item): unknown;
    /** An item was chosen. What the field shows then is yours to set. */
    onSelect(item: Item): void;
    /** How long typing must pause, in milliseconds. Default 300. */
    delay?: number;
    /** From how many characters on it searches. Default 2. */
    minLength?: number;
    /** The most items shown. Default 15. */
    limit?: number;
    /** Highlight the first item, so that Enter chooses it. Default false: Enter is the form's until an arrow key was pressed. */
    autoSelectFirst?: boolean;
    labels: {
        /** The name of the list, for screen readers: "Suggestions". */
        list: string;
        loading: string;
        empty: string;
        failed: string;
    };
}
/** Attaches suggestions to the field. Returns a function that takes them off again. */
export declare function attachAutocomplete<Item>(input: HTMLInputElement, options: AutocompleteOptions<Item>): () => void;
