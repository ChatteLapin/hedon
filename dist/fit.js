/** How many overlapping items (avatars, thumbnails) fit in a row, and when to show "+N". No DOM. */
/** Measured widths have fractions; adding them up must not lose an item that fits exactly. */
const SLACK = 0.01;
export function fitCount(options) {
    const { width, size, overlap = 0, moreWidth, moreOverlap = 0 } = options;
    const count = Math.max(0, Math.floor(options.count) || 0);
    const step = Math.max(0, size - overlap);
    const room = width + SLACK;
    const more = typeof moreWidth === 'function' ? moreWidth : () => moreWidth;
    if (count === 0 || !(width > 0))
        return { shown: 0, more: 0 };
    if (size + (count - 1) * step <= room)
        return { shown: count, more: 0 };
    // Start from what would fit without "+N", so a `moreWidth` that measures is called only a few times.
    const most = step > 0 ? Math.floor((room - size) / step) + 1 : 0;
    for (let shown = Math.min(count - 1, most); shown > 0; shown--) {
        if (size + (shown - 1) * step + more(count - shown) - moreOverlap <= room)
            return { shown, more: count - shown };
    }
    return more(count) <= room ? { shown: 0, more: count } : { shown: 0, more: 0 };
}
