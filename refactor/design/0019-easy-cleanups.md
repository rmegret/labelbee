# ADR 0019: easy cleanups, views follow state

Status: proposed (2026-11-27), not approved ([Q56](../QUESTIONS.md#q56)). No code until then.

## Context
Maintainer (2026-11-27): the events notes should have a state in the store, so that nothing refreshes that view directly; the Delete button
should be enabled from the selection, not directly; find the other easy fixes of the same kind.

"Easy" here: local, no new structure, testable in one commit, and independent of [ADR 0018](0018-dependency-cleanup.md) and
[Q46](../QUESTIONS.md#q46)-[Q55](../QUESTIONS.md#q55). Paths are under `labelbee/static/labelbee/js/`. `Ez` IDs are step IDs.

## Rules for these steps
1. State has one owner outside the page: the store, the selection model or `chrono.config`.
2. A widget shows that state. A handler writes the state, never reads another widget to find it.
3. Code that computes data does not write the page.
4. No change of when redraws happen, except the removal of a repeat.

## Steps that keep behavior (one commit each)

| Step | Today | Change | Test; risk |
|---|---|---|---|
| Ez1 notes | The state is already in the store (`events.info.notes`), but a load must also push it to the page: [read] `commands/Load.js:46` calls `updateEventsNotes()` (`form/EventsNotes.js:19`) | `EventsNotes` subscribes to the store at init and writes `#events-notes` on `replace` (always) and on `setInfo` of `notes` (only if the text differs, so typing keeps the caret), also inside a `batch`. `updateEventsNotes` is no longer exported; `Load.js` forgets the notes | `test_a12`; new: load shows the file's notes, erase empties them. Golden `slice3/annotation-io`: the harness subscribes in place of the call, recorded effects must not change. Low |
| Ez2 selection buttons | [read] Delete follows the fabric active rectangle (`form/Form.js:487`), updated also from `overlay/Mouse.js:691`. Annotate is enabled from selection and rectangle (`Form.js:346`), and its handler reads the CSS class back (`overlay/Mouse.js:56`). `deleteSelected` takes its target from the rectangle and removes it itself (`SelectionControl.js:117`) | One function in `Form.js` sets both buttons from `selection`: Delete on iff `selection.getKey()`; Annotate off without an id, on without a key, else "active". `newRectForCurrentTag` asks the selection. `deleteSelected` deletes `selection.getKey()`; the rebuild removes the rectangle. The call in `Mouse.js` goes. Unused `activeGroup` goes | `test_a_smoke`, delete in `test_f`, `test_l`; new: button state after each way of deselecting (background click, frame change, ID field, delete, abandoned drag). Medium: a deselect path with no later refresh would show up. One difference [read]: during a ctrl-drag the draft has no key, so Delete is off and Delete/`d` does nothing (today it discards the draft) |
| Ez3 repeated calls | [read] `labelToggle` updates one label button, then `refresh.update()` updates all of them (`Form.js:546`, `:468`). `ROIChanged`, `excludeRectsChanged` call `onTagsParametersChanged()`, then repeat its two refreshes (`chrono/ChronoData.js:946`, `:971`; [DEBT-818](../intent/debt.md), Rfr7) | Remove the repeats | `refresh_baseline.json` loses entries (diff shown); [ran] the ROI repeat is in [12-refresh-trace](../analysis/12-refresh-trace.txt). Low |
| Ez4 exclude-rect button | [read] The data module enables `#excludeRectDeleteButton` (`ChronoData.js:967`) | An update function in `chrono/ChronoControlInteraction.js`, called by the five handlers there, the only callers of `excludeRectsChanged` | New: select and delete a rectangle, check the button. Low |
| Ez5 toggles | [read] Handlers find the old value in a CSS class: ExcludeID, Hide FA/WrongID (`chrono/ChronoControls.js:178`, `:199`), ROI, Exclude rects (`ChronoControlInteraction.js:656`, `:686`), `toggledNewState` (`ChronoControls.js:30`). "No blue" has no state but the class, read while computing filters (`ChronoData.js:837`). Track window scale and shift read the input, not the config (`ChronoControlInteraction.js:575`, `:583`) | Flip the stored value, then set the control from it. "No blue" gets a field in `chrono.config.filter`. Scale and shift read `chrono.config.trackWindow`. The initial classes match the initial flags [read] (template, `chrono/Chrono.js:234`) | One browser test per toggle: click twice, flag and class. Low. A value typed in the track window box and not yet applied would no longer be used by scale/shift |
| Ez6 default in a draw | [read] A drawing step writes a config default (`chrono/ChronoRender.js:605`, part of Rfr3) | The default moves to the `Chronogram` constructor | Golden and browser as they are. Low |
| Ez7 dead code | [ran] grep, no caller: `swapID_findAll` (`SelectionControl.js:18`), `update_idAxisMap_input` (`chrono/Chrono.js:142`). [read] `IdPredictor.predictId` ([DEBT-842](../intent/debt.md)); commented-out refresh calls in `SelectionControl.js`. The undo button never changes: [ran] `undoPush` has no caller, the template ships it disabled, yet each overlay refresh redraws it (`overlay/Overlay.js:224`, `overlay/TimelinePicker.js:195`) | Delete the two functions, `predictId` and the comments. Remove the two `updateUndoButton()` calls; keep the stack and the function for the undo slice | `test_a_smoke` (undo stays off); refresh baseline loses `updateUndoButton`. Low |

Order: Ez1, Ez2 (asked for), then Ez3-Ez7 in any order. Targeted tests per step, full golden and browser suites after the last.
Autocommit when the tests pass with only the changes listed above; stop if another expected result changes.

## Easy, but they change behavior (each needs its own yes, own commit and test)

| Fix | Today | Change |
|---|---|---|
| Ez-B1 | [ran] `updateChrono` recomputes the tag intervals and loses labels and filters ([DEBT-311](../intent/debt.md), Rfr2; [OQ-303](../QUESTIONS.md#oq-303)) | Remove that call |
| Ez-B2 | [read] The "Cache size" field calls a global the page does not have ([DEBT-841](../intent/debt.md)) | Call `videoControl.videoCache` |
| Ez-B3 | [read] Legacy tag bulk edits redraw only the chronogram: overlay and zoom stay stale (`zoom/ZoomView.js:1934`-`:2003`, Rfr8) | Call `refresh.rebuild()`. To reproduce in a test first |
| Ez-B4 | [read] Start time and real FPS redraw only the chronogram; the time fields stay stale (`video/VideoList.js:495`, `:511`, Rfr8) | Also update the video time fields. To reproduce first |

## Small, but a choice of behavior first

| Topic | Choice |
|---|---|
| ID field after a deselect ([DEBT-835](../intent/debt.md)) | Following the selection means emptying it; today the old id stays and Enter selects it again |
| `obs.angle = 0` written while drawing (`overlay/BeeRect.js:169`, Rfr3) | Moving it to the load, or dropping it, can change saved files |
| Two checkboxes without effect ([DEBT-840](../intent/debt.md)) | Reimplement or remove |

## Not easy, left out

| Topic | Why |
|---|---|
| Form and zoom read the active rectangle (Rfr4) | Needs the selected observation or the draft, with live geometry during a drag, as a value |
| Overlay draws `chronoState.ttags` (Rfr5) | Moves a derived value and its owner |
| Tag filter texts read from the page when used (`ChronoData.js`, [DEBT-819](../intent/debt.md)) | Typed, unapplied text takes effect today; a stored value changes that |
| Direct `videoControl.refresh()`, `refreshChronogram()` calls; draws that start draws (Rfr7) | [ADR 0018](0018-dependency-cleanup.md) C and I, [Q55](../QUESTIONS.md#q55) |
| Dead listeners and publishers (Evt16, Evt17) | Waits for [Q53](../QUESTIONS.md#q53) |

## Decision on Ez1
A view that subscribes to the store is new here: today only the refresh audit subscribes. It is not the "event bus for everything" that
[ADR 0018](0018-dependency-cleanup.md) rejects: one field, shown by one widget, and subscribing calls no `refresh`.
Alternative: a `refresh.notes()` step; the loader would still have to ask for the redraw, which is what this step removes.

## Limits
The list comes from a search for writes and reads of the page, direct redraws and callers, not from a full reading of every file.
Line numbers are those of commit `247043c7`.
