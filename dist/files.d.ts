/**
 * One entry for files that are picked, dropped or pasted.
 *
 * It hands over the `File`s and nothing more: no reading, no sending. The checks look at what a file claims to be
 * (its type and name), so the code that reads the content still has to cope with a wrong one.
 */
export type RejectReason = 'type' | 'empty' | 'size' | 'count' | 'folder';
export interface Rejection {
    /** The file's name, or the folder's. */
    readonly name: string;
    readonly reason: RejectReason;
}
export interface FileRules {
    /** Like the `accept` attribute: 'image/*', 'image/png', '.vrm'. One match is enough. Default: anything. */
    accept?: readonly string[];
    maxBytes?: number;
    /** Default 1. The first ones are taken; the rest are rejected as 'count'. */
    maxFiles?: number;
}
export declare function checkFiles(files: Iterable<File>, rules: FileRules): {
    accepted: File[];
    rejected: Rejection[];
};
export interface AttachFilesOptions extends FileRules {
    /** Called only when there is at least one file to hand over. */
    onFiles(files: [File, ...File[]]): void;
    onReject?(rejections: Rejection[]): void;
    /** Also take files pasted anywhere on the page. What a text field can take itself (there is text with them) stays with the field, and editable content keeps every paste. Default false. */
    paste?: boolean;
    /** Return true to refuse for now, for example while the last file is being processed. */
    disabled?(): boolean;
}
/**
 * How `paste()` ended.
 * - 'done': there were files. They went to `onFiles`, `onReject`, or both.
 * - 'nothing': no files in the clipboard.
 * - 'denied': not allowed, or the person closed the browser's question.
 * - 'refused': `disabled()` said so, or the zone is gone.
 * - 'unavailable': this browser cannot do it. `canPasteFiles()` tells beforehand.
 * - 'failed': the clipboard could not be read for another reason.
 */
export type PasteResult = 'done' | 'nothing' | 'denied' | 'refused' | 'unavailable' | 'failed';
export interface FilesHandle {
    /** Opens the file picker. Call it from a press (browsers require one). */
    open(): void;
    /**
     * Takes the image in the clipboard, for devices without a keyboard. Call it from a press, before any `await`: the browser may ask the person first.
     * Works without the `paste` option. Rejects only when `onFiles` or `onReject` throws.
     */
    paste(): Promise<PasteResult>;
    dispose(): void;
}
/** Whether `paste()` can work here, to decide if a button for it is shown. The person may still say no. */
export declare function canPasteFiles(): boolean;
/**
 * Makes `zone` take files. `zone` gets the attribute `data-files-over` while files are held over it; looks are yours.
 * Dropping needs a mouse, so also offer a button that calls `open()`.
 */
export declare function attachFiles(zone: HTMLElement, options: AttachFilesOptions): FilesHandle;
