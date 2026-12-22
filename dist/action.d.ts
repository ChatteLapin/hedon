/**
 * A button that tells what it is doing.
 *
 * `createAction` is the state (no DOM). `attachAction` draws it without a framework.
 * In React, read it with `useSyncExternalStore(action.subscribe, action.getSnapshot)`.
 */
export type ActionPhase = 'idle' | 'running' | 'cancelling' | 'done' | 'failed';
export type ActionResult = 'done' | 'failed' | 'cancelled' | 'busy';
export interface ActionSnapshot {
    readonly phase: ActionPhase;
    /** The text to show on the button now. */
    readonly label: string;
    /** Work is in progress (running or cancelling). */
    readonly busy: boolean;
    /** A press should do something now. False while busy, and while "done" is shown, so a double press does not start again. */
    readonly pressable: boolean;
    readonly canCancel: boolean;
    /** Why it failed. Only in the `failed` phase. */
    readonly error: string | null;
    /** What the person should know although it worked (see `note()`). Stays until the next start. */
    readonly notice: string | null;
}
export interface ActionContext<Step extends string> {
    /** Aborted when the person cancels. Pass it to fetch() and the like. */
    readonly signal: AbortSignal;
    /** Show another step. Throws if cancelled, so work that cannot watch `signal` still stops between steps. */
    step(name: Step): void;
    /** From here on it cannot be cancelled. Throws if it was cancelled already. Call it right before saving. */
    lock(): void;
    /** It worked, but not quite as asked: "The side photo was not used." Shown with "done" and kept until the next start. */
    note(text: string): void;
    /** The button's text from now on, once this run succeeds: "Make it" → "Choose another". Dropped when it fails or is cancelled. */
    idle(text: string): void;
}
export interface ActionOptions<Step extends string, Input> {
    labels: {
        idle: string;
        /** Shown until the first `step()`. */
        running: string;
        steps?: Record<Step, string>;
        cancelling?: string;
        done: string;
        /** Shown below the button after a cancel, like a notice: "Stopped. Nothing changed." */
        cancelled?: string;
        /** Texts that `idle()` may switch to. List them so the size allows for them from the start. */
        idleOthers?: readonly string[];
    };
    run(context: ActionContext<Step>, input: Input): Promise<unknown>;
    /** Turns an error into a sentence for the person. */
    errorText(error: unknown): string;
    /** Default false: the button is only disabled while running. */
    cancellable?: boolean;
    /**
     * What a cancel does while the work is still winding down.
     * - 'wait' (default): stay busy until it stops, so two runs never overlap.
     * - 'release': free the button at once. For work that cannot stop and whose result is thrown away. Two runs may then
     *   overlap, so `run` must touch nothing shared before `lock()`.
     */
    afterCancel?: 'wait' | 'release';
    /** How long "done" stays, in milliseconds. Default 1600. */
    doneMs?: number;
}
export interface Action<Input> {
    /** Never rejects. Returns 'busy' without running when work is already in progress. */
    start(input: Input): Promise<ActionResult>;
    cancel(): void;
    getSnapshot(): ActionSnapshot;
    subscribe(listener: () => void): () => void;
    /** Every text the button can show (a new array when `idle()` adds one). Lay them out on top of each other to keep the size still. */
    readonly labels: readonly string[];
    readonly cancellable: boolean;
    /** For when the screen goes away: cancels the work (unless it is past `lock()`) and stops telling listeners. It cannot be started again. */
    dispose(): void;
}
export declare function createAction<Step extends string = never, Input = void>(options: ActionOptions<Step, Input>): Action<Input>;
export interface AttachActionOptions {
    /** What a press does. Default: start the action. Use it to open a file picker first, for example. */
    onPress?: () => void;
    /** Text of the cancel button. Required when the action is cancellable. */
    cancelLabel?: string;
    /**
     * - 'longest' (default): always as large as the longest text, with the place of the cancel button kept.
     * - 'container': as wide as the host, for narrow places. The host decides the size; nothing is reserved.
     */
    size?: 'longest' | 'container';
    /** Class names for your own styles. `message` is the line below: a failure or a notice (`data-kind`). */
    classes?: {
        button?: string;
        cancel?: string;
        message?: string;
    };
}
/**
 * Draws the action inside `host`: the button, a separate cancel button, the reason for a failure, and a status for
 * screen readers. Only layout is set here; looks are yours. `host` gets `data-phase`.
 * Returns a function that removes what was drawn (the action itself keeps going; use `action.dispose()` to stop it).
 */
export declare function attachAction(host: HTMLElement, action: Action<void>, options?: AttachActionOptions): () => void;
export declare function attachAction<Input>(host: HTMLElement, action: Action<Input>, options: AttachActionOptions & {
    onPress: () => void;
}): () => void;
