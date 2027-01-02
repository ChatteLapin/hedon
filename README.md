# hedon

UI parts for the web, so that using a product brings nothing unpleasant and feels good. No framework and no runtime dependencies. They set behaviour and layout; looks are yours.

A *hedon* is a unit of pleasure, from the old idea of weighing pleasure against pain. Good experience is both: nothing that annoys, confuses or makes one wait for no reason, and something that feels good to use. Touch and texture count too. A screen is flat, and a surface that gives under the finger and springs back is more pleasant than one that only changes colour. Most of it goes unnoticed, which is how it should be.

- **`/action`** — a button that tells what it is doing: "Removing the background…" → "Building…" → "Done" → back. It keeps its size, cannot be pressed twice, can be cancelled, and shows why it failed right below.
- **`/textarea`** — a textarea that grows with what is written, up to half the visible height; sends on Cmd/Ctrl+Enter but never while an input method is composing; keeps a draft on the device so nothing is lost when the page closes.
- **`/tooltips`** — one tooltip layer for mouse, touch and keyboard: quick to appear, never off screen, reachable by long press and by Tab, unlike the title attribute.
- **`/segmented`** — choosing one of a few options that are all visible, such as day, week and month, with buttons that say which one is chosen.
- **`/fit`** — how many overlapping avatars or thumbnails fit in a row, and when to show "+N".
- **`/progress`** — what a long wait is doing: the steps, and how much is left. A refresh leaves the content in place.
- **`/reload`** — suggests a reload only when it would help (a new version, a missing part, connection trouble), and never does it by itself.
- **`/popover`** — a menu, a list or a small panel next to its element: never cut off by a scrolling parent, never off screen, closed when it should be.
- **`/autocomplete`** — suggestions while typing, from memory or a server. Safe with input methods, late answers and slow networks.
- **`/stage`** — looking closely at an image: zoom to where the pointer or the fingers are, move it, and get back to the whole.
- **`/drawer`** — a side panel that stays open while one works, as wide as the person likes, without covering dialogs' middle.
- **`/sheet`** — a panel that comes up from the bottom of a phone, over a page that waits behind it, and gives everything back when it closes.
- **`/reorder`** — changing the order of a list by dragging, by finger, or with the keyboard alone.
- **`/stack`** — list, detail and further detail, one at a time on a phone, where back does what one expects.
- **`/soft`** — a surface that sinks where it is pressed and swings back when let go: a number for CSS, and GLSL for WebGL.
- **`/files`** — one entry for files that are picked, dropped or pasted (also from a button, on a phone), with checks for type, size and count. Dropping beside the zone no longer makes the browser open the file.
- **`/give`** — the other direction: what the page has made, such as a picture of a table, goes to the clipboard, the share menu or a file, and it says how that ended.

These are made for the products that use them, and grow with them. They are free to use, but support and answers to issues are not promised. Parts for text (vertical Japanese, typesetting) are in [agate](https://github.com/ChatteLapin/agate).

## Install

```bash
npm install https://codeload.github.com/ChatteLapin/hedon/tar.gz/refs/tags/v0.9.0
```

ES modules with types. Not on npm.

## Moving from agate

`/action` and `/files` came from agate 0.3.0 unchanged. Change the import path and nothing else:

```diff
- import { createAction, attachAction } from '@chattelapin/agate/action';
+ import { createAction, attachAction } from '@chattelapin/hedon/action';
- import { attachFiles } from '@chattelapin/agate/files';
+ import { attachFiles } from '@chattelapin/hedon/files';
```

## Button

`removeBackground`, `build`, `save` and `tell` stand for your own functions.

```ts
import { createAction, attachAction } from '@chattelapin/hedon/action';

const make = createAction({
  labels: {
    idle: 'Make it from a photo',
    running: 'Starting…',
    steps: { cut: 'Removing the background…', build: 'Building…' },
    done: 'Done',
  },
  cancellable: true,
  errorText: (error) => 'Could not read the photo. Try another one.',
  run: async ({ step, signal, lock }, photo: File) => {
    step('cut');
    const cut = await removeBackground(photo, { signal });
    step('build');
    const model = await build(cut);
    lock(); // from here on it cannot be cancelled
    await save(model);
  },
});

attachAction(document.querySelector<HTMLElement>('#make')!, make, {
  cancelLabel: 'Cancel',
  onPress: () => files.open(), // or leave it out to start right away
});
```

- `step()` and `lock()` throw once the person has cancelled. Let that error pass: work that cannot watch `signal` still stops between steps.
- After a cancel the button stays busy until the work really stops, so two runs never overlap. If the work finishes anyway, the button says it is done, because it is.
- Work that cannot stop: set `afterCancel: 'release'`. The button is free at once and whatever the old run still does is not shown. Two runs may overlap, so touch nothing shared before `lock()`.
- `note('The side photo was not used.')` is for work that succeeded, but not quite as asked. It is shown with "done" and stays until the next start.
- Without `cancellable`, the button only refuses presses while it works.
- Cancel is a separate button. If the same button turned into "cancel", a double press would cancel at once. Its place is always kept.
- `idle('Choose another photo')` inside `run` changes the resting text once the run succeeds. List such texts in `labels.idleOthers`, so the size allows for them. `labels.cancelled` is shown below after a cancel.
- If `run` starts with work that blocks the page, the text does not appear before it freezes. Let the browser draw first: `await new Promise((r) => requestAnimationFrame(() => setTimeout(r)))`.
- A double press does not hit the other button: for half a second, presses are ignored after a cancel, and with `size: 'container'` whenever "cancel" comes or goes.
- The button is always as large as its longest text. In a narrow place use `size: 'container'`: as wide as the host, nothing reserved.
- Call `make.dispose()` when the screen goes away. It cancels the work unless that is past `lock()`.
- Style with `data-phase` on the host (`idle` `running` `cancelling` `done` `failed`) and with `classes`.

In React:

```tsx
const now = useSyncExternalStore(make.subscribe, make.getSnapshot);
<button aria-busy={now.busy} aria-disabled={!now.pressable} onClick={() => now.pressable && files.open()}>
  <span style={{ display: 'inline-grid' }}>
    {make.labels.map((label) => (
      <span key={label} style={{ gridArea: '1 / 1', visibility: label === now.label ? 'inherit' : 'hidden' }}>{label}</span>
    ))}
  </span>
</button>
```

## Textarea

```ts
import { attachTextarea, clearDrafts } from '@chattelapin/hedon/textarea';

const field = document.querySelector('textarea')!;
const handle = attachTextarea(field, {
  minRows: 3,              // default 3
  maxViewportRatio: 0.5,   // default 0.5 of the visible height
  onSubmit: () => send(),  // Cmd/Ctrl+Enter
  draftKey: `reply:${personId}:${threadId}`, // no key, no draft
});

field.value = '';          // after setting value from code
handle.refresh();          // …tell it: no input event fires for that
clearDrafts(`reply:${personId}:`); // on sign-out
handle.dispose();
```

- It grows with its content up to the share of the visible height, then scrolls inside. The visible height leaves out the on-screen keyboard. It refits when its width changes, too.
- If the person drags the corner, that height becomes the smallest one (never below `minRows`). A field attached while hidden gets its rows once it is shown.
- Cmd/Ctrl+Enter calls `onSubmit`, but not while an input method is composing (Safari reports the Enter that ends composition as key code 229; that one is skipped too). Plain Enter is a new line.
- With `draftKey`, the text is kept on the device (localStorage) 400 ms after typing stops, at once when the page is hidden or closed, and on `dispose`. It comes back only into an empty field, goes away when the field is emptied, and is dropped after `draftDays` (default 7). When storage is full or blocked, it works on without drafts. A restored draft fires an `input` event, so your own listeners see it.
- A draft is written only when the field changed it, so a field that was only looked at never deletes or renews one.
- Drafts are plain text on the device. On a shared device, put the person in the key, and call `clearDrafts` on sign-out: fields still on the page drop their pending save, so the text left in them is not written back.
- Only `height`, `overflow-y` and `rows` are set; `dispose` gives them back. Looks are yours.

## Tooltips

```html
<button data-tip="Save the draft">Save</button>
<span data-tip="A long explanation" data-tip-pos="bottom">?</span>
```

```ts
import { attachTooltips } from '@chattelapin/hedon/tooltips';

const off = attachTooltips(document, {
  render: (el) => (el.matches('.price') ? priceBreakdown(el) : null), // optional, built only when shown
});
```

- One layer per page (calling it again shares the layer), with listeners on `root`: elements added later work too. `data-tip` is enough. `data-tip-pos` is `top` (default), `bottom`, `left`, `right`, or `cursor` for very wide elements.
- Mouse: after 100 ms (150 ms with `render`). Moving to a neighbour while one is open switches at once.
- Touch and pen: a 450 ms long press; moving more than 10 px cancels it. The tip stays after the finger lifts, until the next touch or scroll. The one click that follows a long press is swallowed, and only that one. Text fields keep their own long press. Text selection is off during the press only.
- Keyboard: on focus reached with Tab, not on focus from a click or tap (text fields included). Escape closes it. When Tab scrolls a far element into view, the tip follows it.
- It is measured before it is placed, flips to the other side when it does not fit, and stays inside the viewport.
- The layer has `role="tooltip"`, and the element gets `aria-describedby` while it is shown (only its own id is added and taken out). It is a manual popover where browsers have them, so a modal `<dialog>` does not cover it, and while it is shown for an element in one, the layer is inside that dialog (outside, it would be inert for screen readers); the popover's default border, padding and colours apply until your styles set them. An element taken out of the page takes its tip with it.
- The tip cannot be clicked or hovered: never put links, or what the person must know, only in it.
- Looks are yours. Style `[role="tooltip"]` (or `className`). While shown it has `data-side` (`top`, `bottom`, `left`, `right`) and `--hedon-tip-arrow`, the distance along that side to the element's middle, for an arrow.

## Segmented control

```html
<div id="range" aria-label="Range">
  <button data-value="day">Day</button>
  <button data-value="week">Week</button>
  <button data-value="month">Month</button>
</div>
```

```ts
import { attachSegmented } from '@chattelapin/hedon/segmented';

const range = attachSegmented<'day' | 'week' | 'month'>(document.querySelector<HTMLElement>('#range')!, {
  value: 'week', // null when none is chosen
  onChange: (value) => show(value),
});

range.set('day'); // from code; onChange is not called
range.dispose();
```

- At most one option is chosen. Pressing the chosen one again does nothing; it does not clear it.
- The group gets `role="group"` and each button `aria-pressed`. Give the group a name (`aria-label` or `aria-labelledby`).
- Every button is a Tab stop. This is not the radio model, with one Tab stop and arrow keys; do not add `role="radio"` to it.
- Buttons without a `type` get `type="button"`, so they do not submit a form around them. `disabled` and `aria-disabled="true"` options cannot be chosen.
- After adding or replacing buttons, call `set` with the current value.
- Looks are yours: style `[data-chosen]`. If the labels do not fit, let the group wrap or scroll rather than shorten them.
- For a value sent with a form, plain radio inputs are the better choice.

## Fitting a row, and "+N"

```ts
import { fitCount } from '@chattelapin/hedon/fit';

const { shown, more } = fitCount({
  width: row.clientWidth,
  count: people.length,
  size: 32,
  overlap: 8, // each covers the one before it by this much; negative for a gap
  moreWidth: (n) => 14 + 8 * String(n).length, // or a number
  moreOverlap: 8, // the same, for "+N" over the last item shown; default 0
});
```

- If everything fits, everything is shown and `more` is 0. Otherwise room for "+N" is kept first, then as many items as fit beside it; then only "+N"; and if even that does not fit, both are 0.
- `moreWidth` is the width of "+N" itself. It widens with its digits, so give a function of N unless its width is fixed.
- It only calculates. Call it again when the space changes (`ResizeObserver`), and measure an element that fills the free space: if its width follows the number of items shown, measuring goes round in circles.
- "+3" alone says little to a screen reader. Give it a text such as "3 more people".

## Progress

```ts
import { attachProgress } from '@chattelapin/hedon/progress';

const progress = attachProgress(document.querySelector<HTMLElement>('#orders')!, {
  mode: 'block',           // the first load; 'inline' for a refresh
  label: 'Loading orders', // the bar's name for screen readers
});
try {
  progress.step('Reading the orders');
  const orders = await read((done, total) => progress.count(done, total));
  progress.step('Sorting');
  show(sort(orders));
} finally {
  progress.done();
}
```

- `block` hides the elements in the host (not text put straight into it) and lists the steps, each below the one before. `inline` leaves the content alone (selection, scrolling, unsaved text) and puts a thin bar and one line above it.
- `inline` moves the content down by its own height while it is there. Where that matters, attach it to an empty element of a fixed height above the content.
- With a count the bar fills, from 4% so that it can be seen, and "3 / 10" is shown (`countText` changes that). Without one, or when the total is 0 or unknown, it moves without a value. It never invents a percentage. A new step starts without a count.
- Steps are announced politely; counts are not announced. The first text appears after 100 ms, because screen readers miss text that arrives together with its live region.
- Focus inside the host is given back after `block`. An element whose `display` you changed in the meantime is left as you set it.
- With `prefers-reduced-motion` the moving bar stands still.
- Call `done()` when it failed, too, and then show why.
- Looks: `--hedon-bar`, `--hedon-bar-track` and `--hedon-bar-size` for the bar, `[data-progress]`, `[data-count]` and `[aria-current="step"]` for the rest.

## Reload prompt

```ts
import { attachReloadPrompt } from '@chattelapin/hedon/reload';

const prompt = attachReloadPrompt(document.querySelector<HTMLElement>('#notices')!, {
  currentVersion: VERSION,
  latestVersion: async () => {
    const res = await fetch('/version.txt', { cache: 'no-store' });
    return res.ok ? (await res.text()).trim() : null; // null: cannot tell, so nothing is shown
  },
  labels: {
    connection: 'The connection was lost for a moment. Reloading may help.',
    missing: 'This page is out of date and part of it could not be loaded.',
    version: 'A new version is ready.',
    reload: 'Reload',
    close: 'Not now',
  },
});

prompt.reportFailure();     // a read failed: no connection, or 502, 503, 504
prompt.reportMissingPart(); // a script or style of this version is gone from the server
```

- It never reloads by itself: there may be unsaved text on the page.
- Connection trouble shows after two reported failures within 10 seconds. Do not report input errors, a plain 500, or requests your app aborted.
- While the device is offline no notice is shown, and one already shown goes away, because a reload then would lose the page. It comes once the device is online again.
- The version is checked when the tab becomes visible again and every 15 minutes, only while visible and at most once a minute.
- One notice at a time: a missing part comes before connection trouble, and that before a new version. The first two are `role="alert"`; a new version is `role="status"`, as it is not urgent.
- Closing a failure keeps all notices away for 60 seconds. Closing a new version keeps that one away for an hour; failures still show.
- It does not take the focus. Style `[data-reload="connection"]`, `"missing"` and `"version"`.

## Popover

```html
<button id="more" aria-expanded="false" aria-controls="menu">More</button>
<div id="menu" hidden>…</div>
```

```ts
import { attachPopover, placeNear } from '@chattelapin/hedon/popover';

let close: (() => void) | null = null;
const done = () => { close = null; more.setAttribute('aria-expanded', 'false'); };

more.addEventListener('click', () => {
  if (close) { close(); done(); return; }
  more.setAttribute('aria-expanded', 'true');
  close = attachPopover(more, menu, {
    placement: 'below', // or 'side'
    onClose: done,      // it closed by itself: 'outside' | 'escape' | 'scroll' | 'resize' | 'parent' | 'removed'
  });
});

const stop = placeNear(field, hints); // the place only: it follows the anchor and never closes
```

- `below` goes above where there is more room. `side` goes to the right, else to the left, else below. `data-side` on the panel says which: `below`, `above`, `right` or `left`.
- It stays inside the visible part of the window, without the on-screen keyboard, and is placed again when the panel or the anchor changes size. A panel too tall for its side is limited in height; give it `overflow: auto`. Only when less than 120 px is left on both sides is it laid over the anchor instead.
- The panel stays where it is in the document and is shown in the top layer (a manual popover), so overflow, transforms and modal dialogs do not get in its way. Put it right after its anchor, so that Tab reaches it next. The browser's default border, padding and colours for popovers apply until your styles set them. `hidden` is taken off while it is open. All of that is given back when it closes.
- A popover closes on a press outside, on Escape (the newest one only, and not a dialog around it), when scrolling moves its anchor, when the window is resized, and when it or its anchor is taken off the page. Scrolling inside it, or in a part of the page that does not hold the anchor, leaves it open; for a finger, a press counts when it lifts without having scrolled.
- While someone types in the panel or in its anchor, scrolling and resizing move it instead of closing it: the on-screen keyboard causes both.
- A press on the anchor does not close it. That is for the anchor's own click, as above; otherwise it would close and open again at once.
- When it closes, focus that was in the panel goes back to the anchor without scrolling. After Escape it goes back in any case, unless it is on another element. Moving the focus into the panel is yours to do.
- A popover opened from inside another belongs to it, and closes with it.

## Autocomplete

```ts
import { attachAutocomplete } from '@chattelapin/hedon/autocomplete';

const off = attachAutocomplete<Person>(field, {
  source: async (query, signal) => {
    const res = await fetch(`/people?q=${encodeURIComponent(query)}`, { signal });
    if (!res.ok) throw new Error(String(res.status)); // shown as a failure, not as "nothing found"
    return res.json();
  },
  renderItem: (person) => person.name, // text, or a node
  groupOf: (person) => person.team,    // optional: neighbours of one group share a heading
  keyOf: (person) => person.id,        // optional: keeps the highlight while the items are the same
  onSelect: (person) => { field.value = person.name; personId = person.id; },
  labels: { list: 'People', loading: 'Searching…', empty: 'Nobody found', failed: 'The search did not work' },
});
```

- It asks once typing pauses (`delay`, default 300 ms), from `minLength` characters on (default 2), and shows at most `limit` items (default 15). The text is trimmed. `source` may also return an array at once.
- The previous request is aborted, and an answer that comes late or for another text is dropped. Items stay on screen while the next ones are on their way (`aria-busy` on the list).
- Up and Down move and go round, Enter chooses, Escape closes. Down opens the list again, and tries again after a failure.
- Enter with nothing highlighted is the form's. With `autoSelectFirst` the first item is highlighted, and Enter chooses it. Enter that ends a composition, or that comes before the items for the current text, chooses nothing.
- Pressing a row chooses it, and the field keeps the focus. Buttons, links and fields inside a row are their own. Tab passes them by (they get `tabindex="-1"`) and goes on to the next field, so offer the same thing elsewhere, too.
- What the field shows after a choice is yours to set in `onSelect`. If the text is changed later, the item chosen before no longer fits: listen to `input` and forget it.
- The list is placed by `/popover`, at least as wide as the field. It is put right after the field, or after a label around it.
- Give the field a label. It gets `role="combobox"` and what belongs to it. Style `[data-autocomplete]`, `[role="option"][aria-selected="true"]`, `[data-heading]` and `[data-message]`.
- An error thrown by `source` or `renderItem`, or an answer that is not an array, is shown as a failure and written to the console.

## Image stage

```ts
import { attachImageStage } from '@chattelapin/hedon/stage';

const stage = attachImageStage(document.querySelector<HTMLElement>('#frame')!, {
  onChange: ({ scale }) => { percent.textContent = `${Math.round(scale * 100)}%`; },
});
zoomIn.onclick = () => stage.zoomBy(1.25);
whole.onclick = () => stage.fit();
```

- The frame needs a size of its own, an `<img>` with an `alt`, and a name if the image alone does not say what it is. Your buttons may be inside it.
- Wheel, trackpad pinch, two fingers, double click or double tap, `+` `-` `0` and the arrow keys. It never goes smaller than fitted, and up to 8 times that, or to actual size if that is more.
- In a page that scrolls, set `embedded: true`: the wheel zooms only with Cmd/Ctrl, and one finger scrolls the page until the image is zoomed.
- `data-zoomed` and `data-dragging` on the frame are for cursors. An SVG without a size of its own is left alone.

## Drawer

```ts
import { attachDrawer, watchDrawers } from '@chattelapin/hedon/drawer';

notes.hidden = false;
const close = attachDrawer(notes, { key: 'notes', resizeLabel: 'Width of the notes', pushContent: true });
// when it closes
close();
notes.hidden = true;
```

```css
dialog { translate: var(--hedon-dialog-shift, 0) 0; }
.toast { right: calc(var(--hedon-drawer-width, 0px) + 1rem); }
[data-drawer-edge]:is(:hover, :focus-visible, [data-dragging]) { background: Highlight; }
```

- The edge is dragged, or moved with the arrow keys (Shift for bigger steps, Home and End). A double click goes back to the default. The width is kept as a share of the window, on the device.
- `--hedon-drawer-width`, `--hedon-drawer-z` and `--hedon-dialog-shift` are on the root element while a drawer is open, for the one opened last. `watchDrawers(callback)` tells the same to code. The shift is 0 when less than 520 px is left.
- `z-index`, looks and animation are yours. It is not a dialog: the page stays usable, so do not trap the focus.

## Sheet

```ts
import { attachSheet } from '@chattelapin/hedon/sheet';

let close: (() => void) | null = null;
const done = () => { close = null; open.setAttribute('aria-expanded', 'false'); filters.classList.remove('sheet'); };

open.addEventListener('click', () => {
  filters.classList.add('sheet');
  open.setAttribute('aria-expanded', 'true');
  close = attachSheet(filters, { onClose: done }); // it closed by itself: 'outside' | 'escape' | 'removed'
});
apply.addEventListener('click', () => { close?.(); done(); });
```

```css
.sheet { max-width: 560px; margin-inline: auto; padding: 16px 16px calc(16px + env(safe-area-inset-bottom)); border: 0; border-radius: 16px 16px 0 0; overflow: auto; }
.sheet::backdrop { background: #0008; }
```

- The element need not be a `<dialog>`, and may be a plain part of the page on a wide window, such as a row of filters. Role, `aria-modal`, place and `hidden` are ours only while it is open. Give it a name (`aria-label` or `aria-labelledby`).
- Meanwhile the rest of the page is inert and does not scroll. What was inert before stays so afterwards.
- It closes on a press beside it and on Escape (the newest one only, and not a dialog or menu that took the key first). The press does not reach what is behind. Put a button to close it inside as well: not everybody finds the other ways.
- It sits at the bottom, above the on-screen keyboard, and leaves 48 px of the page in sight. What is taller scrolls inside: give it `overflow: auto`.
- The focus goes to the panel, or to `focus`. A text field there brings up the keyboard at once, so choose it only if typing is what people came for. On closing, the focus goes back to where it was.
- When the window grows and the element goes back to its place on the page, close it yourself.

## Soft surface

```html
<button id="pad" type="button">Press me</button>
<style>
  #pad { scale: calc(1 - 0.08 * var(--dent, 0)) }
</style>
```

```ts
import { createDent } from '@chattelapin/hedon/soft';

const pad = document.querySelector<HTMLElement>('#pad')!;
const dent = createDent();
let frame = 0, last = 0;

function draw(now: number) {
  const moving = dent.step((now - last) / 1000); // seconds
  last = now;
  pad.style.setProperty('--dent', String(dent.k));
  frame = moving ? requestAnimationFrame(draw) : 0;
}
function wake() {
  if (frame) return;
  last = performance.now();
  frame = requestAnimationFrame(draw);
}
pad.addEventListener('pointerdown', (event) => { if (event.button === 0) { dent.press(); wake(); } });
for (const end of ['pointerup', 'pointercancel', 'blur'] as const) addEventListener(end, () => { dent.release(); wake(); });
```

`k` is the depth: 0 at rest, close to 1 while held, and below 0 for a moment after letting go, when the surface swings out. It sinks most of the way at once and the rest slowly, which is what makes it feel filled rather than hinged. It feels the same at any frame rate. `step` says whether anything still moves, so a page at rest draws nothing. A tap that is over before the first frame still shows.

- `sink` (20) and `recover` (27) are how fast it goes in and comes back, and `wobble` (0.8) is how much it swings, from 0 to 1. Less wobble feels like a cushion, more like jelly.
- With `prefers-reduced-motion` it sinks and comes back without swinging. Pass `{ calm }` to `step` to decide yourself.

### In WebGL

`dentGLSL` holds functions for a dent in a mesh, in WebGL 1 and 2. Put the text before `main` in both shaders, and after the `precision` line in the fragment shader. The functions take everything as arguments, so the names of your attributes and uniforms are yours.

```glsl
// vertex shader. at: the pressed point and how wide the dent is. by: the direction of the press and how deep it goes now (the full depth times k)
vec3 p = dentPosition(position, normal, at, by);
vec3 n = dentNormal(position, normal, at, by);
share = dentShare(position, at, by); // a varying

// fragment shader, after lighting and tone mapping
color = dentShade(color, share);
```

`at` and `by` are in the space of the vertices: turn the ray of the finger into that space first, and keep the direction at length 1. A depth of 0 changes nothing. For a skinned mesh, use the pose the vertices are stored in, before the bones move them.

One presses in the direction one looks, so the shape alone hardly shows: seen from the front, a dent has no outline. That is why the normals lean more than the shape does, and why the bottom is darkened. Three values can be defined before the text, such as `#define DENT_TILT 2.0` (with the decimal point, or it does not compile):

- `DENT_TILT` (3.4): how much the normals lean. 2.0 is what the shape itself gives.
- `DENT_BULGE` (0.9): how much the surface around rises, as if what was pushed away went there.
- `DENT_DARK` (`vec3(0.5, 0.6, 0.63)`): how much of red, green and blue is taken away at the bottom. A little less red keeps the shadow warm.

In three.js, add the functions after `#include <common>` of both shaders in `material.onBeforeCompile`, move `transformed` after `#include <begin_vertex>` and `objectNormal` after `#include <beginnormal_vertex>`, shade `gl_FragColor.rgb` after `#include <tonemapping_fragment>`, and give the material its own `customProgramCacheKey`. Shadows are drawn by another material and stay as they were.

What can be pressed, how wide and how deep, and what a tap or a drag does instead, is up to you. A press that only moves the surface tells a screen reader nothing, so do not make it the only answer to one.

## Reorder

```html
<ul id="tasks" data-group="today">
  <li data-item="42"><button class="grip" aria-label="Move Tea">⠿</button> Tea</li>
</ul>
```

```ts
import { attachReorder } from '@chattelapin/hedon/reorder';

attachReorder(document.querySelector<HTMLElement>('#board')!, {
  handle: '.grip',
  onMove: ({ id, toGroup, beforeId }) => { move(id, toGroup, beforeId); draw(); },
  labels: {
    picked: (p) => `${name(p.id)}, picked up. ${p.position} of ${p.count}. Up and Down move, Space drops, Escape cancels.`,
    moved: (p) => `${p.position} of ${p.count} in ${p.group}`,
    dropped: (p) => `Dropped at ${p.position} of ${p.count}`,
    cancelled: () => 'Back where it was',
  },
});
```

- Items have `data-item`, groups `data-group`; leave the groups out if there is only one list. Each group is one column.
- It moves nothing itself: change your data in `onMove` and draw again. The focus finds the item in the new list within a second.
- Use a `<button>` as the handle, and `touch-action: none` in its CSS. Without a handle, items need `tabindex="0"`, and a finger rests on one first.
- A redraw in the middle of a move is fine: the item is found again by its id. If it is gone, the move is over.
- Lists inside lists, such as columns of cards: attach once for each kind and say which with `items` and `groups`, for example `items: '.card', groups: '.cards'`.
- Style `[data-drop="before"]`, `[data-drop="after"]`, `[data-drop="into"]` (an empty group), `[data-dragging]` and `[data-ghost]`.
- `attachClickGuard(row)` is useful alone: selecting text in a row that can be clicked no longer opens it.

## Stack

```ts
import { attachStack } from '@chattelapin/hedon/stack';

const narrow = matchMedia('(max-width: 700px)');
const stack = attachStack(document.querySelector<HTMLElement>('#mail')!, {
  depth: 0,
  stacked: narrow.matches,
  onBack: (depth) => { state.depth = depth; },
});
narrow.onchange = () => stack.setStacked(narrow.matches);
// whenever your state changes, also from your own back buttons
stack.setDepth(state.depth);
```

- The panes are the children of the host, in order (what another part of hedon puts beside its element does not count); give the host a height. When stacked, one is shown and the others are `inert`. Side by side, the layout is yours and nothing is touched.
- `setDepth` slides; the browser's own back does not, as the browser has an animation for it. Return `false` from `onBack` to refuse.
- Only keys that begin with `hedon:` are added to `history.state`. A router that replaces the state must keep the keys it does not know.
- More than one stack on a page: give each a `name`.
- Known limits: Chrome's back button skips entries made before the person has touched the page, so back right after opening on a deep pane leaves the page. An entry keeps the address it was made with, and switching between stacked and side by side leaves old entries behind.

## Files

```ts
import { attachFiles } from '@chattelapin/hedon/files';

const files = attachFiles(document.querySelector<HTMLElement>('#zone')!, {
  accept: ['image/*', '.vrm'],
  maxBytes: 20_000_000,
  maxFiles: 1, // the default
  paste: true,
  disabled: () => make.getSnapshot().busy,
  onFiles: ([photo]) => make.start(photo),
  onReject: (list) => tell(list), // [{ name, reason: 'type' | 'empty' | 'size' | 'count' | 'folder' }]
});
```

- The zone gets `data-files-over` while files are held over it.
- Also offer a button that calls `files.open()`. Dropping needs a mouse.
- `paste: true` listens to the whole page. A paste with text in it stays with the text field that has the focus, and editable content (`contenteditable`) keeps every paste.
- A phone has no key to paste with. Offer a button there:

  ```ts
  import { canPasteFiles } from '@chattelapin/hedon/files';

  pasteButton.hidden = !canPasteFiles();
  pasteButton.onclick = async () => {
    const result = await files.paste();
    if (result === 'nothing') tell('There is no image to paste.');
    if (result === 'denied' || result === 'failed') tell('Could not paste. Choose the file instead.');
  };
  ```

  Browsers offer images this way, not other files, and mostly as PNG: a copied JPEG photo may arrive as `image/png` and larger than the original, so allow for that in `accept` and `maxBytes`. The name is made up from the type (`image.png`), so `accept: ['.png']` works too.
- The checks look at what a file claims to be. Code that reads the content must still cope with a wrong one.
- Some browsers give no type for some files. Add the extension to `accept` for those (`'.vrm'`, `'.heic'`).
- An image of the page itself that is dragged over the zone is not taken.
- Files dropped beside the zone are ignored on the whole page, except on an `<input type="file">`, which still takes them.
- Call `files.dispose()` when the zone goes away.

## Giving

```ts
import { canCopy, canShare, copyImage, copyText, save, share } from '@chattelapin/hedon/give';

copyButton.hidden = !canCopy('image');
copyButton.onclick = async () => {
  const result = await copyImage(drawTable()).catch(() => 'failed'); // a PNG as a Blob, or the promise of one
  if (result === 'done') tell('Copied. Paste it into the chat.');
  else tell('Could not copy. Save it instead.');
};

// table: the same picture, ready as a Blob
shareButton.hidden = !canShare('image');
shareButton.onclick = async () => {
  const result = await share({ files: [new File([table], 'table.png', { type: 'image/png' })] });
  if (result !== 'done' && result !== 'cancelled') tell('Could not share. Save it instead.');
};

saveButton.onclick = () => save(table, 'table.png');
```

- Each answers `'done'`, `'cancelled'`, `'denied'`, `'unavailable'` or `'failed'`, except `save()`: browsers do not tell what became of a file.
- Call them from a press, before any `await`. If the image is still to be made, hand over the promise, `copyImage(drawTable())`, not `copyImage(await drawTable())`: Safari may refuse what starts after the press. If the image cannot be made, `copyImage()` rejects with that error.
- The share menu has no such way. Have the image ready before the press, for example when the table is shown.
- Closing the share menu is `'cancelled'`, and so is a second press while it is open. Say nothing then.
- Only PNG can be copied in every browser. Draw others onto a canvas first.
- The share menu is not only on phones, and there is no clipboard outside `https`. Ask `canShare()` and `canCopy()` rather than the kind of device.
- `copyText()` can be refused too. Then show the text in a field, so it can be copied by hand.

## Development

Changes are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md).

```bash
npm ci
npm run type-check
npm test
npm run build && npm run test:browser   # needs: npx playwright install chromium
BROWSER=webkit npm run test:browser     # needs: npx playwright install webkit
```

`dist/` is committed, so a tag can be installed without a build step. If Playwright's WebKit needs a wrapper to start on your machine, give it as `HEDON_WEBKIT=/path/to/wrapper`.

MIT
