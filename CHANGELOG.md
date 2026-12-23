# Changelog

## 0.5.1 (2026-12-24)

Fixes from a full review. Nothing needs changing in calling code.

- `/stack`: what another part puts beside its element (the status line of a reorderable list, the edge of a drawer) no longer counts as a pane. Opening the detail of such a list showed an empty screen.
- `/reorder`: with two on the same element, detaching one no longer stops the other. Dragging an item with radio buttons no longer clears the choice.
- `/tooltips`: inside a modal dialog, the tip is read out by screen readers. Escape closes the tip only, not the dialog as well.
- `/popover`: closes (`'removed'`) when a part around it is put away (a dialog that closed, an inert or hidden part) or when the panel is moved on the page. It stayed open before and took the next Escape.
- `/files`: a paste no longer reaches a zone that is inert, invisible or behind a modal dialog.
- `/textarea`: a field changed while hidden gets the right height when it is shown again. Holding Ctrl+Enter submits once.
- `/drawer`: the room it made goes away also when it closes while another part (a scroll lock, say) holds the page's padding. A drag that ended out of sight ends.
- `/stage`: the wheel scrolls the page while there is no image to zoom.
- `/action`: in a shadow root, the focus goes back to the button after a cancel.
- `/progress`: from right to left, the bar without a value crosses the whole track.
- `/popover`, `/tooltips`: in the right place on pages that use `zoom` in CSS, in browsers that tell the zoom (`currentCSSZoom`).

## 0.5.0 (2026-12-23)

- `/stage`: `attachImageStage`, zooming and moving an image inside a frame, with a mouse, a trackpad, fingers or keys.
- `/drawer`: `attachDrawer`, a side panel whose width can be changed; `watchDrawers` and CSS variables let the page and dialogs make room.
- `/reorder`: `attachReorder`, changing the order of items with a mouse, a finger or the keyboard; `attachClickGuard` drops the click that follows a drag.
- `/stack`: `attachStack`, one pane at a time on narrow displays, with the browser's back button.

## 0.4.0 (2026-12-23)

- `/autocomplete`: `attachAutocomplete`, suggestions while typing, from memory or a server; the app gets the chosen item.
- `/popover`: `placeNear` keeps a panel next to its element and inside the window; `attachPopover` also closes it and gives the focus back.

## 0.3.0 (2026-12-23)

- `/progress`: `attachProgress`, what a long wait is doing, in place of the content or above it.
- `/reload`: `attachReloadPrompt`, suggests a reload when it would help: a new version, a missing part, or connection trouble.
- `/segmented`: `attachSegmented`, choosing one of a few visible options with toggle buttons.
- `/fit`: `fitCount`, how many overlapping items fit in a row and when to show "+N".

## 0.2.0 (2026-12-23)

- `/tooltips`: `attachTooltips`, one tooltip layer for mouse, touch (long press) and keyboard (Tab), placed inside the viewport.
- `/textarea`: `attachTextarea` (grows with its content, sends on Cmd/Ctrl+Enter but not while composing, keeps drafts) and `clearDrafts`.

## 0.1.0 (2026-12-22)

- `/action` and `/files`, moved from agate 0.3.0 without changes. Only the import path changes: `@chattelapin/agate/…` → `@chattelapin/hedon/…`.
