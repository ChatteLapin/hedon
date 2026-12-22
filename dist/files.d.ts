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
    /** Also take files pasted anywhere on the page, except while typing in a field. Default false. */
    paste?: boolean;
    /** Return true to refuse for now, for example while the last file is being processed. */
    disabled?(): boolean;
}
export interface FilesHandle {
    /** Opens the file picker. Call it from a press (browsers require one). */
    open(): void;
    dispose(): void;
}
/**
 * Makes `zone` take files. `zone` gets the attribute `data-files-over` while files are held over it; looks are yours.
 * Dropping needs a mouse, so also offer a button that calls `open()`.
 */
export declare function attachFiles(zone: HTMLElement, options: AttachFilesOptions): FilesHandle;
