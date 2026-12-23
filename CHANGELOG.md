# Changelog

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
