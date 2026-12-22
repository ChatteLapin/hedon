/**
 * A textarea that grows with what is written in it, and does not lose it.
 *
 * Nothing unpleasant: no tiny box to scroll in, nothing sent while an input method is still composing,
 * no text lost when the page closes. Only height and overflow are set here; looks are yours.
 */
export interface AttachTextareaOptions {
    /** The smallest height, in rows. Default 3. */
    minRows?: number;
    /** The largest height, as a share of the visible height (without the on-screen keyboard). Default 0.5. */
    maxViewportRatio?: number;
    /** Called on Cmd+Enter or Ctrl+Enter, but not while an input method is composing. */
    onSubmit?: () => void;
    /**
     * Keep what is written on this device under this key, and bring it back into an empty field.
     * No key, no draft. On a shared device, put the person in the key, and call `clearDrafts` on sign-out.
     */
    draftKey?: string;
    /** How long a draft is kept, in days. Default 7. */
    draftDays?: number;
}
export interface TextareaHandle {
    /** Call after setting `value` from code: that fires no input event, so height and draft would not follow. */
    refresh(): void;
    /** Saves the draft now, removes the listeners, and gives the height back to your styles. */
    dispose(): void;
}
/**
 * Removes kept drafts whose key starts with `prefix` (all of them without one). For sign-out.
 * Fields still on the page drop their pending save too, so the text left in them is not written back.
 */
export declare function clearDrafts(prefix?: string): void;
/**
 * Makes `field` grow with its content, up to a share of the visible height; then it scrolls inside.
 * If the person drags it taller, that height becomes the new smallest one.
 */
export declare function attachTextarea(field: HTMLTextAreaElement, options?: AttachTextareaOptions): TextareaHandle;
