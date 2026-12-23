/** A panel at the side of the page that stays open while one works. Its width can be changed, and the page and dialogs can make room for it. */
export interface DrawerOptions {
    /** Which side of the window. Default 'right'. */
    side?: 'right' | 'left';
    /** The width in pixels before it was changed, on windows up to 1440 px. It grows with wider ones, up to 1.6 times. Default 400. */
    defaultWidth?: number;
    /** Remembers the width under this name, on the device. */
    key?: string;
    /** The page moves over by the drawer's width. Default false. */
    pushContent?: boolean;
    /** The name of the edge that is dragged, for screen readers: "Width of the notes". */
    resizeLabel: string;
}
export interface DrawerState {
    /** The width it really has. 0: no drawer is open. */
    width: number;
    side: 'right' | 'left';
    zIndex: number;
}
/** Tells the drawer opened last: now, and whenever it changes. */
export declare function watchDrawers(callback: (state: DrawerState) => void): () => void;
/** Call it when the drawer opens. Returns a function for when it closes. Showing and hiding the panel are yours. */
export declare function attachDrawer(panel: HTMLElement, options: DrawerOptions): () => void;
