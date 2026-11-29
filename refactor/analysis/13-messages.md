# 13 User messages (slice 8, for step 15)

Question it answers: what is shown to the user, where, and what would be lost by removing the message box above the video.
Paths are under `labelbee/static/labelbee/js/`.

## The message box
`#alerttext`, under the "Messages" header (`labelbee/blueprints/labelbee/templates/labelbee_page.html:217`). Since step 15d nothing writes
text in it. Two places still empty it: every redraw of the video controls (`video/VideoControl.js`, `hardRefresh`) and every mouse press
on the video (`overlay/Mouse.js`). Also left: `printMessage` (`core/Alerts.js`, no caller), `$('#alerttextblock').resizable()`
(`labelBee.js`), `#alerttext` in `labelbee/static/labelbee/css/custom.css`, and tests that click inside the box
(`refactor/tests/browser/test_a_smoke.py`, `test_l_refresh.py` in the same folder) [read]. All go in step 15e.

Before step 15 the box lost messages: a redraw erased several of them before they could be seen, and a frame change silently cancelled a
swap of IDs kept in it [ran].

| ID | Sev | Finding | Evidence |
|---|---|---|---|
| Msg3 | M | `onKeyDown_IDEdit` reports "ID changed + submitted" even when `submitDraft` refused the box (`labelBee.js`), so the history gets a false success next to the "Conflict of ID" warning. Whether Enter can be pressed during a draft was not checked | [read] |

## Where the former messages go
Paths and routing as of step 15d. "History": recorded by the notification center, no dialog.

| Msg | Source | Content | Now |
|---|---|---|---|
| Msg10, Msg11 | `dialogs/SwapIdDialog.js` | Swap ID, two stages | its own window (15b); the result in the history |
| Msg12 | `dialogs/SwapIdDialog.js` | "No bee selected" | history |
| Msg13, Msg14 | `dialogs/TimelineDialog.js` | "Draw timeline": progress, crops, errors | its own window (15c); errors also in the history |
| Msg20, Msg30, Msg31 | `labelBee.js` | "ID not changed" (same ID typed again), "ID changed succesfully!" (also after a swap with a taken ID), "ID changed + submitted" | history |
| Msg21 | `overlay/BeeRect.js` | "Bee X already exists in this frame: created with id Y" | history |
| Msg22 | `commands/EditActions.js` | "Conflict of ID" (box refused) | history |
| Msg23 | `overlay/Mouse.js` | "Current tag not visible in this frame. Try Next or Prev event" | history |
| Msg24 | `dialogs/EventsCSVManualFilePicker.js` | "Cannot load FILE: reason" | a failed load: history and dialog, over the file picker [ran] |
| Msg25 | `overlay/TimelinePicker.js` | Pick-frame and pick-flower: annotation not found | history |
| Msg40-Msg42 | `overlay/Overlay.js`, `TimelinePicker.js`, `form/VisitControl.js` | "Preload done", "Paused, need to preload video frames" | dropped (progress, [Q59](../QUESTIONS.md#q59)) |

## Other channels

| Channel | Used by | For step 15 |
|---|---|---|
| Main alert dialog (`mainAlert`, `core/Alerts.js`) | load errors (`commands/LoadFromFile.js`, `LoadFromServer.js`), server request errors | a blocking dialog already; becomes the center's |
| Browser `alert()` through `core/Notifier.js` | save success (`commands/SaveToServer.js:49`), duplicate entries (`codecs/AnnotationCodec.js:144`) | into the center |
| Text inside a dialog (`.modal-message`) | server load, file picker, label list and zoom dialogs; also written from `video/VideoList.js`, `video/VideoControl.js:673`, `commands/LoadFromServer.js:95`; a load error while the server dialog is open (`core/Alerts.js:37`) | stays in place, also recorded |
| `confirm()`, `prompt()` | several commands and dialogs | questions, not messages: unchanged |
| Load status rows (`core/StatusWidget.js`) | loads | progress display: unchanged |

## Limits
The writers were found by a search for `printMessage`, `alerttext` and `alertextwrapper` in `labelbee/` (without `extern/`, `legacy/`) and the
tests [ran]; the other channels come from a search for their functions and were not exercised.
