# 13 User messages (slice 8, for step 15)

Question it answers: what is shown to the user, where, and what would be lost by removing the message box above the video.
Paths are under `labelbee/static/labelbee/js/`.

## The message box (removed)
The box under the "Messages" header, above the video, was removed in step 15e with `printMessage` (`core/Alerts.js`). It lost messages: a
redraw erased several of them before they could be seen, and a frame change silently cancelled a swap of IDs kept in it [ran].

| ID | Sev | Finding | Evidence |
|---|---|---|---|
| Msg4 | M | The advanced list of the server dialog shows nothing when its request fails: `setMessage(html)` takes the text as the color (`dialogs/FromServerDialog.js`). The file picker likewise: its `error` callback builds the `typesetAjaxError` callback and never calls it (`dialogs/FilePickerFromServerDialog.js`). Neither is recorded | [read] |
| Msg5 | M | `loadEvents` of the server dialog writes "Loading…", "Tags loaded successfully." and "ERROR loadTags" into `.modal-message h4`; the message area is itself the `h4`, so none appears (`test_f4`, tag branch) | [ran] |
| Msg3 | M | `onKeyDown_IDEdit` reports "ID changed + submitted" even when `submitDraft` refused the box (`labelBee.js`), so the history gets a false success next to the "Conflict of ID" warning. Whether Enter can be pressed during a draft was not checked | [read] |

## Where the former messages go
Paths and routing since step 15e. "History": recorded by the notification center, no dialog.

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

| Channel | Used by | Since step 15 |
|---|---|---|
| Main alert dialog (`mainAlert`, `core/Alerts.js`) | load errors (`commands/LoadFromFile.js`, `LoadFromServer.js`), server request errors | the center's dialog |
| Browser `alert()` through `core/Notifier.js` | save success (`commands/SaveToServer.js:49`), duplicate entries (`codecs/AnnotationCodec.js:144`) | in the center |
| Text inside a dialog (`.modal-message`) | server load, file picker, label list and zoom dialogs. Commands started by the server dialog write there through the `report` it passes; `video/VideoControl.js` (video error) calls its `showError` | stays in place; errors and results also in the history (15f), waiting texts not. Msg4, Msg5 |
| `confirm()`, `prompt()` | several commands and dialogs | questions, not messages: unchanged |
| Load status rows (`core/StatusWidget.js`) | loads | progress display: unchanged |

## Limits
The writers were found by a search for `printMessage`, `alerttext` and `alertextwrapper` in `labelbee/` (without `extern/`, `legacy/`) and the
tests [ran]; the other channels come from a search for their functions and were not exercised.
