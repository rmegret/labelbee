# 13 User messages (slice 8, for step 15)

Question it answers: what is shown to the user, where, and what would be lost by removing the message box above the video.
Paths are under `labelbee/static/labelbee/js/`.

## The message box
`#alerttext`, under the "Messages" header (`labelbee/blueprints/labelbee/templates/labelbee_page.html:192`). Written by `printMessage`
(`core/Alerts.js:95`) or directly. Two places clear it: every redraw of the video controls, hence every frame change and rebuild
(`video/VideoControl.js:581`), and every mouse press on the video (`overlay/Mouse.js:449`).

| ID | Sev | Finding | Evidence |
|---|---|---|---|
| Msg1 | H | A message written just before a redraw is erased before the screen is repainted. Confirmed for both ID-change successes; the swap result is also never confirmed (the box is empty after CONFIRM) | [ran] temporary browser probe (not kept) |
| Msg2 | H | The two swap prompts live in the box. A frame change or a press on the video erases them, which silently cancels the swap | [ran] frame change; [read] mouse press |
| Msg3 | M | `onKeyDown_IDEdit` writes "ID changed + submitted" even when `submitDraft` refused the box (`labelBee.js:355`). Whether Enter can be pressed during a draft was not checked | [read] |

## Every writer

"Seen" is what the user sees today. Only rows marked [ran] were tried in a browser.

### Multi-step (need their own window)
| Msg | Where | Content | Seen |
|---|---|---|---|
| Msg10 | `SelectionControl.js:48` | Swap ID, stage 1: new ID field, SWAP, CANCEL | yes [ran] |
| Msg11 | `SelectionControl.js:37` | Swap ID, stage 2: number of frames and swaps, CONFIRM, CANCEL | yes [ran] |
| Msg12 | `SelectionControl.js:18`, `:42` | "No bee selected"; "SwapID canceled" | [read] |
| Msg13 | `overlay/TimelinePicker.js:346`, `:353`-`:360` | "Draw timeline" button: progress, then 11 image crops appended into the box (nothing clickable). The button is in the "Selected" section, hidden by default (a view option shows it) | yes [ran] (called from code); erased on frame change [ran] |
| Msg14 | `overlay/TimelinePicker.js:311`, `:316` | Draw timeline errors: no annotation selected; annotation data missing | [read] |

### Warnings and errors
| Msg | Where | Content | Seen |
|---|---|---|---|
| Msg20 | `labelBee.js:374` | "ID not changed" | no: redraw at `:378` [read], same path as Msg30 |
| Msg21 | `overlay/BeeRect.js:315` | "Bee X already exists in this frame: created with id Y" | probably not: the click path redraws after (`overlay/Mouse.js`, end of `onMouseDown_predict`) [read]. The path from the "new box for tag" button was not followed |
| Msg22 | `commands/EditActions.js:37` | "Conflict of ID" (box refused) | probably not: `overlay/Mouse.js:313` redraws after [read] |
| Msg23 | `overlay/Mouse.js:61` | "Current tag not visible in this frame. Try Next or Prev event" | yes: returns at once [read] |
| Msg24 | `dialogs/EventsCSVManualFilePicker.js:44` | "Cannot load FILE: reason" | probably behind the open file picker [inferred] |
| Msg25 | `overlay/TimelinePicker.js:387`, `:456` | Pick-frame and pick-flower: annotation not found | [read] |

### Success and progress
| Msg | Where | Content | Seen |
|---|---|---|---|
| Msg30 | `labelBee.js:367` | "ID changed succesfully!" (also after a swap with an existing ID) | no [ran] |
| Msg31 | `labelBee.js:357` | "ID changed + submitted" (draft; see Msg3) | [read] |
| Msg40 | `overlay/Overlay.js:304`, `:349` | "Preload done", after frames load in the cached and difference views; can follow frame changes | [read] |
| Msg41 | `overlay/TimelinePicker.js:375`, `:443` | "Paused, need to preload video frames" (pick-frame, pick-flower; their images go to their own panel) | [read] |
| Msg42 | `form/VisitControl.js:346` | "Paused, need to preload video frames" (whether this is reached was not checked) | [read] |

Not messages: `overlay/TimelinePicker.js:196`-`:199` (`doSwap2`) has no caller [read]; commented-out calls are ignored.
Other references to remove with the box: `labelBee.js:203` (resizable), `labelbee/static/labelbee/css/custom.css:1057`.
Tests that click inside it [ran] search: `refactor/tests/browser/test_a_smoke.py:109`, `test_l_refresh.py:146` (same folder).

## Other channels

| Channel | Used by | For step 15 |
|---|---|---|
| Main alert dialog (`mainAlert`, `core/Alerts.js`) | load errors (`commands/LoadFromFile.js`, `LoadFromServer.js`), server request errors | a blocking dialog already; becomes the center's |
| Browser `alert()` through `core/Notifier.js` | save success (`commands/SaveToServer.js:49`), duplicate entries (`codecs/AnnotationCodec.js:144`) | into the center |
| Text inside a dialog (`.modal-message`) | server load, file picker, label list and zoom dialogs; also written from `video/VideoList.js`, `video/VideoControl.js:673`, `commands/LoadFromServer.js:95`; a load error while the server dialog is open (`core/Alerts.js:37`) | stays in place, also recorded |
| `confirm()`, `prompt()` | several commands and dialogs | questions, not messages: unchanged |
| Load status rows (`core/StatusWidget.js`) | loads | progress display: unchanged |

## Limits
Search for `printMessage`, `alerttext` and `alertextwrapper` in `labelbee/` (without `extern/`, `legacy/`) and the tests [ran]; the other channels come from a search
for their functions and were not exercised.
