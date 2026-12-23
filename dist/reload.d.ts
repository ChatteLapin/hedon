/** Suggests a reload when that would help: a new version, a part that is gone, or trouble with the connection. */
export type ReloadReason = 'connection' | 'missing' | 'version';
export interface ReloadPromptOptions {
    /** The version this page runs. */
    currentVersion: string;
    /** The version on the server now, or null if it cannot be told. Fetch it past the HTTP cache: `{ cache: 'no-store' }`. */
    latestVersion(): Promise<string | null>;
    labels: {
        /** "The connection was lost for a moment. Reloading may help." */
        connection: string;
        /** "This page is out of date and part of it could not be loaded." */
        missing: string;
        /** "A new version is ready." */
        version: string;
        reload: string;
        close: string;
    };
    /** What the reload button does. Default: `location.reload()`. */
    onReload?: () => void;
}
export interface ReloadPromptHandle {
    /** A read failed in a way a reload can fix: no connection, or 502, 503, 504. Not input errors, a plain 500, or requests the app aborted. */
    reportFailure(): void;
    /** A script or style of this version is no longer on the server. */
    reportMissingPart(): void;
    dispose(): void;
}
export declare function attachReloadPrompt(host: HTMLElement, options: ReloadPromptOptions): ReloadPromptHandle;
