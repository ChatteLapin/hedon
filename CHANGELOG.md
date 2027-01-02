# Changelog

## 0.9.0 (2027-01-02)

- `/give`: `copyText`, `copyImage`, `share` and `save` hand over what the page has made: to the clipboard, the share menu or a file. Each but `save` says how it ended, and `canCopy` and `canShare` tell beforehand whether to show a button. An image that is still being made can be copied too: the copy starts with the press, as Safari asks for.

## 0.8.0 (2027-01-02)

- `/soft`: `createDent`, a surface that sinks where it is pressed and swings back when let go, as a number for CSS or anything else, and `dentGLSL`, the functions that draw it in WebGL 1 and 2.

## 0.7.0 (2027-01-02)

- `/sheet`: `attachSheet`, a panel that comes up from the bottom of the window over a page that waits behind it, for filters, details and actions on a phone. The same element can be a plain part of the page on a wide window.

## 0.6.0 (2026-12-27)

- `/files`: `paste()` on the handle takes the image in the clipboard from a press, for phones and other devices without a keyboard. It says how it ended, and `canPasteFiles()` tells beforehand whether to show a button for it.
- `/files`: an image of the page itself, dragged and let go over the zone, is no longer taken as a new file. Browsers offer such an image as a file.
- `/files`: with `paste: true`, a paste is no longer ignored while a select, a checkbox, a radio button, a slider or a button has the focus. In a text field, files without text beside them are taken as well. With text beside them, and in editable content, the paste stays with the field, as before. If a field of yours handles pasted images itself, call `preventDefault()` there and the zone leaves them alone.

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
