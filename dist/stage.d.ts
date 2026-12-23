/** Looking closely at an image inside a frame: zoom and move with a mouse, a trackpad, fingers or keys. */
export interface ImageStageState {
    /** 1 is the image's actual size. */
    scale: number;
    fitted: boolean;
}
export interface ImageStageOptions {
    /** The frame is part of a page that scrolls: the wheel zooms only with Cmd/Ctrl or a trackpad pinch, and one finger scrolls the page until the image is zoomed. Default false. */
    embedded?: boolean;
    /** The scale has changed, also when the image has loaded. For your own buttons and percentage. */
    onChange?(state: ImageStageState): void;
}
export interface ImageStageHandle {
    fit(): void;
    actualSize(): void;
    /** Around the middle of the frame. 1.25 is one step in, 0.8 one step out. */
    zoomBy(factor: number): void;
    dispose(): void;
}
/** `host` is the frame. The first `img` in it is the image; anything else in it is yours. */
export declare function attachImageStage(host: HTMLElement, options?: ImageStageOptions): ImageStageHandle;
